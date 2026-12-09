import Link from "next/link";
import { getDb } from "@/lib/db";
import { getStudioStatus } from "@/modules/aistudio/nodes";
import { PageHead } from "@/ui/admin/fields";
import { requireAiStudio } from "./guard";

const TOOLS: { href: string; name: string; text: string; ready: boolean }[] = [
  { href: "/admin/ai-studio/voz", name: "Voice Studio", text: "Texto a voz con varias versiones, vista previa, aprobación y envío a la radio.", ready: true },
  { href: "/admin/ai-studio/jingle", name: "Jingle Studio", text: "Locución sobre tu música con ducking automático.", ready: true },
  { href: "/admin/ai-studio/editor", name: "Editor de audio", text: "Recorte, fundidos, ganancia y sonoridad LUFS.", ready: true },
  { href: "/admin/ai-studio/voces", name: "Voces", text: "Biblioteca, favoritas y voces desde una muestra con consentimiento.", ready: true },
  { href: "/admin/ai-studio/marcas", name: "Marcas", text: "Voz, ritmo y nivel de cada emisora o cliente, listos para aplicar.", ready: true },
  { href: "/admin/ai-studio/modulos", name: "Música, efectos, stems y AI Producer", text: "Aún sin modelo: aquí está qué falta, la licencia y la VRAM de cada uno.", ready: false },
];

export default async function AiStudioHome() {
  const user = await requireAiStudio();
  const status = await getStudioStatus(await getDb(), user);
  const node = status.nodes.find((n) => n.online);
  return (
    <>
      <PageHead eyebrow="Producción" title="AI Studio" />
      <p className="muted mt-2 max-w-2xl">Estudio privado de audio con IA. Los modelos corren en el PC con GPU; este panel solo encola trabajos y guarda los resultados.</p>

      <dl className="mono mt-6 grid max-w-3xl grid-cols-[auto_1fr] gap-x-6 gap-y-1 border-y border-line py-3">
        <dt className="muted">Nodo</dt>
        <dd className={node ? "text-accent-ink" : "text-[#ffb020]"}>{node ? `Conectado · ${node.name}` : "Desconectado: los trabajos quedan en cola"}</dd>
        {node?.status?.gpu && (
          <>
            <dt className="muted">GPU</dt>
            <dd>
              {node.status.gpu.name} · VRAM libre {(node.status.gpu.vramFreeMb / 1024).toFixed(1)} / {(node.status.gpu.vramTotalMb / 1024).toFixed(1)} GB
            </dd>
          </>
        )}
        <dt className="muted">Cola</dt>
        <dd>
          {status.queue.running} generando · {status.queue.queued} en espera
        </dd>
        <dt className="muted">Modelos</dt>
        <dd>
          {status.providers.map((p) => (
            <span key={p.id} className="mr-4 inline-block" title={p.reason ?? undefined}>
              {p.available ? "●" : "○"} {p.name}
              {!p.available && p.reason ? ` (${p.reason})` : ""}
            </span>
          ))}
        </dd>
      </dl>

      <ul className="mt-6 grid max-w-3xl divide-y divide-[var(--line)] border-b border-line">
        {TOOLS.map((t) => (
          <li key={t.name} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
            <div>
              <Link href={t.href} className="display text-[1.15rem] underline decoration-[var(--accent)] underline-offset-4">
                {t.name}
              </Link>
              <p className="muted text-[0.85rem]">{t.text}</p>
            </div>
            <span className="mono muted">{t.ready ? "Disponible" : "Sin modelo aún"}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
