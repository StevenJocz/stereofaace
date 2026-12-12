/**
 * Google Analytics 4. Solo se carga si hay un ID de medición válido en NEXT_PUBLIC_GA_ID (se incrusta al compilar).
 * El consentimiento arranca NEGADO (Consent Mode v2): GA no guarda cookies ni usa datos para anuncios; mide visitas de forma anónima.
 * Si algún día se añade un aviso de cookies, basta con llamar a gtag('consent','update',{analytics_storage:'granted'}).
 */
export const validGaId = (raw: string | undefined): string | null => {
  const id = (raw ?? "").trim();
  return /^G-[A-Z0-9]{6,14}$/.test(id) ? id : null;
};

export const gaBootScript = (id: string): string =>
  `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}` +
  `gtag('consent','default',{'analytics_storage':'denied','ad_storage':'denied','ad_user_data':'denied','ad_personalization':'denied'});` +
  `gtag('js',new Date());gtag('config','${id}',{allow_google_signals:false,allow_ad_personalization_signals:false});`;

export const validGtmId = (raw: string | undefined): string | null => {
  const id = (raw ?? "").trim();
  return /^GTM-[A-Z0-9]{4,10}$/.test(id) ? id : null;
};

/** Google Tag Manager: mismo consentimiento negado por defecto, puesto ANTES de cargar el contenedor. */
export const gtmBootScript = (id: string): string =>
  `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}` +
  `gtag('consent','default',{'analytics_storage':'denied','ad_storage':'denied','ad_user_data':'denied','ad_personalization':'denied'});` +
  `window.dataLayer.push({'gtm.start':new Date().getTime(),event:'gtm.js'});` +
  `var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtm.js?id=${id}';document.head.appendChild(s);`;

/** Valores para gtag('consent','update', …) según la decisión de la persona en el aviso de cookies. */
export const consentUpdateFor = (accepted: boolean) => {
  const v = accepted ? ("granted" as const) : ("denied" as const);
  return { analytics_storage: v, ad_storage: v, ad_user_data: v, ad_personalization: v };
};
