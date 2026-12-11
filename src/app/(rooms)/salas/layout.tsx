import type { Metadata } from "next";
import { Suspense } from "react";
import { Header } from "@/ui/Header";
import { Shell } from "@/ui/rooms/Shell";

export const metadata: Metadata = {
  title: "Salas · StereoFace",
  description: "Salas de chat de StereoFace: elige una frecuencia y entra a la conversación.",
};

export default function RoomsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a href="#contenido" className="skip">
        Saltar al contenido
      </a>
      <Header />
      <main id="contenido">
        {/* La ruta actual se lee en el cliente: va dentro de Suspense. */}
        <Suspense fallback={null}>
          <Shell>{children}</Shell>
        </Suspense>
      </main>
    </>
  );
}
