import { getDb } from "@/lib/db";
import { listNodes } from "@/modules/aistudio/nodes";
import { PageHead } from "@/ui/admin/fields";
import { NodeManager } from "@/ui/aistudio/NodeManager";
import { requireAiStudio } from "../guard";

export default async function NodePage() {
  const user = await requireAiStudio("aistudio:manage");
  const nodes = await listNodes(await getDb(), user);
  return (
    <>
      <PageHead eyebrow="AI Studio" title="Nodo de IA" />
      <div className="mt-6">
        <NodeManager initial={nodes} />
      </div>
    </>
  );
}
