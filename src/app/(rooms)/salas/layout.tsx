import type { Metadata } from "next";
import { Suspense } from "react";
import { SHARE_IMAGE, SITE_URL } from "@/lib/site";
import { SEO } from "@/lib/seo-copy";
import { Header } from "@/ui/Header";
import { Shell } from "@/ui/rooms/Shell";

export const metadata: Metadata = {
  title: SEO.salas.title,
  description: SEO.salas.description,
  alternates: { canonical: `${SITE_URL}/salas` },
  openGraph: { url: `${SITE_URL}/salas`, title: SEO.salas.title, description: SEO.salas.description, images: [SHARE_IMAGE] },
  twitter: { title: SEO.salas.title, description: SEO.salas.description },
};

export default function RoomsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a href="#contenido" className="skip">
        Saltar al contenido
      </a>
      <Header />
      <main id="contenido">
        {/* La ruta actual se lee en el cliente: va dentro de Suspense. */}
        <Suspense fallback={null}>
          <Shell>{children}</Shell>
        </Suspense>
      </main>
    </>
  );
}
