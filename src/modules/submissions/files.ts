import path from "node:path";
import { MEDIA_ROOT } from "@/modules/media/service";

/** Carpeta privada: la ruta pública /media solo sirve claves registradas en la tabla de medios. */
export const submissionsRoot = (mediaRoot: string = MEDIA_ROOT) => path.join(mediaRoot, "submissions");
