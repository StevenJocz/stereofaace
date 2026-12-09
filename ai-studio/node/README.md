# stereoface-node

Nodo de IA de StereoFace AI Studio: se ejecuta en el PC con GPU, consulta la cola del servidor por HTTPS saliente, genera audio y lo devuelve. Documentación completa: [`docs/ai-studio/`](../../docs/ai-studio/README.md) (empieza por `continuar-en-mi-pc.md` e `instalacion-nodo.md`).

```powershell
.\scripts\install-windows.ps1 -WithChatterbox     # venv + PyTorch cu128 + modelos + verificación sm_120
copy .env.example .env                            # STEREOFACE_URL y STEREOFACE_NODE_TOKEN
.\.venv\Scripts\python -m stereoface_node check   # GPU, FFmpeg, proveedores
.\.venv\Scripts\python -m stereoface_node serve   # conectar y procesar trabajos
.\.venv\Scripts\python -m pytest                  # pruebas (no necesitan GPU)
```

Añadir un modelo: clase nueva en `stereoface_node/providers/` (contrato `TTSProvider`), entrada en `providers/__init__.py` y en `src/modules/aistudio/providers.ts`.
