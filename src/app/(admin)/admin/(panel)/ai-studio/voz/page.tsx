import { getDb } from "@/lib/db";
import { listBrands } from "@/modules/aistudio/brands";
import { listVoices } from "@/modules/aistudio/voices";
import { PageHead } from "@/ui/admin/fields";
import { VoiceStudio } from "@/ui/aistudio/VoiceStudio";
import { requireAiStudio } from "../guard";

export default async function VoiceStudioPage({ searchParams }: { searchParams: Promise<{ marca?: string }> }) {
  const user = await requireAiStudio();
  const db = await getDb();
  const [voices, brands, { marca }] = await Promise.all([listVoices(db, user), listBrands(db, user), searchParams]);
  return (
    <>
      <PageHead eyebrow="AI Studio" title="Voice Studio" />
      <p className="muted mt-2 max-w-2xl">Escribe la locución exacta, elige una voz y genera varias versiones. Todo se ejecuta en el PC con GPU; los audios son privados y no se publican solos.</p>
      <div className="mt-6">
        <VoiceStudio key={marca ?? ""} initialVoices={voices} brands={brands} initialBrandId={marca} />
      </div>
    </>
  );
}
