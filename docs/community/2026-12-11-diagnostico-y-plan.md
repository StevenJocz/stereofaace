# StereoFace Community: diagnóstico, arquitectura y plan

Fecha: 2026-12-11. Rama analizada: `feat/chat-comunidad` (desde `main`). Análisis hecho leyendo el código; no se probó nada en producción.

## 1. Diagnóstico de la implementación actual

### Chat

| Aspecto | Hoy |
|---|---|
| Forma | Una sola conversación pública, en un panel flotante ligado a la radio. |
| Identidad | Cuenta obligatoria para escribir. Muestra el nombre visible del Space. |
| Entrega | Sondeo cada 3,5 s. |
| Historial | Ventana de 6 horas; purga a los 2 días. |
| Mensaje | 280 caracteres, sin enlaces, emojis y GIF. |
| Moderación | Borrar y silenciar, desde el estudio. |
| Datos | `chat_messages` (guarda copia del nombre), `chat_mutes`, `song_requests`. |

### Estado del trabajo en curso (etapa 1)

- Hecho y con commit local `6c4a476`: roles del chat (`chat_members`, `roles.ts`, migración `0019`), con sus pruebas. La especificación y el plan van en el mismo commit.
- A medias, sin commit: en `tests/chat.test.ts` y `tests/chat-gifs.test.ts` están las pruebas nuevas del historial permanente. **3 fallan hoy** porque el código aún no existe. También se quitaron las pruebas del reinicio cada 6 horas.
- Antes de empezar pasaban las 912 pruebas.

### Hallazgos que importan antes de crecer

1. **Subidas de imágenes.** Nginx limita el cuerpo a 2 MB (`infra/nginx/templates/stereoface.conf.template:46`) y Spaces admite 5 MB. Con esta plantilla, una foto de más de 2 MB sería rechazada en producción. Conviene comprobarlo en el servidor.
2. **Copias de seguridad.** `infra/backup/backup.sh` solo vuelca PostgreSQL. No copia el volumen de archivos (`stereoface_media`).
3. **Un solo proceso.** El límite de tasa vive en memoria y el diseño de tiempo real también lo hará. Sirve con un contenedor `web`; no con varios.
4. **No existe** bloqueo entre usuarios, borrado de cuenta por la propia persona, sistema de notificaciones ni aplicación instalable (service worker).
5. **Spaces no tiene publicaciones.** Es un perfil personalizable, sin muro ni comentarios. «Ver y compartir publicaciones» exige construirlas.
6. **Avatares en borrador.** La imagen de un Space sin publicar no se sirve a otras personas. Community necesita una regla para esas cuentas.
7. **Privacidad.** No encontré mención del chat en las páginas legales del repositorio (`src/db/legal-pages.ts`).
8. **Producción sin verificar.** `DEPLOY.md` dice que la infraestructura se escribió sin ejecutarse en desarrollo.

## 2. Qué podemos reutilizar

| Pieza | Dónde | Para qué sirve en Community |
|---|---|---|
| Cuentas y sesiones | `users`, `sessions`, cookie `sf_session` | Identidad única. No se crea nada paralelo. |
| Perfil | `space_profiles`, privacidad en JSON | Nombre, avatar, verificado, preferencias. |
| Gustos | `space_profile_genres`, `space_favorite_artists` | Descubrir personas y comunidades. |
| Relaciones | `space_follows`, `follows.ts` | Seguidores y, si es mutuo, contactos. |
| Reportes | `space_reports` | Modelo para reportar mensajes. |
| Archivos | `media/storage.ts`, `space_assets`, validación por contenido | Base para adjuntos. |
| Permisos y auditoría | `rbac.ts`, `audit_logs` | Moderación. |
| Radio | `RadioProvider` en el layout raíz, `nowplaying.ts` | El reproductor no se corta al navegar. |
| Catálogo | `artists`, `releases`, `events`, `articles` | Tarjetas con datos reales. |
| Vídeo y voz | LiveKit (hoy solo cámara de cabina) | Salas en directo. Requiere permisos nuevos. |
| Seguridad | `sameOrigin`, `rateLimit`, Zod | Todas las rutas nuevas. |
| Interfaz | Tokens de `globals.css`, Archivo, JetBrains Mono, Newsreader | Identidad visual ya definida. |

## 3. Qué falta

- **Conversaciones:** salas múltiples, privados, grupos, no leídos, entregado y leído, escribiendo, respuestas, reacciones, edición, fijados, archivar, búsqueda.
- **Multimedia:** adjuntos, miniaturas, vídeo, notas de voz, cuotas.
- **Social:** bloqueo, solicitudes de mensaje, presencia, estados, notificaciones, invitaciones, publicaciones, actividad.
- **Comunidades:** descripción, reglas, roles por comunidad, anuncios, eventos, descubrimiento.
- **Música:** compartir canción, artista o lanzamiento; estado musical; salas de escucha.
- **Confianza:** reportes de mensajes, antispam, borrado de cuenta, exportación de datos, política de retención.

## 4. Cómo conectar Community con Spaces

- La identidad es `users.id`. Community **exige tener Space** (el personal sin Space ya puede crearlo).
- Los mensajes guardan el autor y **leen** nombre, avatar y verificado desde Spaces al mostrarse. Así un cambio de perfil se refleja en todas partes.
- Tocar un nombre abre una ficha corta, que respeta la privacidad del perfil, con enlace a `/@usuario`.
- `/@usuario` gana el botón «Mensaje».
- **Contactos** = seguimiento mutuo. No se crea una tabla de amistad.
- Quien no es contacto envía una **solicitud de mensaje** que la persona acepta o rechaza.
- Bloquear a alguien corta mensajes, seguimiento e invitaciones, en todo StereoFace.
- Un Space desactivado no participa (ya ocurre en el chat).
- La actividad musical está **apagada por defecto** y cada persona decide quién la ve.

## 5. Arquitectura para mensajería privada y grupos

### Un solo modelo de conversación

| Tabla (propuesta) | Contenido |
|---|---|
| `communities` | Nombre, descripción, reglas, imagen, visibilidad. Se crean desde el panel, sin tocar código. |
| `conversations` | Tipo `room`, `group` o `direct`; comunidad opcional; modo «solo altavoces». |
| `conversation_members` | Rol en esa conversación, último leído, silencio, archivado, expulsión. |
| `messages` | Conversación, autor, tipo, texto, respuesta a, tarjeta, editado, borrado. |
| `message_reactions`, `message_attachments`, `message_reports` | Etapas 3 y 4. |
| `user_blocks`, `notifications` | Etapas 2 a 4. |

- `chat_members` (ya creada) queda para el **equipo global**: moderadores y expulsiones de toda la plataforma.
- Los roles por comunidad o grupo van en `conversation_members`.
- Una única función decide quién puede leer y escribir cada conversación. Ninguna ruta consulta mensajes sin pasar por ella.

### Privacidad de los mensajes privados

- El equipo **no** puede leer privados desde el panel ni el estudio. Solo ve lo que alguien reporta.
- **Sin cifrado de extremo a extremo** al principio. El cifrado en el servidor y en las copias es lo realista; el de extremo a extremo complica búsqueda, varios dispositivos y moderación. Hay que decirlo a los usuarios y no prometer lo contrario.

### Tiempo real

- Etapas 1 y 2: SSE para recibir y `POST` para enviar. Alcanza también para presencia.
- Etapa 3: decidir con datos. SSE más `POST` permite «escribiendo» y «leído»; WebSocket compensa si el tráfico lo exige. WebSocket pide un servicio aparte, cambios en Nginx y `LISTEN/NOTIFY` o Redis para comunicar procesos.
- El código separa los eventos del transporte, para cambiarlo sin tocar la lógica.

## 6. Diseño

**Idea rectora: una revista en directo, no un mensajero genérico.**

```
Escritorio                                   Móvil
┌──────┬───────────┬──────────────┬───────┐  ┌──────────────┐
│ Riel │ Lista     │ Conversación │ Ficha │  │ Conversación │
│ Inicio│ Salas    │ Cabecera     │ Sala  │  │ o Lista      │
│ Salas │ Privados │ Mensajes     │ Gente │  ├──────────────┤
│ Gente │ Grupos   │ Redactor     │ Música│  │ Navegación   │
└──────┴───────────┴──────────────┴───────┘  ├──────────────┤
│           Reproductor global (radio)    │  │ Radio        │
└─────────────────────────────────────────┘  └──────────────┘
```

- Ruta propia `/comunidad` dentro del sitio, así la radio sigue sonando. El panel flotante queda como acceso rápido a la sala de la radio.
- **Lobby** de entrada: qué suena, salas con actividad real, eventos y contactos conectados. Sin cifras inventadas.
- En salas públicas, mensajes en columna editorial (sin burbujas); en privados, burbujas sobrias.
- Música como **ficha** con carátula, título en Archivo ancho y datos en JetBrains Mono.
- Base `#07080a`, acento `#c6ff00` solo para estado vivo y acción principal. Mantener el tema claro existente.
- Estilos de Community en hojas propias: `globals.css` ya tiene unas 6.500 líneas.
- Accesibilidad: teclado, lectores de pantalla, contraste y `prefers-reduced-motion`.

Antes de construir la etapa 2 conviene aprobar maquetas navegables de lobby, sala, privado y móvil.

## 7. Migraciones y dependencias

Todas las migraciones son **aditivas**. Drizzle no tiene marcha atrás: se hace copia antes de desplegar.

| Etapa | Migraciones | Dependencias e infraestructura |
|---|---|---|
| 1 | `0019` (hecha). Recomendado: `conversations` y `messages` con una sala «General»; los mensajes actuales se **copian** y `chat_messages` se conserva. | Ninguna nueva. |
| 2 | `communities`, `conversation_members`, `user_blocks`, preferencias de privacidad | Ninguna nueva. |
| 3 | Directos, leídos, reacciones, reportes | WebSocket solo si se decide. |
| 4 | Adjuntos, notificaciones, índices de búsqueda | Búsqueda de PostgreSQL; `web-push` y service worker; procesado de imagen, `ffmpeg` para audio y vídeo; límite de Nginx; copias de archivos; almacenamiento S3 cuando el disco no baste. |
| 5 | Tarjetas musicales, estados | Ninguna obligatoria. |
| 6 | Salas de escucha, asistencia a eventos | LiveKit (coste por uso). |
| 7 | Señales de moderación, consentimientos | API de un modelo de IA (coste por uso). |

## 8. Plan por etapas

| Etapa | Entrega | Se da por terminada cuando |
|---|---|---|
| **1. Estabilizar** | Roles, historial, moderación, auditoría, tiempo real, sobre el modelo de conversación | Dos personas conversan en vivo, se modera desde el chat y no se pierden mensajes al reconectar. |
| **2. Social** | `/comunidad`, lobby, comunidades creables desde el panel, perfiles de Spaces, presencia, bloqueo, reportes, rediseño | Un administrador crea «Techno» sin tocar código y la gente entra desde móvil. |
| **3. Privados** | Directos, solicitudes, leídos, escribiendo, respuestas, reacciones, editar, borrar, silenciar, archivar | Nadie ajeno puede leer un privado, probado en el servidor. |
| **4. Grupos y multimedia** | Grupos, invitaciones, adjuntos, voz, búsqueda, notificaciones | Hay cuotas, validación y copia de los archivos. |
| **5. Música** | Compartir lo que suena, artistas, lanzamientos y artículos; estados musicales | Todo dato musical sale de una fuente real. |
| **6. En directo** | Salas de escucha sobre la radio, eventos con DJ | Resueltos los derechos de lo que se reproduce. |
| **7. IA** | Antispam, ayuda a moderadores, recomendaciones, resúmenes a petición | La persona decide; la IA no sanciona sola ni simula usuarios. |

Las publicaciones en Spaces son un proyecto propio. Se propone abordarlas entre las etapas 4 y 5.

## 9. Riesgos y complejidad

| Etapa | Complejidad | Riesgo principal |
|---|---|---|
| 1 | Media | Huecos o duplicados al reconectar. |
| 2 | Alta | Salas vacías: abrir 8 de golpe dispersa a poca gente. Empezar con 2 o 3. |
| 3 | Alta | Fuga de privados y acoso. |
| 4 | Muy alta | Archivos ilegales o maliciosos, coste de almacenamiento, avisos en iPhone solo con la web instalada. |
| 5 | Media | No hay catálogo de canciones: solo hay radio, artistas, lanzamientos y enlaces. |
| 6 | Muy alta | Licencias musicales y sincronización. |
| 7 | Alta | Coste, falsos positivos y datos enviados a terceros. |

Riesgos transversales:

- **Legal:** datos personales (Ley 1581 de 2012 en Colombia), menores de edad, borrado de cuenta y atención de denuncias. Conviene revisión de un abogado antes de abrir privados.
- **Operación:** moderar una comunidad exige personas, no solo código.
- **Spam:** sin Resend configurado no se verifica el correo. Verificarlo debería ser obligatorio antes de la etapa 3.
- **Alcance:** competir con productos maduros requiere años. La ventaja realista es la identidad musical y la radio, no igualar cada función.

## Decisiones pendientes del dueño del proyecto

1. ¿Adelantar el modelo `conversations` y `messages` a la etapa 1? (Recomendado: sí.)
2. ¿Los visitantes sin cuenta siguen leyendo las salas públicas?
3. ¿Edad mínima para registrarse?
4. ¿Qué 2 o 3 comunidades abren primero?

## Decisión: silencio por conexión (IP)

- El silencio de moderación (admin, jefe, moderador) dura 1 hora y se aplica a la **conexión**, no solo al nombre: quien recarga la página, cambia de nombre de invitado o abre otra cuenta desde la misma IP sigue silenciado.
- Nunca se guarda la IP: solo un hash SHA-256 (con `CHAT_IP_SECRET` si está definido; conviene fijarlo en producción). El hash se guarda junto al mensaje 24 h (para poder silenciar al autor) y se borra después; la tabla `chat_ip_mutes` limpia lo vencido.
- Tope de 1 hora por IP aunque se pida más, porque una red compartida (casa, colegio, oficina) no debe quedar callada horas. El silencio de la cuenta sigue su propio plazo.
- El equipo (quien puede moderar) no sufre el silencio por IP aunque comparta red con el sancionado.
- Quitar el silencio también libera la conexión.
- Los altavoces no silencian: reportan el mensaje con «Reportar al moderador» (cola de Reportes de la sala).
- Migración aditiva: `0025_silencio_ip`.

## Decisiones: colores, stickers, retención y largo de mensaje

- **Mis colores:** cada cuenta elige color de letra y de burbuja (`chat_styles`). Solo se aceptan `#rgb`/`#rrggbb` (nunca CSS libre, porque el color llega a un estilo en línea de todos) y el servidor exige contraste de 4,5:1 para que el texto se lea. Cada mensaje guarda el estilo con el que se escribió (`messages.style`), así que todos en la sala lo ven y cambiarlo después no reescribe lo anterior. Los invitados no personalizan. Migración `0026_estilo_burbuja`.
- **Stickers:** no hay banco público: cada cuenta tiene solo sus **favoritos** (`chat_stickers`, `chat_sticker_favs`). Lo que sube queda en sus favoritos; los de otras personas se guardan con «☆ Guardar» al verlos en el chat, como en WhatsApp. PNG, GIF o WebP (animados también), validados por contenido, máx. 512 KB y 512×512 px, hasta 40 subidos por persona. El dueño borra los suyos; el equipo con `studio:update` puede retirarlos (`sticker-remove`). Se sirven con `nosniff` y CSP `sandbox`. El mensaje guarda solo la referencia `sticker:<id>`. Los invitados no los envían. Migración `0027_stickers`. Pendiente: botón de retirar para el equipo en la interfaz.
- **Retención:** cada sala conserva solo sus últimos 100 mensajes (`KEEP_MESSAGES`). Al escribir, lo anterior se borra de verdad de la base (con sus reportes, en cascada) y del disco (imágenes, voz, dibujos). No toca anuncios ni pedidos de canciones. Consecuencia: el historial no se recupera; «Cargar anteriores» deja de tener qué cargar.
- **Largo de mensaje:** 200 caracteres (`MAX_MESSAGE_CHARS`), exigido en el servidor y mostrado como contador «n / 200» en el campo.

## Límite de personas por sala y solicitudes de cámara

**Límite de 100 personas por sala.** `MAX_ROOM_USERS` en `presence.ts`. Al conectarse con la sala llena, el stream responde un solo evento `full` y la publicación responde 403 `room_full`. El personal con permisos de moderación queda exento. El conteo vive en memoria del proceso, igual que la presencia: sirve con un solo contenedor web.

**Solicitudes de cámara (solo permisos, sin video).** Tabla `chat_camera_requests` (pending, accepted, rejected, ended). Decisiones:
- Solo cuentas; los invitados no piden ni reciben.
- Los dos deben estar dentro de la sala en ese momento. Si quien comparte sale, el acceso deja de contar.
- Un bloqueo en cualquier sentido impide pedir, con el mismo mensaje para no revelar quién bloqueó.
- Solo quien recibe la solicitud la acepta o rechaza. Ambas partes pueden terminar el acceso.
- Tras un rechazo, 10 minutos sin poder volver a pedir a esa persona.
- Tope de 8 entre cámaras abiertas y solicitudes pendientes por persona que mira (`MAX_WATCHING`). No limita cuántas personas ven a quien comparte.
- Límite de 20 solicitudes por minuto por cuenta y 60 por IP.
- El video (WebRTC o servidor de medios) no está implementado. Esta etapa no transmite nada: solo guarda quién tiene permiso de ver a quién.

**Cámaras: administración y moderación sin permiso previo.** Quien puede moderar la sala (administrador, jefe o moderador, `chatPowers().canModerate`) ve la cámara de otra persona sin solicitud: la fila nace con estado `monitor`. Salvaguardas: la cámara debe estar encendida (la persona decide si la comparte), cuenta para el tope de 8, y la persona ve un aviso con el nombre de quien la mira. Solo puede cortarlo apagando su cámara: no hay botón para expulsar a la moderación de su vista. No se oculta quién mira. Un bloqueo o rechazo previo no frena a la moderación. Los altavoces no tienen este permiso.
