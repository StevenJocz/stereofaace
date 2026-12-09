import { PageHead } from "@/ui/admin/fields";
import { AudioEditor } from "@/ui/aistudio/AudioEditor";
import { requireAiStudio } from "../guard";

export default async function AudioEditorPage() {
  await requireAiStudio();
  return (
    <>
      <PageHead eyebrow="AI Studio" title="Editor de audio" />
      <p className="muted mt-2 max-w-2xl">Recorta, aplica fundidos y lleva el audio a la sonoridad de la emisora (LUFS, norma BS.1770). Es un editor sencillo, sin multipista ni compresor. Todo ocurre en tu navegador.</p>
      <div className="mt-6">
        <AudioEditor />
      </div>
    </>
  );
}
