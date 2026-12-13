# Mensajes fijos por sala

- Cada sala tiene su propia lista (`conversations.pinned`, migración `0030_mensajes_fijos`, solo agrega una columna).
- Se editan en Administración → Salas → «Editar datos»: uno por línea, máximo 5, 200 letras cada uno.
- Aparecen en la cinta superior de esa sala, junto a sus reglas y anuncios.
- Enlaces: una dirección `http(s)://…` suelta, o `[texto](destino)` con `http(s)://` o una ruta del sitio (`/pagina/privacidad`). Abren en otra pestaña. No se aceptan otros esquemas.
