import { getDb } from "@/lib/db";
import { listVoices } from "@/modules/aistudio/voices";
import { PageHead } from "@/ui/admin/fields";
import { VoiceStudio } from "@/ui/aistudio/VoiceStudio";
import { requireAiStudio } from "../guard";

export default async function VoiceStudioPage() {
  const user = await requireAiStudio();
  const voices = await listVoices(await getDb(), user);
  return (
    <>
      <PageHead eyebrow="AI Studio" title="Voice Studio" />
      <p className="muted mt-2 max-w-2xl">Escribe la locución exacta, elige una voz y genera varias versiones. Todo se ejecuta en el PC con GPU; los audios son privados y no se publican solos.</p>
      <div className="mt-6">
        <VoiceStudio initialVoices={voices} />
      </div>
    </>
  );
}
