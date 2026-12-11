import type { ChatRole } from "@/modules/chat/roles";
import "@/ui/chat/roles.css";

/** Foto del Space o iniciales, con el color del rango. */
export function Avatar({ nickname, url, role }: { nickname: string; url: string | null; role: Exclude<ChatRole, "member"> | null }) {
  return (
    <span className={role ? `chat-avatar role-${role}` : "chat-avatar"} aria-hidden="true">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- avatar del Space, servido por /s
        <img src={url} alt="" width={36} height={36} loading="lazy" />
      ) : (
        nickname.replace(/^@/, "").slice(0, 2).toUpperCase()
      )}
    </span>
  );
}
