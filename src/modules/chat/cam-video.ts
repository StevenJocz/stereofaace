import { and, eq, inArray } from "drizzle-orm";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import type { SessionUser } from "@/modules/users/auth";
import { apiUrlOf } from "@/modules/video/livekit";
import { assertGuestAllowed, type Guest } from "./guests";
import { cameraOn, connectionsOf, userIdsIn } from "./presence";
import { chatPowers } from "./roles";
import { chatCameraRequests } from "./schema";

/**
 * Video de las cámaras de la comunidad sobre LiveKit. Cada persona que enciende su cámara publica en SU propia sala de
 * LiveKit (`cam-<sala>-<persona>`), y quien tiene permiso recibe un token solo para esa sala. Así el permiso lo hace
 * cumplir el propio servidor de video: no hay forma de suscribirse a la cámara de alguien sin un token emitido aquí,
 * y los tokens solo se emiten con una solicitud aceptada (o la moderación) vigente.
 */
export const CAM_TOKEN_TTL_SECONDS = 120;

const compact = (id: string) => id.replace(/-/g, "");
export const camRoomName = (roomId: string, ownerId: string) => `cam-${compact(roomId)}-${compact(ownerId)}`;
const publisherId = (userId: string) => `p${compact(userId)}`;
const viewerId = (userId: string) => `v${compact(userId)}`;

export type CamToken = { url: string; token: string; room: string };

/** Lo único que hace falta de LiveKit; se sustituye en las pruebas. */
export interface CamGateway {
  mint(o: { mode: "publish" | "watch"; room: string; identity: string; name: string }): Promise<{ url: string; token: string }>;
  kick(room: string, identity: string): Promise<void>;
  close(room: string): Promise<void>;
}

type Env = { url: string; key: string; secret: string };
function readEnv(env: Record<string, string | undefined> = process.env): Env | null {
  const url = env.LIVEKIT_URL?.trim();
  const key = env.LIVEKIT_API_KEY?.trim();
  const secret = env.LIVEKIT_API_SECRET?.trim();
  return url && key && secret && /^wss?:\/\//.test(url) ? { url: url.replace(/\/$/, ""), key, secret } : null;
}

function liveKit(cfg: Env): CamGateway {
  const rooms = new RoomServiceClient(apiUrlOf(cfg.url), cfg.key, cfg.secret);
  return {
    async mint({ mode, room, identity, name }) {
      const t = new AccessToken(cfg.key, cfg.secret, { identity, name, ttl: CAM_TOKEN_TTL_SECONDS });
      t.addGrant({
        room,
        roomJoin: true,
        canPublish: mode === "publish",
        canSubscribe: mode === "watch",
        canPublishData: false,
        canUpdateOwnMetadata: false,
        // Solo video de cámara: ni micrófono ni pantalla compartida.
        ...(mode === "publish" ? { canPublishSources: [TrackSource.CAMERA] } : {}),
        roomAdmin: false,
        roomCreate: false,
        roomList: false,
        roomRecord: false,
      });
      return { url: cfg.url, token: await t.toJwt() };
    },
    kick: (room, identity) => rooms.removeParticipant(room, identity),
    close: (room) => rooms.deleteRoom(room),
  };
}

let override: CamGateway | null | undefined;
/** Solo para pruebas: fija el gateway (null vuelve a leer la configuración real). */
export const setCamGateway = (g: CamGateway | null) => {
  override = g ?? undefined;
};

/** null si LiveKit no está configurado en este servidor. */
const gateway = (): CamGateway | null => {
  if (override) return override;
  const env = readEnv();
  return env ? liveKit(env) : null;
};
const requireGateway = (): CamGateway => {
  const g = gateway();
  if (!g) throw new DomainError("video_unavailable", "El video de las cámaras no está disponible en este momento.");
  return g;
};

/** Token para publicar la propia cámara: solo cuentas dentro de la sala con la cámara encendida. */
export async function publishToken(_db: Db, roomId: string, user: { id: string; name?: string | null }): Promise<CamToken> {
  if (!userIdsIn(roomId).includes(user.id)) throw new DomainError("camera_not_present", "Entra a la sala para usar tu cámara.");
  if (!cameraOn(roomId, user.id)) throw new DomainError("camera_off", "Enciende tu cámara antes de transmitir.");
  const room = camRoomName(roomId, user.id);
  const t = await requireGateway().mint({ mode: "publish", room, identity: publisherId(user.id), name: user.name ?? "Cámara" });
  return { ...t, room };
}

/** Token para ver la cámara de una solicitud vigente. Sin solicitud aceptada (o de moderación), no hay token. */
export async function watchToken(db: Db, roomId: string, viewer: SessionUser | Guest, requestId: string): Promise<CamToken> {
  const guest = "clientId" in viewer ? viewer : null;
  const account = "clientId" in viewer ? null : viewer;
  const key = guest?.clientId ?? viewer.id;
  if (guest) await assertGuestAllowed(db, guest);
  const [row] = await db
    .select()
    .from(chatCameraRequests)
    .where(and(eq(chatCameraRequests.id, requestId), eq(chatCameraRequests.conversationId, roomId), account ? eq(chatCameraRequests.viewerId, account.id) : eq(chatCameraRequests.guestId, viewer.id), inArray(chatCameraRequests.status, ["accepted", "monitor"])));
  if (!row) throw new DomainError("not_found", "Esa solicitud ya no existe.");
  // El acceso de moderación solo vale mientras quien mira siga pudiendo moderar la sala.
  if (row.status === "monitor" && !(account && (await chatPowers(db, { id: account.id, role: account.role }, roomId)).canModerate)) throw new DomainError("not_found", "Esa solicitud ya no existe.");
  if (connectionsOf(roomId, key) === 0) throw new DomainError("camera_not_present", "Entra a la sala para ver cámaras.");
  if (!cameraOn(roomId, row.ownerId)) throw new DomainError("camera_off", "Esa persona ya no tiene la cámara encendida.");
  const room = camRoomName(roomId, row.ownerId);
  const t = await requireGateway().mint({ mode: "watch", room, identity: viewerId(key), name: guest?.nickname ?? account?.name ?? "Espectador" });
  return { ...t, room };
}

/** Expulsa a quien miraba de la sala de video. Nunca lanza: el permiso ya se quitó en la base. */
export async function revokeViewer(roomId: string, ownerId: string, viewer: string): Promise<void> {
  try {
    await gateway()?.kick(camRoomName(roomId, ownerId), viewerId(viewer));
  } catch {
    // LiveKit caído o la persona ya no estaba conectada: los tokens duran 2 minutos, así que no queda acceso abierto.
  }
}

/** Cierra la sala de video de quien apagó su cámara (todos sus espectadores salen). Nunca lanza. */
export async function closeOwnerRoom(roomId: string, ownerId: string): Promise<void> {
  try {
    await gateway()?.close(camRoomName(roomId, ownerId));
  } catch {
    // La sala puede no existir si nadie llegó a conectarse.
  }
}
