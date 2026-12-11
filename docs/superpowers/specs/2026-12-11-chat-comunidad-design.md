# Chat de comunidad de StereoFace — diseño

Fecha: 2026-12-11. Rama: `feat/chat-comunidad` (creada desde `main`).

## Para qué

Crear una comunidad dentro de stereoface.online: un chat parecido a WhatsApp, dentro de la página, inspirado en 123 Flash Chat. Se empieza por lo básico y después se mejora y se agregan funciones y diseño.

## Enfoques considerados

1. **Ampliar el chat actual con tiempo real por SSE** (Server-Sent Events). Reutiliza cuentas, roles y moderación. No añade servicios.
2. **Servidor WebSocket propio.** Mejor para privados, «escribiendo…» y presencia. Añade un servicio en Docker y Nginx.
3. **Chat externo** (Matrix o Rocket.Chat). Descartado: se ve ajeno y duplica cuentas.

**Elegido por el dueño del proyecto: 1 y 2, empezando por lo básico.** Interpretación propuesta: la fase 1 usa SSE y la opción 2 entra en la fase 3, cuando privados y presencia la justifiquen. No se mantienen dos transportes a la vez.

## Etapas

Las etapas y la visión completa de StereoFace Community están en `docs/community/2026-12-11-diagnostico-y-plan.md` (7 etapas). Este documento cubre solo la **etapa 1: terminar y estabilizar el chat**, aquí llamada fase 1.

## Fase 1

### Modelo de conversaciones (aprobado el 2026-12-11)

- `conversations`: tipo `room`, `group` o `direct`, nombre y modo «solo altavoces». En esta fase solo existe la sala **General**.
- `messages`: todos los mensajes, cada uno en una conversación.
- Los mensajes de `chat_messages` se **copian** a la sala General conservando su número de orden. La tabla antigua se conserva y deja de escribirse.
- Una sola función decide quién lee y escribe cada conversación. En esta fase, cualquier conversación que no sea una sala pública se deniega.
- La migración es aditiva. Si se vuelve a la versión anterior del código, los mensajes escritos después no aparecerán en ella.

### Tiempo real

- Los mensajes nuevos, los borrados y los cambios de estado de la sala llegan por SSE, sin el sondeo de 3,5 s del chat público.
- Al reconectar, el cliente pide lo perdido desde su último `seq`.
- El envío sigue siendo `POST /api/chat/messages`.
- El transporte queda aislado del resto, para cambiarlo por WebSocket en la fase 3 sin tocar la lógica del chat.
- Debe funcionar detrás de Nginx sin retrasos por almacenamiento intermedio.
- La lista de pedidos de canciones puede seguir con sondeo.

### Roles

| Rol en el chat | Quién | Puede |
|---|---|---|
| Administrador | `superadmin` y `admin` de StereoFace | Todo: nombrar moderadores y altavoces, moderar, cambiar el modo de la sala, anunciar. |
| Moderador | Cuenta nombrada por un administrador | Borrar mensajes, silenciar, expulsar y readmitir, activar el modo «solo altavoces». |
| Altavoz | Cuenta nombrada por un administrador | Escribir en modo «solo altavoces» y publicar anuncios. No modera. |
| Miembro | Cualquier cuenta de Spaces | Escribir cuando la sala está abierta. |
| Visitante | Sin cuenta | Solo leer, como hoy. |

- Moderador y altavoz son roles **del chat**. No cambian el rol de la cuenta ni dan acceso al panel.
- `locutor` conserva la moderación que ya tiene desde el estudio (`studio:update`).
- Nadie puede silenciar ni expulsar a un administrador. Un moderador no puede silenciar ni expulsar a otro moderador.
- Los permisos se comprueban en el servidor. La interfaz solo oculta controles.
- Cada acción de moderación y cada nombramiento queda en `audit_logs`.

### Moderación

- **Silenciar:** no puede escribir durante un tiempo elegido.
- **Expulsar:** no puede escribir hasta que lo readmitan. Sigue pudiendo leer, porque la lectura es pública.
- **Modo «solo altavoces»:** solo escriben altavoces, moderadores, administradores y locutores.
- **Anuncio:** mensaje destacado visualmente.
- Moderadores y administradores moderan desde el propio chat, sin entrar al panel.
- Las insignias de rol se ven junto al nombre.

### Historial

- Desaparecen el reinicio cada 6 horas y la purga a los 2 días.
- Al abrir el chat se ven los últimos 50 mensajes, con opción de cargar anteriores.
- Los mensajes borrados dejan de mostrarse, pero se conservan en la base de datos.
- Los mensajes que existan al desplegar quedan visibles.

### Emoticones

- Se amplía el selector actual (emojis Unicode y GIF propios) con grupos parecidos a los de un chat clásico.
- No se copian imágenes de 123 Flash Chat.
- Los atajos de texto como `:)` o `:D` se muestran como emoji.

### Interfaz

- Se mantiene el panel «Chat en Vivo» actual y su estilo. El rediseño tipo WhatsApp es de la fase 2.
- El interruptor del estudio que enciende o apaga el chat se mantiene. Para la comunidad, el equipo lo deja encendido.

## Decisiones propuestas (revisar)

- Límite por mensaje: de 280 a 1000 caracteres.
- Los enlaces siguen bloqueados, para evitar spam.
- Con un solo contenedor `web`, el aviso entre conexiones se hace en memoria. Si algún día hay varias instancias, se pasa a `LISTEN/NOTIFY` de PostgreSQL.

## Restricciones

- Next.js 16.4.6: leer la guía en `node_modules/next/dist/docs/` antes de escribir código (`AGENTS.md`).
- Drizzle y PostgreSQL; las migraciones son la 0019 (roles) y la 0020 (conversaciones).
- Sin commits sin autorización del dueño, sin push y sin despliegue.
- Las pruebas con `vitest` siguen pasando; las del reinicio cada 6 horas se actualizan.
- El chat del estudio (`DeskChat`), los pedidos de canciones y los GIF propios siguen funcionando.

## Privacidad

Con historial permanente, la política de privacidad del sitio debe decir que los mensajes se guardan y quién puede verlos. El texto lo publica el equipo antes de desplegar.

## Fuera de la fase 1

Salas múltiples, privados, grupos, «escribiendo…», presencia, cámara, voz, archivos adjuntos, cifrado de extremo a extremo y notificaciones push.

## Sería un fracaso si

- Un miembro puede moderar saltándose la interfaz.
- El chat pierde mensajes al reconectar.
- La radio se corta o la página se vuelve lenta por culpa del chat.

## Queda a criterio de quien lo construya

Estructura de tablas, nombres de rutas, forma de los eventos SSE y ubicación de los controles dentro del panel.
