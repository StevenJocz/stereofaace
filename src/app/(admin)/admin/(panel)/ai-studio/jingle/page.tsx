import { PageHead } from "@/ui/admin/fields";
import { JingleStudio } from "@/ui/aistudio/JingleStudio";
import { requireAiStudio } from "../guard";

export default async function JingleStudioPage() {
  await requireAiStudio();
  return (
    <>
      <PageHead eyebrow="AI Studio" title="Jingle Studio" />
      <p className="muted mt-2 max-w-2xl">Pon una locución sobre una cama musical que tú aportas: la música baja sola mientras habla la voz. Se mezcla en tu navegador y solo se sube lo que guardas. La música con IA llegará cuando haya un modelo instalado (ver «Módulos»).</p>
      <div className="mt-6">
        <JingleStudio />
      </div>
    </>
  );
}
