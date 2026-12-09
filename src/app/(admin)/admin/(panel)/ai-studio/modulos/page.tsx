import { PageHead } from "@/ui/admin/fields";
import { requireAiStudio } from "../guard";

type Mod = { name: string; what: string; model: string; license: string; vram: string; blocker: string };

/** Módulos que NO funcionan todavía. Datos de docs/ai-studio/modelos.md (licencias consultadas, VRAM sin medir en la RTX 5060 Ti). */
const PENDING: Mod[] = [
  { name: "Music Studio", what: "Música original para cuñas, cortinas y sweepers a partir de una descripción.", model: "ACE-Step 1.5 (candidato)", license: "MIT; la ficha indica uso comercial permitido", vram: "Entra en 6–8 GB con el modelo 2B turbo; sin medir aquí", blocker: "Hay que instalarlo en el PC con GPU y probar calidad y tiempos. MusicGen queda descartado: sus pesos son no comerciales." },
  { name: "Efectos de sonido", what: "Impactos, transiciones y ambientes por texto.", model: "Stable Audio Open 1.0 (candidato)", license: "Stability Community: gratis bajo 1 M USD/año de ingresos; hay que aceptar sus términos en Hugging Face", vram: "~1,2 B parámetros; sin medir", blocker: "Aceptar la licencia con tu cuenta, descargar los pesos y probar. Máximo 47 s por efecto." },
  { name: "Separador de pistas (stems)", what: "Separar voz, batería, bajo y resto de una canción.", model: "Demucs htdemucs (candidato)", license: "Código MIT; la licencia de los pesos es discutida", vram: "Funciona también en CPU; sin medir", blocker: "Revisar la licencia de los pesos antes de usarlo en la radio." },
  { name: "AI Producer", what: "Una instrucción en lenguaje natural que arma la producción completa.", model: "Un modelo de lenguaje local de 4–8 B (Ollama)", license: "Según el modelo elegido", vram: "No cabe junto a un modelo de voz en 8 GB: se ejecutaría por turnos", blocker: "Depende de que existan Música, Efectos y el Jingle Studio por proyecto. Es la última fase." },
  { name: "Masterización de emisora", what: "Compresión, brillo y reverb para el sonido de radio.", model: "Cadena de procesado (Pedalboard)", license: "GPL-3.0 (de memoria, sin reverificar)", vram: "No usa GPU", blocker: "Hoy el editor solo normaliza la sonoridad con techo de pico: no comprime ni da brillo. Es parte de la Fase 2 en el nodo." },
];

export default async function ModulesPage() {
  await requireAiStudio();
  return (
    <>
      <PageHead eyebrow="AI Studio" title="Módulos" />
      <p className="muted mt-2 max-w-2xl">Qué ya funciona y qué falta de verdad. Lo pendiente no tiene botones: aparecerá cuando el modelo esté instalado y probado en el PC con GPU.</p>

      <h2 className="display mt-8 text-[1.2rem]">Funcionando</h2>
      <ul className="mono mt-2 grid max-w-3xl gap-1">
        <li>● Voice Studio — texto a voz con Kokoro y Chatterbox (necesita el nodo); Voicebox opcional.</li>
        <li>● Voces — biblioteca y voces desde muestra con consentimiento registrado.</li>
        <li>● Jingle Studio — locución sobre tu música con ducking, en el navegador.</li>
        <li>● Editor de audio — recorte, fundidos, ganancia y sonoridad LUFS, en el navegador.</li>
        <li>● Marcas — perfiles de voz, ritmo y nivel por emisora o cliente.</li>
        <li>● Aprobar y enviar a la carpeta de AzuraCast (si el destino está configurado).</li>
      </ul>

      <h2 className="display mt-8 text-[1.2rem]">Pendiente</h2>
      <ul className="mt-3 grid max-w-3xl gap-3">
        {PENDING.map((m) => (
          <li key={m.name} className="panel grid gap-1 p-4">
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="display text-[1.1rem]">{m.name}</span>
              <span className="mono text-[#ffb020]">○ Sin modelo instalado</span>
            </p>
            <p>{m.what}</p>
            <dl className="mono muted mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-[0.78rem]">
              <dt>Modelo</dt>
              <dd>{m.model}</dd>
              <dt>Licencia</dt>
              <dd>{m.license}</dd>
              <dt>VRAM</dt>
              <dd>{m.vram}</dd>
              <dt>Falta</dt>
              <dd>{m.blocker}</dd>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
