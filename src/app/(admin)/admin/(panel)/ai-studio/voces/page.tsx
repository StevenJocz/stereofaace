import { getDb } from "@/lib/db";
import { listVoices } from "@/modules/aistudio/voices";
import { PageHead } from "@/ui/admin/fields";
import { VoiceLibrary } from "@/ui/aistudio/VoiceLibrary";
import { requireAiStudio } from "../guard";

export default async function VoicesPage() {
  const user = await requireAiStudio();
  const voices = await listVoices(await getDb(), user);
  return (
    <>
      <PageHead eyebrow="AI Studio" title="Voces" />
      <p className="muted mt-2 max-w-2xl">Voces integradas y perfiles vocales creados a partir de muestras con consentimiento registrado.</p>
      <div className="mt-6">
        <VoiceLibrary initial={voices} />
      </div>
    </>
  );
}
