/**
 * Catálogo de proveedores de IA que el panel conoce. El nodo informa cuáles tiene disponibles de verdad; este
 * catálogo solo describe sus capacidades y licencias para la interfaz. Añadir un modelo = una entrada aquí y un
 * adaptador en el nodo (`ai-studio/node/stereoface_node/providers/`).
 */
export type ProviderInfo = {
  id: string;
  name: string;
  kind: "tts";
  license: string;
  /** Qué controles de la interfaz tienen efecto real con este proveedor. */
  controls: { speed: boolean; exaggeration: boolean; cfgWeight: boolean; temperature: boolean; seed: boolean; reference: boolean };
  note: string;
};

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "chatterbox",
    name: "Chatterbox Multilingual",
    kind: "tts",
    license: "MIT (código y pesos)",
    controls: { speed: true, exaggeration: true, cfgWeight: true, temperature: true, seed: true, reference: true },
    note: "Voz expresiva con 23 idiomas y clonación a partir de una muestra. El acento sigue a la muestra de referencia.",
  },
  {
    id: "kokoro",
    name: "Kokoro 82M",
    kind: "tts",
    license: "Apache 2.0 (código y pesos)",
    controls: { speed: true, exaggeration: false, cfgWeight: false, temperature: false, seed: false, reference: false },
    note: "Muy rápida y ligera, con voces fijas. Sin clonación ni control de emoción. Útil como vista previa.",
  },
  {
    id: "mock",
    name: "Sintetizador de pruebas",
    kind: "tts",
    license: "Propio (no es voz humana)",
    controls: { speed: true, exaggeration: false, cfgWeight: false, temperature: false, seed: true, reference: false },
    note: "Solo para probar la cola y el nodo sin GPU. No produce habla.",
  },
];

export const providerInfo = (id: string): ProviderInfo | undefined => PROVIDERS.find((p) => p.id === id);

/** Voces integradas que se registran en la biblioteca la primera vez. */
export const BUILTIN_VOICES = [
  { provider: "kokoro", providerVoice: "em_alex", name: "Alex", gender: "male", language: "es-419", accent: "Español neutro", description: "Voz masculina de Kokoro. Castellano/neutro, sin acento colombiano." },
  { provider: "kokoro", providerVoice: "em_santa", name: "Santa", gender: "male", language: "es-419", accent: "Español neutro", description: "Voz masculina de Kokoro, más grave." },
  { provider: "kokoro", providerVoice: "ef_dora", name: "Dora", gender: "female", language: "es-419", accent: "Español neutro", description: "Voz femenina de Kokoro." },
  { provider: "chatterbox", providerVoice: "default", name: "Chatterbox · voz base", gender: "neutral", language: "es-419", accent: "Según el modelo", description: "Voz por defecto del modelo, sin muestra de referencia. Para una voz con acento colombiano, registra una muestra autorizada." },
  { provider: "mock", providerVoice: "tone", name: "Prueba (tono)", gender: "neutral", language: "es-419", accent: "", description: "Solo pruebas de infraestructura." },
] as const;
