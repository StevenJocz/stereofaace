# Seguridad

| Riesgo | Control (dónde) |
|---|---|
| Acceso de no administradores | Recurso RBAC `aistudio` solo para `admin`/`superadmin` (`src/lib/rbac.ts`). **Cada servicio** vuelve a llamar `assertCan` (no solo la interfaz); las páginas usan `requirePermission` y 404 si el módulo está apagado. Prueba que recorre los 7 roles. |
| CSRF en mutaciones del admin | `sameOrigin` (cabecera `Origin`) + cookie SameSite=Lax (`adminGuard`). |
| Nodo suplantado | Token de 256 bits (`sfn_…`), solo se guarda su **SHA-256**, se muestra una vez, revocable al instante (se comprueba en cada petición). El nodo solo conecta por HTTPS (HTTP solo localhost). |
| Nodo que toca trabajos ajenos | Toda ruta del nodo verifica `job.nodeId === nodo`; subir audio exige trabajo `running` suyo y no cancelado. |
| Descarga de muestras de voz | Solo el nodo con un trabajo `running` que use esa voz; el administrador no las recibe por la ruta de audios; verificación sha256 en el nodo. |
| Archivos maliciosos | El contenido se valida por **firma/cabecera** (WAV parseado, MP3, audio de muestra), con límites de tamaño comprobados por `Content-Length` y durante la lectura. Claves de almacenamiento uuid (sin rutas del cliente). Escritura atómica. |
| Inyección de comandos | FFmpeg se invoca con **lista de argumentos** (sin shell); los valores (bitrate, velocidad) se validan; el texto del usuario nunca llega a un comando. Prueba incluida. |
| Abuso / saturación | Texto ≤1500, ≤4 versiones, cola ≤25, cuerpos JSON ≤64 KB, audios ≤80 MB, muestras ≤25 MB; límite de tasa de Nginx. |
| Clonación sin permiso | Crear una voz de muestra exige nombre del propietario, declaración de ≥20 caracteres y casilla de confirmación; queda `consent_by/at`. Eliminación **permanente** de muestra y registro. Auditoría de cada acción (`aistudio.*`). |
| Privacidad | Audios y muestras en volumen privado, servidos con `Cache-Control: private, no-store` y `nosniff`; nada se publica automáticamente. |
| Secretos | Token del nodo solo en `.env` del PC (ignorado por Git). Ningún modelo, peso, audio o secreto está en Git (`.gitignore`). |
| API local del nodo | Solo `127.0.0.1`, rechaza `Host` no local (anti DNS-rebinding), sin CORS. |
| Marca de agua | Chatterbox inserta una marca inaudible (PerTh) en sus audios; no se elimina. |

**Pendiente (Fase 7):** limitación de tasa por usuario en las rutas de creación, rotación de tokens con caducidad, y alerta de disco.

## Referencias, aprobación y envío

- El jingle de referencia es privado como las muestras de voz: no se sirve al navegador, solo al nodo que ejecuta un trabajo que lo usa, y exige confirmar que se puede usar como referencia interna. Solo se miden nivel y duración.
- No se imitan voces de terceros: una voz desde muestra exige consentimiento registrado (titular, declaración, usuario, fecha). El prompt avisa cuando se pide «igual que»/«clon».
- Aprobar es admin-only (`aistudio:update`) y queda en la auditoría (tipo, destino, estado por archivo; nunca el SAS).
- AzuraCast: se usa la clave ya guardada en «Ajustes del estudio» (solo servidor, nunca al navegador); el cliente no sigue redirecciones, así que la clave no viaja a otro host. Los errores mostrados no la incluyen (hay pruebas). Carpeta de destino sin lista asociada = nada suena solo.
- El SAS de Azure vive solo en el entorno del servidor; los errores y el estado que ve la interfaz no lo incluyen (hay pruebas). Rutas de carpeta: se calculan a partir de caracteres seguros y se verifica que no salgan del destino.
- Creaciones del navegador (Editor/Jingle): requieren `aistudio:create`; el servidor comprueba que el WAV y el MP3 sean audio real (cabeceras y duración ≥ 0,3 s), límite de 80 MB por archivo, y si algo falla borra lo ya escrito. La sonoridad que envía el navegador es informativa. Se aprueban y exportan por el mismo camino (y con las mismas protecciones) que lo del nodo; el nodo nunca reclama estos trabajos (nacen `succeeded`).
- La música que se mezcla en el Jingle Studio no se sube: solo el resultado. La casilla de derechos es una confirmación de interfaz, no un registro.
- Enviar al destino no equivale a publicar en la radio: la biblioteca y la programación no se tocan.
