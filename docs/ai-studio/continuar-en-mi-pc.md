# Continuar en tu PC (guía para ti y para la sesión de Claude)

## Cómo llevar el código a tu PC

La rama `feature/ai-studio` está en la carpeta `D:stereostereofaace` de la máquina de desarrollo. Para tenerla en tu PC con GPU: (a) súbela a GitHub (`git push -u origin feature/ai-studio`) y clónala/`git fetch` allí, o (b) copia la carpeta completa (sin `node_modules`). Si no está subida, el `git checkout feature/ai-studio` de abajo fallará.

## Qué decirle a la sesión de tu PC

Abre Claude Code en la carpeta del repo clonado (`git clone https://github.com/StevenJocz/stereofaace.git`, `git checkout feature/ai-studio`) y pega:

> Lee `docs/ai-studio/continuar-en-mi-pc.md` y `docs/ai-studio/estado.md` y continúa StereoFace AI Studio: instala el nodo en este PC (RTX 5060 Ti), ejecuta las pruebas Python, corrige lo que falle, haz la prueba de aceptación de voz y registra los resultados. Después sigue con la Fase 2 (Jingle Studio). No publiques ni despliegues nada sin pedírmelo.

## Hecho en la sesión anterior

Fase 1 completa en código (ver `estado.md`). Las pruebas TypeScript pasan; **el nodo Python nunca se ejecutó** (la máquina de desarrollo no tenía Python ni GPU). Es lo primero que hay que validar.

## Lista de tareas, en orden

1. **Clonar y preparar la web local**
   ```powershell
   git clone https://github.com/StevenJocz/stereofaace.git; cd stereofaace; git checkout feature/ai-studio
   npm ci
   npm test -- tests/aistudio.test.ts        # debe dar 38 en verde
   ```
   Node ≥ 22.22 recomendado (el repo lo pide; en la máquina anterior había 22.17 y funcionó con avisos).
2. **Instalar el nodo** siguiendo `instalacion-nodo.md` (Python 3.12, driver ≥ 570, espeak-ng, FFmpeg, `install-windows.ps1 -WithChatterbox`). Verifica `python scripts/check_gpu.py` → `sm_120` y cálculo en GPU OK.
3. **Pruebas Python:** `cd ai-studio\node; .\.venv\Scripts\python -m pytest -x`. Arregla fallos (probables: detalles de `imageio-ffmpeg`, `pydantic-settings` con `_env_file=None`, firma de `Settings(...)`, normalización con material sintético). Si cambias un contrato, cambia también `contracts.ts` y `ai-studio/contract/claimed-job.json`.
4. **Integración extremo a extremo con `mock`** (ver `pruebas.md`): web en `npm run dev` con `AI_STUDIO_ENABLED=1`, admin creado, token, nodo con `ENABLE_MOCK=1`. Comprobar: conexión, generación, cancelar, apagar el nodo a mitad (reaparece en cola), subida de archivos. Abrir la UI en el navegador y revisar diseño, responsive (375 px) y teclado/lector.
5. **Kokoro real:** `python -m stereoface_node check`, luego `synth --provider kokoro --voice em_alex` y `em_santa`. Si la API de `kokoro` cambió, ajusta `providers/kokoro.py`.
6. **Chatterbox real:** igual con `--provider chatterbox`; si la API cambió, ajusta `providers/chatterbox.py`. Prueba con y sin muestra. **Para la voz de StereoFace Radio** (masculina, grave, cálida, colombiana) necesitas una muestra limpia de 6–30 s de un locutor que autorice su uso; regístrala en Voces con su consentimiento.
7. **Aceptación** (texto de la locución del brief): 3 versiones por modelo, escuchar, rellenar la tabla de `pruebas.md` (tiempos, RTF, VRAM pico, RAM, LUFS) y anotar si la voz es válida o qué ajustar (expresividad, `cfg_weight`, otra muestra, otro modelo). La decisión final de calidad es tuya.
8. Ejecutar la suite completa (`npm test`, typecheck, eslint, build), actualizar `estado.md` y `PROGRESS.md`, hacer commit en `feature/ai-studio`.
9. **Fase 2 — Jingle Studio** (diseño en `plan.md`): empieza por el mezclador en el nodo (voz + cama + efectos en stems, ducking, masterización Pedalboard) y la biblioteca de efectos con licencias verificadas; luego el identificador de ~8 s de la prueba de aceptación.

## Probar Voicebox como motor (ya hay proveedor escrito)

El proveedor `voicebox` está implementado y probado solo contra un servidor simulado. En el PC: instalar Voicebox (MSI), abrirlo, añadir `voicebox` a `ENABLED_PROVIDERS`, revisar `GET http://127.0.0.1:17493/v1/audio/voices` y fijar `VOICEBOX_VOICE` / `VOICEBOX_MODEL`. Probar la frase de aceptación en español con un motor que lo soporte (Qwen3-TTS, Kokoro), medir VRAM/tiempos y comprobar que el prompt llega como `instructions`. Corregir el proveedor con lo que devuelva la API real. Ver «Voicebox» en `modelos.md`.

## Reglas del proyecto que no hay que romper

- Solo administradores; todo permiso validado en el servidor.
- Sin APIs de pago obligatorias; proveedores externos, si llegan, opcionales y apagados.
- Ningún modelo, peso, audio ni secreto en Git. No desplegar ni fusionar a `main` sin autorización.
- Nunca publicar audio generado a la radio automáticamente.
- Antes de usar un modelo nuevo: licencia de código **y** pesos, uso comercial, compatibilidad Blackwell, VRAM real medida.
- AGENTS.md pide leer `node_modules/next/dist/docs/` antes de escribir código Next.js (esta versión tiene cambios de API); lo ya escrito siguió el patrón de las rutas existentes (`await connection()`, `params` como Promise).
