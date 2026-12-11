/** Emojis del selector del chat, por grupos (Unicode: no necesitan imágenes). */
export const EMOJI_GROUPS: { label: string; icon: string; items: string[] }[] = [
  { label: "Caras", icon: "😀", items: ["😀", "😁", "😂", "🤣", "😊", "😍", "🥰", "😎", "🤩", "😉", "😜", "🤪", "😇", "🥳", "😮", "😱", "🥺", "😭", "😅", "🙃", "🤔", "😴", "🤯", "😈"] },
  { label: "Música y fiesta", icon: "🎧", items: ["🎧", "🎶", "🎵", "🎤", "🎸", "🥁", "🎹", "🎷", "🎺", "💃", "🕺", "🪩", "🎉", "🥂", "🍻", "✨", "🌈", "🔊", "📻", "💿", "🎚️", "🎛️", "🔥", "💥"] },
  { label: "Manos y gestos", icon: "👏", items: ["👏", "🙌", "👍", "👎", "🤘", "✌️", "🤙", "💪", "🙏", "👌", "🫶", "🤝", "👋", "🤟", "☝️", "🫡"] },
  { label: "Símbolos", icon: "❤️", items: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💔", "💯", "⭐", "🌟", "⚡", "🚀", "👑", "💎", "✅", "❌", "❓", "❗"] },
  { label: "Animales y naturaleza", icon: "🐶", items: ["🐶", "🐱", "🦊", "🐼", "🐸", "🐵", "🦁", "🐯", "🦄", "🐙", "🦋", "🐝", "🌵", "🌴", "🌹", "🌻", "🍀", "🌙", "☀️", "🌊"] },
  { label: "Comida y bebida", icon: "🍕", items: ["🍕", "🍔", "🌮", "🍟", "🍣", "🍩", "🍫", "🍿", "🍓", "🍉", "🥑", "☕", "🧉", "🍺", "🍷", "🍹", "🧊", "🎂"] },
];

/** Atajos clásicos de texto. Se aplican al mostrar; el mensaje se guarda como se escribió. */
const EMOTICONS: Record<string, string> = { ":)": "🙂", ":(": "🙁", ":D": "😃", ";)": "😉", ":P": "😛", ":O": "😮", "<3": "❤️", ":'(": "😢", xD: "😆", ":|": "😐", ":*": "😘", "B)": "😎" };

/** Solo convierte los atajos separados por espacios (o en los extremos). */
export const withEmoticons = (text: string): string =>
  text
    .split(/(\s+)/)
    .map((part) => (Object.hasOwn(EMOTICONS, part) ? EMOTICONS[part] : part))
    .join("");
