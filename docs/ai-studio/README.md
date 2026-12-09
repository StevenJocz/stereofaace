# StereoFace AI Studio

Estudio **privado** de producción de audio con IA, integrado en el panel de administración de StereoFace. Solo lo usan administradores (`admin` y `superadmin`). No es un servicio público ni comercial: sin suscripciones, créditos, facturación, registro externo, marketplace ni API pública.

Los modelos se ejecutan en el **PC con GPU** (Ryzen 7 8700F · RTX 5060 Ti 8 GB · 16 GB RAM). El servidor de StereoFace solo guarda la cola, el historial y los audios; el PC se conecta *hacia* el servidor, así que no hay que exponerlo a Internet.

| Documento | Contenido |
|---|---|
| [**continuar-en-mi-pc.md**](continuar-en-mi-pc.md) | **Empieza aquí.** Pasos exactos y el texto para pedirle a la sesión de tu PC que continúe. |
| [estado.md](estado.md) | Qué está hecho, qué se verificó y qué NO, limitaciones conocidas. |
| [arquitectura.md](arquitectura.md) | Diseño, flujo de un trabajo, decisiones y por qué. |
| [plan.md](plan.md) | Fases 1–7, alcance y criterios de aceptación. |
| [modelos.md](modelos.md) | Modelos evaluados, licencias, hardware y fuentes. |
| [instalacion-nodo.md](instalacion-nodo.md) | CUDA, PyTorch para Blackwell, FFmpeg, espeak-ng, instalación y configuración del nodo. |
| [despliegue.md](despliegue.md) | Variables, volumen, Nginx, activar/desactivar el módulo en el servidor. |
| [seguridad.md](seguridad.md) | Modelo de amenazas y controles. |
| [api.md](api.md) | Rutas del administrador y protocolo del nodo. |
| [pruebas.md](pruebas.md) | Cómo ejecutar las pruebas y la prueba de aceptación; plantilla de resultados. |

## Resumen en una línea

`Navegador (admin) → Next.js (cola en PostgreSQL) ← el nodo consulta cada pocos segundos → genera en GPU → sube WAV/MP3 → el admin escucha, descarga y aprueba.`

El módulo está **apagado por defecto** (`AI_STUDIO_ENABLED=1` lo enciende). Apagado, StereoFace funciona exactamente igual que antes.
