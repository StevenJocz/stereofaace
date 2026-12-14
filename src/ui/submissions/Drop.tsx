import type { ChangeEvent, ReactNode } from "react";

const size = (bytes: number) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

/** Zona para soltar o elegir un archivo: el `input` cubre toda la caja, así arrastrar funciona sin código extra. */
export function Drop({
  name,
  title,
  hint,
  accept,
  file,
  errors,
  onPick,
  children,
}: {
  name: string;
  title: string;
  hint: string;
  accept: string;
  file: File | null;
  errors?: string[];
  onPick: (file: File | null) => void;
  children?: ReactNode;
}) {
  return (
    <div>
      <label className={`sub-drop${file ? " is-full" : ""}${errors ? " is-bad" : ""}`}>
        <input
          type="file"
          name={name}
          accept={accept}
          aria-invalid={!!errors}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onPick(e.target.files?.[0] ?? null)}
        />
        <strong>{file ? file.name : title}</strong>
        <small className="mono">{file ? `${size(file.size)} · toca para cambiar` : hint}</small>
      </label>
      {children}
      {errors?.map((m) => (
        <p key={m} role="alert" className="mono mt-1 text-[#ff8a8a]">
          {m}
        </p>
      ))}
    </div>
  );
}
