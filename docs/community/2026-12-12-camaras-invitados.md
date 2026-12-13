# Cámaras: invitados, vista propia y lista de la sala

## Decisiones

- **Los invitados pueden pedir ver una cámara.** Solo piden, miran y dejan de mirar. No encienden cámara ni aceptan solicitudes. Cada acceso sigue necesitando que la persona dueña de la cámara acepte.
- **Base de datos (migración `0029_camaras_invitados`, solo agrega).** `chat_camera_requests.viewer_id` deja de ser obligatorio y se añade `guest_id` (se borra en cascada con el invitado). Cada solicitud tiene uno de los dos.
- **Identidad en la sala.** Un invitado se identifica por su clave de presencia (`g` + id), la misma que usan los mensajes y los silencios.
- **Sanciones.** Un invitado silenciado, o una conexión silenciada, no puede pedir ni recibir token para mirar. Límite: 5 solicitudes por minuto.
- **Lista de usuarios.** Los invitados con nombre aparecen marcados como «Invitado». Quien entra sin nombre no aparece.

## Límites conocidos

- Un invitado no se puede bloquear. Tras un rechazo, podría volver con otro nombre (máximo 8 nombres por hora desde la misma conexión).
- El video necesita `LIVEKIT_URL`, `LIVEKIT_API_KEY` y `LIVEKIT_API_SECRET` en el `.env` del servidor. Sin ellas, al encender la cámara se apaga y aparece el aviso.
