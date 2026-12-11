# Traspaso: transmitir el video de las cámaras de la comunidad

> **Actualización (misma fecha).** La decisión fue usar **LiveKit**, y la parte de código ya está hecha: `src/modules/chat/cam-video.ts` (tokens y cortes), la acción `token` de `/api/chat/cameras`, y `src/ui/rooms/Cameras.tsx` (publicar con `usePublishCamera`, ver con `CameraVideo`). Cada persona publica en su propia sala de LiveKit (`cam-<sala>-<persona>`) y solo recibe token de ver quien tiene una solicitud aceptada vigente o es moderación; apagar la cámara cierra la sala y dejar de ver expulsa al espectador. Usa las mismas variables que la cabina (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`), así que no hace falta código nuevo para Cloud ni para autoalojado. **Falta, y es lo que toca a quien tenga acceso al servidor:** comprobar que esas tres variables están en el `.env` de producción, que el plan de LiveKit admite el uso (ahora son varias salas pequeñas, no una), y hacer la prueba de la sección 5 con dos navegadores reales. Sin esas variables, las ventanas muestran «El video de las cámaras no está disponible en este momento.» en vez de fingir imagen. Límite conocido: si alguien es bloqueado o expulsado de la sala con la ventana ya abierta, su conexión de video seguiría hasta que se apague la cámara o salga; los tokens solo duran 2 minutos para entrar.

Documento para una sesión de IA (o una persona) con acceso al servidor de StereoFace. Pide preparar la infraestructura y conectar el video real a las cámaras de las salas de chat. Léelo entero antes de tocar nada. Si algo de lo que dice aquí no coincide con lo que ves en el servidor o en el código, confía en lo que ves y anota la diferencia.

## 1. Qué existe ya y qué falta

**Existe (ya está en `main`, etapa 3 del chat):** la capa de permisos de las cámaras, sin video.

- Cada persona con cuenta puede **encender su cámara** en una sala. Eso solo la marca como disponible; todavía no transmite nada.
- Otra persona puede **pedir ver** esa cámara. La dueña acepta o rechaza. Se pueden ver **hasta 8 cámaras a la vez** (activas más pendientes).
- La administración y la moderación de la sala ven la cámara **sin pedir permiso**, y la persona vigilada recibe un aviso con el nombre. Solo puede cortarlo apagando su cámara.
- Un bloqueo entre dos personas impide pedir (no aplica a la moderación). Tras un rechazo hay 10 minutos de espera.
- La interfaz muestra una **ventana flotante y movible por cada cámara concedida**. Hoy dice «Permiso concedido. El video aún no está conectado.».

**Falta (lo que se pide aquí):** que esas ventanas muestren video de verdad.

Dónde mirar en el código:

| Qué | Dónde |
|---|---|
| Tabla de permisos (`pending`, `accepted`, `monitor`, `rejected`, `ended`) | `src/modules/chat/schema.ts` (`chatCameraRequests`), migración `drizzle/0028_solicitudes_camara.sql` |
| Reglas de negocio | `src/modules/chat/cameras.ts` (`requestCamera`, `answerCameraRequest`, `endCameraAccess`, `setCameraOn`, `cameraState`) |
| Quién está en la sala, cámara encendida | `src/modules/chat/presence.ts` (en memoria del proceso) |
| Endpoint HTTP | `src/modules/chat/http.ts` (`chatCamerasHandler`), ruta `src/app/api/chat/cameras/route.ts` |
| Ventanas flotantes | `src/ui/rooms/Cameras.tsx` (`FloatingCameras`) |
| Pruebas | `tests/chat-cameras.test.ts` |
| Decisiones y salvaguardas | `docs/community/2026-12-11-diagnostico-y-plan.md`, sección «Cámaras» |

## 2. Recomendación técnica: LiveKit

El proyecto **ya usa LiveKit** para la cámara de cabina (video del locutor hacia YouTube): ver `DEPLOY.md`, sección 17, y `src/modules/video/` (`livekit.ts`, `gateway.ts`, `config.ts`). Las variables `LIVEKIT_URL`, `LIVEKIT_API_KEY` y `LIVEKIT_API_SECRET` ya existen en `docker-compose.yml`.

Para las cámaras de la comunidad se recomienda **el mismo LiveKit** (un servidor de medios, SFU), no WebRTC directo entre personas. Motivo: cada espectador recibe hasta 8 flujos, y con conexiones directas el emisor tendría que subir su video una vez por espectador. Con un SFU el emisor sube una sola vez.

Decisión que **no está tomada y debe tomar la persona dueña del proyecto** (pregúntale antes de seguir):

1. **LiveKit Cloud (el proyecto actual o uno nuevo).** No hay nada que abrir en el servidor, pero cuesta según minutos y participantes. Revisa el plan: el uso de la comunidad puede ser mucho mayor que el de la cabina.
2. **LiveKit autoalojado en este servidor.** Sin coste por minuto, pero hay que abrir puertos, operar otro servicio y dimensionar CPU y ancho de banda. 2 vCPU y 2 a 4 GB (lo que pide `DEPLOY.md`) probablemente no alcanzan para muchas cámaras a la vez.

Si es autoalojado, lo habitual es: `livekit-server` en un contenedor nuevo dentro de `docker-compose.yml`, TLS para la señalización detrás de Nginx, y estos puertos abiertos hacia Internet en el firewall del servidor: `7881/tcp` (WebRTC sobre TCP) y el rango `UDP` de medios (por defecto `50000-60000/udp`, se puede acotar), más `3478/udp` y `5349/tcp` si se activa TURN. Comprueba antes si el servidor está detrás de CGNAT o de Cloudflare Tunnel (la cabina funciona así hoy, solo con salidas HTTPS): **WebRTC necesita puertos UDP alcanzables**, y un túnel HTTP normal no los pasa. Si es el caso, LiveKit Cloud es la opción realista.

## 3. Lo que debe hacer la sesión de infraestructura

1. Confirmar con el dueño del proyecto cuál de las dos opciones de la sección 2 se usa.
2. **No tocar** `.env`, `docker-compose.yml`, `Dockerfile` ni `infra/` sin avisar. Según `.github/workflows/ci-cd.yml`, el despliegue solo sincroniza código (`src`, `public`, `drizzle`, `scripts`, `docs` y algunos archivos de configuración) y **nunca** esos archivos del servidor. Los cambios de infraestructura se hacen a mano en `/opt/stereoface` y se anotan en `DEPLOY.md`.
3. Si es autoalojado: añadir el servicio, las reglas de firewall y el proxy; verificar que un navegador externo conecta (no solo desde la red del servidor).
4. Dejar en el `.env` del servidor las variables de LiveKit que correspondan y reiniciar solo `web` (`docker compose up -d web`).
5. Anotar en `DEPLOY.md` una sección nueva («Cámaras de la comunidad») con lo hecho, los puertos abiertos, cómo rotar claves y cómo cortarlo todo.
6. Variable pendiente de la etapa 3, que no tiene que ver con video pero conviene aprovechar: definir `CHAT_IP_SECRET` (cadena larga aleatoria) en el `.env` del servidor y pasarla al servicio `web` en `docker-compose.yml`. Sin ella, el hash de IP del silencio de moderación usa solo la sal por defecto.

## 4. Lo que debe hacer el código (si la sesión también programa)

Contrato de seguridad que **no se puede relajar**:

- **El permiso lo decide el servidor, nunca el navegador.** Una persona solo recibe un token de LiveKit para **ver** a otra si en `chatCameraRequests` hay una fila viva entre las dos en esa sala, con estado `accepted` (o `monitor` si quien mira modera). Hay que reutilizar `cameraState` o una consulta equivalente, no duplicar la regla.
- **Publicar:** el token de publicación solo se entrega a quien tiene su cámara encendida en la sala (`cameraOn` en `presence.ts`) y es cuenta con sesión, no invitada. Tokens de vida corta (minutos) y un solo uso, como ya hace la cabina.
- **Ver:** el token de visualización es solo de suscripción y solo a las pistas de las personas autorizadas. Hasta 8 a la vez por espectador, igual que el límite del servidor (`MAX_WATCHING` en `cameras.ts`). Cuenta también las que ya se ven.
- **Cortar de verdad:** cuando se apaga la cámara (`setCameraOn(..., false)`), se termina un acceso (`endCameraAccess`), alguien sale de la sala o se banea o bloquea, hay que **quitar la suscripción en LiveKit** (o echar al participante de la sala), no solo ocultar la ventana. Hoy esos eventos ya publican avisos en `src/modules/chat/hub.ts` (`cameras`, `presence`); engancha ahí.
- **Una sala de LiveKit por sala de chat** (nombre derivado del `id` de la conversación), no una global.
- **Privacidad:** sin grabación ni egreso. Sin audio: solo video, igual que la cabina, salvo que el dueño pida otra cosa. Nunca guardar ni registrar claves, tokens ni identificadores de pista.
- **Moderación:** la moderación ve sin pedir permiso, pero siempre con el aviso a la persona vigilada. No hay que ocultar quién mira ni quitar ese aviso.
- **Sin simulaciones:** si LiveKit no está configurado, la interfaz debe decir que el video no está disponible, no fingir una imagen. El texto actual de las ventanas («El video aún no está conectado») debe sustituirse por el video real o por un error claro.
- El navegador pide permiso de cámara al encender; manejar el rechazo del permiso y que la cámara física se libere al apagar.

Sugerencia de reparto en el código: un módulo nuevo `src/modules/chat/cam-video.ts` (emitir tokens y cortar accesos, usando `src/modules/video/livekit.ts` como base), una ruta nueva bajo `src/app/api/chat/cameras/` para pedir el token, y en `src/ui/rooms/Cameras.tsx` conectar cada ventana a su pista. Pruebas primero (TDD), como en `tests/chat-cameras.test.ts`: que sin permiso no se emite token de ver, que el noveno no se emite, que apagar la cámara corta el acceso.

## 5. Cómo comprobar que salió bien

1. Dos cuentas de prueba en la misma sala, en dos navegadores distintos (una de ellas fuera de la red del servidor).
2. La primera enciende su cámara. Aparece el icono en la lista de la otra.
3. La segunda pide verla desde el icono. La primera ve la solicitud y acepta. La ventana flotante de la segunda muestra el video.
4. La primera apaga la cámara: el video se corta en la otra en segundos.
5. Una tercera cuenta sin permiso **no** consigue token de ver aunque llame al endpoint directamente.
6. Con 8 cámaras vistas, la novena se rechaza.
7. Una cuenta de moderación ve la cámara sin pedir permiso y la persona recibe el aviso.
8. `npm run typecheck`, `npm run lint` y `npx vitest run` en verde antes de subir.

## 6. Reglas de trabajo heredadas del proyecto

- Los permisos se validan en el backend, no solo en la interfaz.
- Migraciones solo aditivas, nada destructivo.
- No hacer push ni desplegar sin que el dueño lo confirme: un push a `main` despliega a producción.
- No inventar usuarios ni actividad artificial para parecer una comunidad activa.
- Documentar las decisiones de arquitectura en `docs/community/`.
