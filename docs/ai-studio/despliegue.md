# Despliegue en el servidor

El módulo **no cambia nada** si no lo activas. Pasos (sin tocar producción hasta que lo decidas):

1. **Migración:** `drizzle/0019_ai_studio.sql` (crea `ai_nodes`, `ai_voices`, `ai_jobs`, `ai_assets`; solo tablas nuevas, sin tocar las existentes). Se aplica con el servicio `migrate` habitual.
2. **Variables de `web`:**
   | Variable | Valor |
   |---|---|
   | `AI_STUDIO_ENABLED` | `1` para encender (por defecto `0`) |
   | `AI_STUDIO_ROOT` | `/data/ai-studio` (volumen privado) |
   | `AI_STUDIO_MAX_ACTIVE_JOBS` | opcional, por defecto 25 |
3. **Volumen:** `stereoface_ai_studio:/data/ai-studio` (ya añadido a `docker-compose.yml`; el `Dockerfile` crea y entrega la carpeta a `app`). En el servidor real el compose es propio (ver PROGRESS.md): añade el volumen y las variables allí a mano.
4. **Tamaño de subida:** el nodo sube WAV de 24 bits (≈ 6 MB por minuto de locución) y tú subes muestras de voz. Nginx limita a 2 MB por defecto: `infra/nginx/templates/stereoface.conf.template` ya trae `location /api/ai-studio/ { client_max_body_size 80m; }`. **Si usas Nginx Proxy Manager** (como el servidor actual), añade en el host del sitio, pestaña *Advanced*:
   ```
   location /api/ai-studio/ { client_max_body_size 80m; proxy_pass http://<web>:3000; }
   ```
   o sube `client_max_body_size` a 80m para esa ruta. Cloudflare (plan gratuito) admite cuerpos de hasta 100 MB.
5. Reiniciar `web`, entrar como admin → aparece «AI Studio» en el menú → **Nodo de IA** → crear token.

**Apagar:** `AI_STUDIO_ENABLED=0` y reiniciar `web`. Menú, páginas y API desaparecen; los datos se conservan.

**Espacio en disco:** los audios se acumulan en `/data/ai-studio`. Un WAV 24-bit/48 kHz mono ≈ 8,6 MB por minuto. La UI permite borrar audios (fila + archivo). La limpieza automática y el monitoreo de disco del servidor llegan en la Fase 7; mientras tanto vigila el volumen.

**Copias de seguridad:** incluye el volumen `stereoface_ai_studio` y las tablas `ai_*` si quieres conservar voces de muestra y consentimientos.

## Prompt de estilo, jingle de referencia y envío de audios aprobados

**Prompt «cómo quiero la voz».** Texto libre (≤ 500) que se guarda con el trabajo. «Aplicar sugerencias» lo traduce por reglas (sin IA) a velocidad, expresividad y género de voz, y avisa de lo que un texto no puede lograr (timbre, acento). Los modelos actuales (Kokoro, Chatterbox) no aceptan instrucciones en lenguaje natural: el timbre y el acento los define la **voz elegida** o una **muestra autorizada** en «Voces».

**Jingle de referencia (MP3/WAV).** Se sube en Voice Studio, queda privado (no se sirve al navegador) y el nodo lo descarga solo mientras ejecuta un trabajo que lo usa. El nodo mide su duración y su nivel LUFS y, según las casillas, **iguala el nivel** y/o **ajusta el ritmo** (±25 %) de la locución. **No copia su voz ni su música.** Para acercarse al estilo de una marca de jingles (p. ej. «Top Radio Jingles») sirve el ritmo, el nivel y la expresividad; **la voz concreta de sus locutores no se imita sin su autorización**: si la tienes, regístrala como muestra con consentimiento (Voces).

**Aprobar y enviar.** En cada versión: tipo (Jingle · Comercial · Locución · Otro) + nombre opcional → «Aprobar y enviar». Es un acto explícito del administrador; nada se envía sin aprobar. Se puede reintentar si falló (queda aprobado y con el error visible).

### Destino principal: AzuraCast (`AI_STUDIO_EXPORT_DRIVER=azuracast`)

Sube el audio a la **biblioteca de la estación de AzuraCast** reutilizando la dirección, la estación y la **clave API ya guardadas en «Ajustes del estudio»** (`/admin/radio/studio/ajustes`; no hay secretos nuevos). Usa el mismo cliente que la biblioteca del estudio: `POST /api/station/<estación>/files` y `POST …/files/directory`.

- Ruta: `<prefijo>/<tipo>/<fecha>-<nombre>-<id>.mp3`, p. ej. `ai-studio/jingles/2026-12-09-spot-verano-1a2b3c4d.mp3` (carpetas `jingles`, `comerciales`, `locuciones`, `otros`; se crean solas). En el servidor equivale a `/var/azuracast/stations/stereo_face/media/ai-studio/…`.
- **Solo MP3** por defecto (es lo que la biblioteca de la radio usa); el WAV 24-bit maestro se queda en AI Studio. Para enviar ambos: `AI_STUDIO_EXPORT_FORMATS=mp3,wav`.
- La clave API necesita permiso de gestionar la biblioteca (media) de la estación. Si falta o es inválida, el estado lo avisa y el envío falla con un mensaje claro.
- ⚠️ **Que esté en la biblioteca no es que salga al aire**… salvo que la carpeta esté asignada a una lista de reproducción. En AzuraCast se puede asociar una carpeta a una lista (los archivos nuevos entran solos). **Deja `ai-studio/` sin asignar a ninguna lista**: así nada suena hasta que alguien lo agregue a una lista o al Cart Wall a propósito.

### Otros destinos (opcionales)

Carpeta del servidor (`folder`, útil si la carpeta de AzuraCast está montada en el contenedor de StereoFace) o Azure Blob (`azure-blob`): envían WAV y MP3 a `<destino>/<prefijo>/<tipo>/<año>/<mes>/…`, sin sobrescribir.

| Variable | Valor |
|---|---|
| `AI_STUDIO_EXPORT_DRIVER` | `off` (defecto: solo marca) · **`azuracast`** · `folder` · `azure-blob` |
| `AI_STUDIO_EXPORT_FORMATS` | `mp3`, `wav` o `mp3,wav` (defecto: AzuraCast `mp3`; los demás ambos) |
| `AI_STUDIO_EXPORT_DIR` | `folder`: ruta **absoluta** del servidor (puede ser un volumen montado; añádelo al compose) |
| `AI_STUDIO_AZURE_SAS_URL` | `azure-blob`: URL del **contenedor** con token SAS de escritura (`https://cuenta.blob.core.windows.net/contenedor?sv=…&sig=…`). Solo en el entorno del servidor; nunca en Git ni en la interfaz |
| `AI_STUDIO_EXPORT_PREFIX` | Carpeta dentro del destino (defecto `ai-studio`) |

Azure Blob (opcional): crea el contenedor, genera un SAS con permisos **Create + Write** (sin leer ni borrar) y fecha de caducidad, y pégalo en el entorno. Si el SAS vence, el envío falla con un mensaje claro (403) y se reintenta tras renovarlo.
