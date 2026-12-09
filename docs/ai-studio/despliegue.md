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
