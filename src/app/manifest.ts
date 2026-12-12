import type { MetadataRoute } from "next";
import { LOGO_PATH } from "@/lib/seo-jsonld";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "StereoFace · Radio en vivo y comunidad",
    short_name: "StereoFace",
    description: "Radio en vivo de música electrónica e indie, salas de chat y perfiles musicales.",
    lang: "es",
    start_url: "/",
    display: "standalone",
    background_color: "#07080a",
    theme_color: "#07080a",
    icons: [{ src: LOGO_PATH, sizes: "any", type: "image/png" }],
  };
}
