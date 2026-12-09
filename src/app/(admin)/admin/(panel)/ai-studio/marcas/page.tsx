import { getDb } from "@/lib/db";
import { can } from "@/lib/rbac";
import { listBrands } from "@/modules/aistudio/brands";
import { listVoices } from "@/modules/aistudio/voices";
import { PageHead } from "@/ui/admin/fields";
import { BrandStudio } from "@/ui/aistudio/BrandStudio";
import { requireAiStudio } from "../guard";

export default async function BrandsPage() {
  const user = await requireAiStudio();
  const db = await getDb();
  const [brands, voices] = await Promise.all([listBrands(db, user), listVoices(db, user)]);
  return (
    <>
      <PageHead eyebrow="AI Studio" title="Marcas" />
      <p className="muted mt-2 max-w-2xl">Perfiles de marca: la voz, el ritmo y el nivel de una emisora o cliente, listos para aplicar en Voice Studio con un clic.</p>
      <div className="mt-6">
        <BrandStudio initialBrands={brands} voices={voices} canWrite={can(user.role, "aistudio:create")} />
      </div>
    </>
  );
}
