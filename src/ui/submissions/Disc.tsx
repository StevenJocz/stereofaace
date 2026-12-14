/** Vinilo con la foto de la banda en la etiqueta. */
export function Disc({ photo, spinning = false }: { photo: string | null; spinning?: boolean }) {
  return (
    <div className={spinning ? "sub-disc is-spinning" : "sub-disc"} aria-hidden="true">
      <div className="sub-disc-label">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- vista previa local del archivo elegido
          <img src={photo} alt="" />
        ) : (
          <span>SF</span>
        )}
      </div>
    </div>
  );
}
