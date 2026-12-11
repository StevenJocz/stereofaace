import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { getRoom, type Room } from "@/modules/chat/rooms";
import { AuthGate } from "@/ui/chat/parts";
import { RoomView } from "@/ui/rooms/Room";

type Params = Promise<{ sala: string }>;

async function Sala({ params }: { params: Params }) {
  await connection();
  const { sala } = await params;
  const user = await getCurrentUser();
  let room: Room;
  try {
    room = await getRoom(await getDb(), sala, { signedIn: user !== null });
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    if (error.code !== "auth_required") notFound();
    return (
      <div className="salas-section">
        <AuthGate what="entrar a esta sala" />
      </div>
    );
  }
  // La clave obliga a empezar de cero al cambiar de sala: nada de una sala se arrastra a otra.
  return <RoomView key={room.slug} room={room} />;
}

export default function RoomPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<p className="salas-section mono muted">Cargando la sala…</p>}>
      <Sala params={params} />
    </Suspense>
  );
}
