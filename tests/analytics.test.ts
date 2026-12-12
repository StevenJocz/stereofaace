import { describe, expect, it } from "vitest";
import { consentUpdateFor, gaBootScript, gtmBootScript, validGaId, validGtmId } from "@/lib/analytics";

describe("Google Analytics (GA4)", () => {
  it("acepta solo un ID de medición con forma G-XXXXXXXXXX", () => {
    expect(validGaId("G-ABC123DEF4")).toBe("G-ABC123DEF4");
    expect(validGaId(" G-ABC123DEF4 ")).toBe("G-ABC123DEF4");
    for (const bad of [undefined, "", "UA-12345-1", "G-", "G-abc", "G-ABC123'); alert(1);//", "https://evil.example/x.js"]) expect(validGaId(bad)).toBeNull();
  });

  it("el arranque parte con el consentimiento negado: sin cookies ni anuncios hasta que alguien lo permita", () => {
    const s = gaBootScript("G-ABC123DEF4");
    expect(s).toContain("'consent','default'");
    for (const k of ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"]) expect(s).toMatch(new RegExp(`${k}':'denied'`));
    expect(s).toContain("gtag('config','G-ABC123DEF4'");
    expect(s).toContain("allow_google_signals:false");
  });
});

describe("Google Tag Manager", () => {
  it("acepta solo un contenedor con forma GTM-XXXXXXX", () => {
    expect(validGtmId("GTM-WKGGZP7M")).toBe("GTM-WKGGZP7M");
    for (const bad of [undefined, "", "G-ABC123DEF4", "GTM-", "GTM-abc", "GTM-AB12CD'); alert(1);//"]) expect(validGtmId(bad)).toBeNull();
  });

  it("el contenedor arranca con el consentimiento negado antes de cargar gtm.js", () => {
    const s = gtmBootScript("GTM-WKGGZP7M");
    expect(s.indexOf("'consent','default'")).toBeGreaterThan(-1);
    expect(s.indexOf("'consent','default'")).toBeLessThan(s.indexOf("gtm.js"));
    for (const k of ["analytics_storage", "ad_storage", "ad_user_data", "ad_personalization"]) expect(s).toMatch(new RegExp(`${k}':'denied'`));
    expect(s).toContain("id=GTM-WKGGZP7M".replace("id=", ""));
  });
});

describe("consentimiento de las cookies", () => {
  it("al aceptar se concede medición y publicidad; al rechazar se mantiene todo negado", () => {
    expect(consentUpdateFor(true)).toEqual({ analytics_storage: "granted", ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" });
    expect(consentUpdateFor(false)).toEqual({ analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  });
});
