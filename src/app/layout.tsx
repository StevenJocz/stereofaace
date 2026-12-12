import type { Metadata } from "next";
import { Archivo, JetBrains_Mono, Newsreader } from "next/font/google";
import "./globals.css";
import { SITE_URL } from "@/lib/site";
import { jsonLdString, LOGO_PATH, siteGraph } from "@/lib/seo-jsonld";
import { SEO } from "@/lib/seo-copy";
import { gaBootScript, gtmBootScript, validGaId, validGtmId } from "@/lib/analytics";
import Script from "next/script";
import { RadioProvider } from "@/ui/radio/RadioProvider";
import { RadioBar } from "@/ui/radio/RadioBar";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
  style: ["normal", "italic"],
  display: "swap",
});
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  display: "swap",
  // Solo se usa en el cuerpo de los artículos: no se precarga en el resto de páginas.
  preload: false,
});
const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  alternates: { types: { "application/rss+xml": "/rss.xml" } },
  title: SEO.home.title,
  description: SEO.home.description,
  applicationName: "StereoFace",
  category: "music",
  // Vista previa grande en buscadores y Discover; sin recortar texto ni imagen.
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 } },
  openGraph: { type: "website", siteName: "StereoFace", locale: "es_CO", title: SEO.home.title, description: SEO.home.description, images: [{ url: LOGO_PATH, alt: "StereoFace" }] },
  twitter: { card: "summary_large_image", title: SEO.home.title, description: SEO.home.description, images: [LOGO_PATH] },
};

// Se ejecuta antes del primer pintado: evita parpadeo de tema y de estados de animación.
// Si el movimiento no arranca en 6 s (JS bloqueado o roto) se desactiva y todo el contenido queda visible.
const bootScript = `(function(){var d=document.documentElement;try{var t=localStorage.getItem('sf-theme');if(t==='light'||t==='dark')d.dataset.theme=t;}catch(e){}
if(!matchMedia('(prefers-reduced-motion: reduce)').matches){d.classList.add('motion-ok');
try{if(location.pathname==='/'&&!sessionStorage.getItem('sf-intro'))d.classList.add('intro-on');}catch(e){}
setTimeout(function(){if(!window.__sfMotion){d.classList.remove('motion-ok');d.classList.remove('intro-on');}},6000);}})();`;

const GA_ID = validGaId(process.env.NEXT_PUBLIC_GA_ID);
// Si hay contenedor de Tag Manager, él carga Analytics (la etiqueta de GA4 se configura dentro de GTM): no se carga GA dos veces.
const GTM_ID = validGtmId(process.env.NEXT_PUBLIC_GTM_ID);

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      data-theme="dark"
      suppressHydrationWarning
      className={`${archivo.variable} ${jetbrains.variable} ${newsreader.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(siteGraph(SITE_URL)) }} />
      </head>
      <body>
        {/* El reproductor vive en el layout raíz: no se desmonta al navegar, así la radio no se corta. */}
        <RadioProvider>
          {children}
          <RadioBar />
        </RadioProvider>
        {GTM_ID && <Script id="gtm" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: gtmBootScript(GTM_ID) }} />}
        {!GTM_ID && GA_ID && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
            <Script id="ga4" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: gaBootScript(GA_ID) }} />
          </>
        )}
      </body>
    </html>
  );
}
