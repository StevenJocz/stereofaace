import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { adsenseAccountMeta, getAdsConfig } from "@/modules/settings/ads";
import { AdsBridge } from "@/ui/ads/AdsBridge";
import { Header } from "@/ui/Header";
import { Footer } from "@/ui/Footer";
import { MotionRoot } from "@/ui/MotionRoot";
import { Intro } from "@/ui/Intro";
import { CabinLive } from "@/ui/cabin/CabinLive";

/** Lee la configuración de publicidad en cada petición; si falla, no hay anuncios. */
async function AdsLoader() {
  await connection();
  let config = null;
  try {
    config = await getAdsConfig(await getDb());
  } catch (error) {
    console.error("[ads] no se pudo leer la configuración", error);
  }
  if (!config) return null;
  const account = adsenseAccountMeta(config);
  return (
    <>
      {/* React lo sube al <head>: AdSense verifica el sitio con esta etiqueta aunque la persona no haya aceptado cookies. */}
      {account && <meta name="google-adsense-account" content={account} />}
      <AdsBridge config={config} />
    </>
  );
}

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Intro />
      <a href="#contenido" className="skip">
        Saltar al contenido
      </a>
      <Header />
      <main id="contenido">{children}</main>
      <Footer />
      <CabinLive />
      <MotionRoot />
      <Suspense fallback={null}>
        <AdsLoader />
      </Suspense>
    </>
  );
}
