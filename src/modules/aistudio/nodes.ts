import { createHash, randomBytes } from "node:crypto";
import { count, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { recordAudit } from "@/modules/users/audit";
import { NODE_OFFLINE_AFTER_SEC, exportSettings, isAiStudioEnabled } from "./config";
import { readStored } from "@/modules/studio/settings";
import { describeDestination, exportConfigProblem } from "./export";
import { createNodeSchema, nodeStatusSchema } from "./contracts";
import { PROVIDERS } from "./providers";
import { aiJobs, aiNodes, type NodeStatus } from "./schema";

export const TOKEN_PREFIX = "sfn_";
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function requireEnabled(): void {
  if (!isAiStudioEnabled()) throw new DomainError("ai_disabled", "AI Studio está desactivado.");
}

export type NodeView = {
  id: string;
  name: string;
  tokenPrefix: string;
  online: boolean;
  lastSeenAt: Date | null;
  revoked: boolean;
  status: NodeStatus | null;
  createdAt: Date;
};

export const isOnline = (lastSeenAt: Date | null, now = new Date()): boolean =>
  !!lastSeenAt && now.getTime() - lastSeenAt.getTime() <= NODE_OFFLINE_AFTER_SEC * 1000;

/** Crea un nodo y devuelve su token UNA sola vez; en la base solo queda el hash. */
export async function createNode(db: Db, actor: Actor | null, raw: unknown): Promise<{ node: NodeView; token: string }> {
  requireEnabled();
  assertCan(actor, "aistudio:manage");
  const { name } = createNodeSchema.parse(raw);
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const [row] = await db
    .insert(aiNodes)
    .values({ name, tokenHash: hashToken(token), tokenPrefix: token.slice(0, 10), createdBy: actor.id })
    .returning();
  await recordAudit(db, { userId: actor.id, action: "aistudio.node.create", entity: "ai_node", entityId: row!.id, diff: { name } });
  return { node: toView(row!), token };
}

const toView = (r: typeof aiNodes.$inferSelect, now = new Date()): NodeView => ({
  id: r.id,
  name: r.name,
  tokenPrefix: r.tokenPrefix,
  online: !r.revokedAt && isOnline(r.lastSeenAt, now),
  lastSeenAt: r.lastSeenAt,
  revoked: !!r.revokedAt,
  status: r.status,
  createdAt: r.createdAt,
});

export async function listNodes(db: Db, actor: Actor | null): Promise<NodeView[]> {
  requireEnabled();
  assertCan(actor, "aistudio:read");
  const rows = await db.select().from(aiNodes).orderBy(desc(aiNodes.createdAt));
  return rows.map((r) => toView(r));
}

export async function revokeNode(db: Db, actor: Actor | null, id: string): Promise<void> {
  requireEnabled();
  assertCan(actor, "aistudio:manage");
  const [row] = await db.update(aiNodes).set({ revokedAt: new Date() }).where(eq(aiNodes.id, id)).returning({ id: aiNodes.id, name: aiNodes.name });
  if (!row) throw new DomainError("node_not_found", "El nodo no existe.");
  await recordAudit(db, { userId: actor.id, action: "aistudio.node.revoke", entity: "ai_node", entityId: id, diff: { name: row.name } });
}

/** Autentica al nodo por `Authorization: Bearer sfn_…`. Devuelve null si falta, es inválido o está revocado. */
export async function authenticateNode(db: Db, authorization: string | null): Promise<{ id: string; name: string } | null> {
  if (!isAiStudioEnabled() || !authorization) return null;
  const match = /^Bearer (sfn_[A-Za-z0-9_-]{20,80})$/.exec(authorization.trim());
  if (!match) return null;
  const [row] = await db
    .select({ id: aiNodes.id, name: aiNodes.name })
    .from(aiNodes)
    .where(sql`${aiNodes.tokenHash} = ${hashToken(match[1]!)} and ${aiNodes.revokedAt} is null`)
    .limit(1);
  return row ?? null;
}

/** Guarda la telemetría (validada) y marca al nodo como visto. */
export async function recordHeartbeat(db: Db, nodeId: string, raw: unknown, now = new Date()): Promise<void> {
  const status = nodeStatusSchema.parse(raw);
  await db.update(aiNodes).set({ status, lastSeenAt: now }).where(eq(aiNodes.id, nodeId));
}

export type StudioStatus = {
  enabled: true;
  nodeOnline: boolean;
  nodes: NodeView[];
  queue: { queued: number; running: number };
  /** Proveedores realmente disponibles según el nodo en línea (si no hay nodo, ninguno). */
  providers: { id: string; name: string; available: boolean; reason: string | null }[];
  /** A dónde se envían los audios aprobados (sin secretos). driver «off» = solo se marcan como aprobados. */
  export: { driver: "off" | "azuracast" | "folder" | "azure-blob"; destination: string | null; problem: string | null };
};

async function exportInfo(db: Db, cfg: ReturnType<typeof exportSettings>): Promise<StudioStatus["export"]> {
  if (cfg.driver === "azuracast") {
    const az = await readStored(db);
    return { driver: cfg.driver, destination: describeDestination(cfg, az), problem: exportConfigProblem(cfg) ?? (az.apiKey ? null : "Falta la clave de AzuraCast en Ajustes del estudio (/admin/radio/studio/ajustes).") };
  }
  return { driver: cfg.driver, destination: describeDestination(cfg), problem: exportConfigProblem(cfg) };
}

export async function getStudioStatus(db: Db, actor: Actor | null): Promise<StudioStatus> {
  requireEnabled();
  assertCan(actor, "aistudio:read");
  const cfg = exportSettings();
  const nodes = (await db.select().from(aiNodes).where(isNull(aiNodes.revokedAt)).orderBy(desc(aiNodes.lastSeenAt))).map((r) => toView(r));
  const counts = await db.select({ status: aiJobs.status, n: count() }).from(aiJobs).where(sql`${aiJobs.status} in ('queued','running')`).groupBy(aiJobs.status);
  const online = nodes.filter((n) => n.online);
  const providers = PROVIDERS.map((p) => {
    const reports = online.map((n) => n.status?.providers.find((x) => x.id === p.id)).filter(Boolean);
    const ok = reports.find((r) => r!.available);
    return {
      id: p.id,
      name: p.name,
      available: !!ok,
      reason: ok ? null : online.length === 0 ? "Nodo desconectado" : (reports[0]?.reason ?? "El nodo no lo ofrece"),
    };
  });
  return {
    enabled: true,
    nodeOnline: online.length > 0,
    nodes,
    queue: { queued: counts.find((c) => c.status === "queued")?.n ?? 0, running: counts.find((c) => c.status === "running")?.n ?? 0 },
    providers,
    export: await exportInfo(db, cfg),
  };
}
