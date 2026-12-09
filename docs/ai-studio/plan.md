# Plan de implementación

Alcance: herramienta interna de administradores. **Eliminado del plan original:** suscripciones, créditos, facturación, usuarios externos, marketplace, API pública y comercialización.

| Fase | Entrega | Estado |
|---|---|---|
| 1 | Fundamentos + **Voice Studio**: servicio Python, detección de GPU, cola, TTS Kokoro/Chatterbox, UI, historial, WAV/MP3, biblioteca de voces con consentimiento | **Código completo; falta validar con GPU real en tu PC** |
| 2 | **Jingle Studio**: plantillas, biblioteca de efectos, mezcla multipista, ducking, procesado vocal, masterización con Pedalboard, exportación | **Parcial, hecho sin modelos:** Jingle Studio en el navegador (locución + tu música, ducking, fundidos, LUFS, guardar/aprobar). Falta: plantillas, biblioteca de efectos, procesado vocal, **masterización** (compresión/brillo/reverb con Pedalboard en el nodo), proyecto multipista |
| 3 | Clonación autorizada completa (grabar desde micrófono, limpieza con DeepFilterNet, análisis de calidad) y **Brand Studio** | Parcial: la voz desde muestra con consentimiento ya existe (Fase 1) y **Brand Studio básico hecho** (perfiles de voz/ritmo/nivel aplicables en Voice Studio). Falta micrófono, DeepFilterNet y análisis de calidad |
| 4 | **Audio Editor** multipista no destructivo (WaveSurfer.js + Web Audio) | **Parcial:** editor sencillo hecho (recorte, fundidos, ganancia, LUFS). Falta multipista, deshacer y edición sobre la onda |
| 5 | **Music Studio** (ACE-Step), **Sound Effects** (Stable Audio Open), **Stem Splitter** (Demucs) | Pendiente |
| 6 | **AI Producer** (planificador con LLM local vía Ollama → plan JSON validado → orquestación) | Pendiente |
| 7 | Integración con la radio: **envío de aprobados a la biblioteca de AzuraCast hecho** (Fase 1); falta importarlos al Cart Wall/listas desde la interfaz, limpieza de disco y monitoreo | Parcial |

## Criterios de aceptación de la Fase 1

1. Generar «Siente la frecuencia. Vive la música. ¡Esto es StereoFace Radio!» con voz masculina, grave, cálida, natural (idealmente acento colombiano) → **evaluación auditiva tuya**, no solo métricas.
2. Registrar en `pruebas.md`: tiempo de generación, RTF, VRAM pico, RAM, formato del audio.
3. Nodo desconectado → trabajos pendientes + aviso visible; al conectarse se procesan solos.
4. Cancelar a mitad, reintentar tras apagar el nodo, y OOM recuperable.

## Siguiente: Fase 2 (Jingle Studio) — diseño previsto

- Nuevo `kind: "jingle"` en `JOB_KINDS`; el nodo mezcla: pista de voz (de Voice Studio, reutilizable por id) + cama musical + efectos, **cada una como stem** y un proyecto JSON (pistas, clips, ganancias, automatización) que luego abre el editor (Fase 4).
- Sincronía: detectar fin de frase (silencios del TTS) para alinear golpes/transiciones al beat; ducking por envolvente de la voz; masterización Pedalboard (EQ, compresor, limitador) + LUFS por preset (radio −16/−14, streaming −14, podcast −16).
- La música inicial viene de plantillas procedurales y de la biblioteca de efectos con licencia verificada; ACE-Step entra en la Fase 5.
