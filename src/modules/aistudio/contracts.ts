import { z } from "zod";

/**
 * Contratos tipados entre el panel (Next.js) y el nodo de IA (Python). Un solo lugar:
 * el servidor valida con estos esquemas todo lo que entra, venga del navegador o del nodo.
 * El espejo en Python está en `ai-studio/node/stereoface_node/contracts.py`.
 */

export const LANGUAGES = ["es-CO", "es-MX", "es-AR", "es-ES", "es-419", "en-US"] as const;
export type Language = (typeof LANGUAGES)[number];

export const MAX_TEXT_CHARS = 1500;
export const MAX_VARIATIONS = 4;
export const MAX_ACTIVE_JOBS = Number(process.env.AI_STUDIO_MAX_ACTIVE_JOBS ?? 25);

/** Texto a locutar: sin caracteres de control (salvo saltos de línea y tabulaciones). */
const speechText = z
  .string()
  .transform((s) => s.replace(/\r\n/g, "\n").trim())
  .refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s), "El texto contiene caracteres no permitidos.")
  .pipe(z.string().min(1, "Escribe el texto de la locución.").max(MAX_TEXT_CHARS, `El texto admite hasta ${MAX_TEXT_CHARS} caracteres.`));

/** Parámetros de una locución. `exaggeration`/`cfgWeight` solo los usan los proveedores expresivos (Chatterbox). */
export const ttsParamsSchema = z.object({
  text: speechText,
  voiceId: z.uuid(),
  language: z.enum(LANGUAGES).default("es-CO"),
  /** 1.0 = velocidad natural. */
  speed: z.number().min(0.6).max(1.5).default(1),
  /** Expresividad / intensidad emocional (0 = contenida, 1 = muy expresiva). */
  exaggeration: z.number().min(0).max(1.5).optional(),
  /** Cuánto se ciñe a la voz de referencia frente al ritmo propio del modelo. */
  cfgWeight: z.number().min(0).max(1).optional(),
  temperature: z.number().min(0.1).max(1.5).optional(),
  /** Misma semilla + mismos parámetros = misma locución. Si falta, el nodo elige una y la devuelve. */
  seed: z.number().int().min(0).max(2 ** 31 - 1).optional(),
  /** Varias versiones de la misma locución (cada una con otra semilla). */
  variations: z.number().int().min(1).max(MAX_VARIATIONS).default(1),
  /** Pausa entre frases, en milisegundos. */
  sentencePauseMs: z.number().int().min(0).max(1500).default(250),
  /** Normalizar a este LUFS integrado antes de guardar (null = sin normalizar). */
  targetLufs: z.number().min(-30).max(-9).nullable().default(-16),
  /** Cómo quiere el administrador que suene la voz (texto libre). Se guarda con el trabajo y orienta los controles; los modelos actuales no lo reciben como instrucción. */
  stylePrompt: z.string().trim().max(500).optional(),
  /** Jingle/audio de referencia (privado) del que el nodo toma nivel (LUFS) y/o duración. No clona su voz. */
  styleRefAssetId: z.uuid().optional(),
  matchLoudness: z.boolean().default(true),
  matchDuration: z.boolean().default(false),
});
export type TtsParams = z.infer<typeof ttsParamsSchema>;
export type TtsParamsInput = z.input<typeof ttsParamsSchema>;

/** Voz resuelta que el servidor entrega al nodo junto con el trabajo. */
export type JobVoice = {
  id: string;
  provider: string;
  providerVoice: string;
  referenceAssetId: string | null;
  referenceSha256: string | null;
  defaults: Record<string, number>;
};

export type ClaimedJob = {
  id: string;
  kind: "tts";
  provider: string;
  attempt: number;
  params: TtsParams;
  voice: JobVoice;
  /** Audio de referencia de estilo (si el trabajo lo pidió y sigue existiendo). */
  styleRef: { assetId: string; sha256: string } | null;
  leaseSeconds: number;
};

// ---------------------------------------------------------------- protocolo del nodo

const num = z.number().finite();
export const nodeStatusSchema = z.object({
  version: z.string().max(40),
  platform: z.string().max(80).optional(),
  gpu: z
    .object({
      name: z.string().max(120),
      vramTotalMb: num.min(0).max(1_000_000),
      vramFreeMb: num.min(0).max(1_000_000),
      tempC: num.min(0).max(150).optional(),
      utilPct: num.min(0).max(100).optional(),
    })
    .nullable(),
  cpuPct: num.min(0).max(100).optional(),
  ramTotalMb: num.min(0).max(10_000_000).optional(),
  ramFreeMb: num.min(0).max(10_000_000).optional(),
  diskFreeGb: num.min(0).max(1_000_000).optional(),
  loadedProvider: z.string().max(60).nullable(),
  activeJobId: z.uuid().nullable(),
  providers: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        kind: z.string().min(1).max(30),
        available: z.boolean(),
        reason: z.string().max(300).optional(),
        vramMb: num.min(0).max(100_000).optional(),
      }),
    )
    .max(40),
});

export const claimBodySchema = z.object({
  /** Proveedores que el nodo puede ejecutar ahora mismo. */
  providers: z.array(z.string().min(1).max(60)).min(1).max(40),
  loadedProvider: z.string().max(60).nullable().optional(),
});

export const progressBodySchema = z.object({
  progress: z.number().int().min(0).max(100),
  message: z.string().max(200).default(""),
});

export const completeBodySchema = z.object({
  metrics: z.record(z.string(), z.unknown()).default({}),
});

export const failBodySchema = z.object({
  error: z.string().min(1).max(2000),
  /** Reintentar (fallo transitorio: memoria, carga de modelo) o abandonar (texto inválido, modelo ausente). */
  retryable: z.boolean().default(true),
  cancelled: z.boolean().default(false),
});

export const assetQuerySchema = z.object({
  variant: z.coerce.number().int().min(0).max(MAX_VARIATIONS - 1),
  format: z.enum(["wav", "mp3"]),
  seed: z.coerce.number().int().min(0).max(2 ** 31 - 1).optional(),
  lufs: z.coerce.number().min(-80).max(10).optional(),
  truePeakDb: z.coerce.number().min(-80).max(20).optional(),
  /** Solo para MP3 (el servidor no decodifica MP3); el WAV se mide en el servidor. */
  durationSec: z.coerce.number().positive().max(3600).optional(),
});

export const createNodeSchema = z.object({ name: z.string().trim().min(2, "Pon un nombre al nodo.").max(60) });

export const voiceFavoriteSchema = z.object({ favorite: z.boolean() });

export const brandSchema = z.object({
  name: z.string().trim().min(2, "Ponle un nombre (mínimo 2 caracteres).").max(60),
  slogan: z.string().trim().max(160).default(""),
  guide: z.string().trim().max(1500).default(""),
  voiceId: z.uuid().nullable().default(null),
  language: z.enum(LANGUAGES).default("es-CO"),
  stylePrompt: z.string().trim().max(500).default(""),
  speed: z.number().min(0.6).max(1.5).default(1),
  targetLufs: z.number().min(-30).max(-9).default(-16),
  sampleText: z.string().trim().max(MAX_TEXT_CHARS).default(""),
});
export type BrandInput = z.input<typeof brandSchema>;

/** Metadatos de un audio hecho en el navegador. La sonoridad la mide el navegador; el servidor valida formato y duración. */
export const creationMetaSchema = z.object({
  name: z.string().trim().min(2, "Ponle un nombre (mínimo 2 caracteres).").max(80),
  source: z.enum(["jingle", "editor"]),
  lufs: z.coerce.number().min(-70).max(5).optional(),
});

export const styleReferenceSchema = z.object({
  name: z.string().trim().min(2, "Ponle un nombre (mínimo 2 caracteres).").max(80),
  rightsConfirmed: z.literal(true, { error: "Confirma que puedes usar este audio como referencia interna." }),
});

export const referenceVoiceSchema = z.object({
  name: z.string().trim().min(2).max(60),
  gender: z.enum(["male", "female", "neutral"]),
  language: z.enum(LANGUAGES),
  accent: z.string().trim().max(60).default(""),
  description: z.string().trim().max(300).default(""),
  consentHolder: z.string().trim().min(3, "Indica el nombre del propietario de la voz.").max(120),
  consentStatement: z
    .string()
    .trim()
    .min(20, "Describe cómo el propietario autorizó el uso de su voz (mínimo 20 caracteres).")
    .max(500),
  consentConfirmed: z.literal(true, { error: "Debes confirmar que cuentas con la autorización del propietario de la voz." }),
});
