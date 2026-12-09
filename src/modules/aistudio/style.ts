/**
 * Del texto libre «cómo quiero la voz» a controles concretos. Es una interpretación por reglas (sin IA):
 * los modelos de voz actuales no aceptan instrucciones en lenguaje natural, así que lo que sí se puede
 * hacer es ajustar velocidad/expresividad, sugerir género y avisar de lo que NO se puede lograr con un texto.
 * Código puro: lo usa también la interfaz.
 */
export type StyleSuggestion = {
  speed?: number;
  exaggeration?: number;
  cfgWeight?: number;
  gender?: "male" | "female";
  /** Qué se interpretó y qué queda fuera de alcance, en castellano claro. */
  notes: string[];
};

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export function suggestFromPrompt(prompt: string): StyleSuggestion {
  const t = norm(prompt);
  const out: StyleSuggestion = { notes: [] };
  const has = (re: RegExp) => re.test(t);

  if (has(/\b(rapid[oa]|dinamic[oa]|agil|veloz|acelerad[oa]|ritmo alto)\b/)) {
    out.speed = 1.12;
    out.notes.push("Ritmo más rápido (velocidad 1.12×).");
  } else if (has(/\b(lent[oa]|pausad[oa]|calmad[oa]|relajad[oa]|tranquil[oa])\b/)) {
    out.speed = 0.9;
    out.notes.push("Ritmo más pausado (velocidad 0.90×).");
  }
  if (has(/\b(energetic[oa]|energic[oa]|entusiast\w*|potente|vibrante|emocionante|euforic[oa]|intens[oa]|con fuerza)\b/)) {
    out.exaggeration = 0.8;
    out.notes.push("Más energía (expresividad 0.8).");
  } else if (has(/\b(suave|intim[oa]|sereno|sobri[oa]|serio|contenid[oa]|neutr[oa])\b/)) {
    out.exaggeration = 0.3;
    out.notes.push("Tono contenido (expresividad 0.3).");
  } else if (has(/\b(natural|conversacional|cercan[oa]|amigable)\b/)) {
    out.exaggeration = 0.5;
    out.cfgWeight = 0.5;
    out.notes.push("Tono natural y cercano (expresividad 0.5).");
  }
  const radio = has(/\b(radio|imaging|jingle|promo|emisora)\b/);
  if (radio) {
    out.speed ??= 1.08;
    out.exaggeration ??= 0.7;
    out.notes.push("Estilo de locución de radio/jingle: ritmo ágil y expresividad alta (velocidad 1.08×, expresividad 0.7). El acabado de radio (compresión, brillo, reverberación) llega con el Jingle Studio.");
  }
  if (has(/\b(top ?radio ?jingles?|igual que|identic[oa]|clon\w*|la voz de)\b/)) {
    out.notes.push("Se puede acercar el estilo, pero no copiar la voz de locutores o empresas concretas sin su autorización. Usa una voz integrada o registra una muestra autorizada con su consentimiento en «Voces».");
  }
  if (has(/\b(hombre|masculin[oa]|grave|profund[oa]|ronc[oa]|varon)\b/)) {
    out.gender = "male";
    out.notes.push("Voz masculina.");
  } else if (has(/\b(mujer|femenin[oa]|aguda)\b/)) {
    out.gender = "female";
    out.notes.push("Voz femenina.");
  }
  if (has(/\b(colombian[oa]|paisa|costen[oa]|rolo|bogotan[oa]|caleñ[oa]|cale[nñ][oa])\b/)) {
    out.notes.push("El acento no se pide con texto: depende de la voz. Para acento colombiano real registra una muestra de referencia autorizada en «Voces».");
  }
  if (has(/\b(calid[oa]|profund[oa]|grave|ronc[oa]|brillante|aterciopelad[oa])\b/)) {
    out.notes.push("El timbre (cálido, grave, brillante…) lo define la voz elegida, no el texto: prueba varias voces o una muestra de referencia.");
  }
  if (out.notes.length === 0) out.notes.push("No reconocí rasgos que se puedan traducir a controles; elige la voz y ajusta los controles a mano.");
  return out;
}
