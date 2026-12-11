# StereoFace, etapa 2: salas de chat

Fecha: 2026-12-11. Rama: `feat/chat-comunidad`. Maquetas aprobadas: `docs/community/maquetas/index.html`.

## Para qué

Pasar de un chat flotante ligado a la radio a un lugar propio, `/salas`, donde la gente elige en qué sala hablar y cada sala tiene su propio equipo. Se da por terminada cuando un administrador crea una sala sin tocar código, le pone jefe, el jefe nombra a su equipo y la gente entra desde el móvil.

## Decisiones aprobadas

- No hay «comunidades»: hay **salas de chat**.
- Las salas las crean solo los administradores y les asignan jefe, moderadores y altavoces.
- Cada sala puede tener hasta **3 jefes** (super moderadores), que nombran a sus propios moderadores y altavoces.
- Se abren General (88.1), Electrónica (94.5) e Indie (101.3).
- Los visitantes sin cuenta pueden leer; es una opción por sala.
- La radio sigue sonando al moverse por las salas.

## Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Sala = conversación `room`; equipo en una tabla `room_members`** (elegido) | Reutiliza el modelo de la etapa 1; permisos por sala en un solo sitio. | Cambia las funciones de moderación ya hechas. |
| B. Mantener los roles globales de la etapa 1 y añadir solo el jefe | Menos cambios. | Un moderador mandaría en todas las salas; no cumple lo pedido. |

## Qué incluye

### Salas
- Datos: nombre, dirección (`/salas/<slug>`), frecuencia, descripción, reglas, visible sin cuenta, solo altavoces, orden, archivada.
- Panel `/admin/salas`: crear, editar, ordenar, archivar, recuperar y asignar el equipo. No hay borrado definitivo.
- General no se puede archivar: la usan el panel flotante, el estudio y los pedidos de canciones.

### Equipo de cada sala

| Rol | Quién lo asigna | Puede |
|---|---|---|
| Administrador del sitio | El sitio | Todo en todas las salas; nombra jefes; expulsa de todas. |
| Jefe | Solo administradores | En su sala: nombrar y quitar moderadores y altavoces, borrar, silenciar, expulsar, readmitir, «solo altavoces», anuncios. |
| Moderador | Administrador o jefe | En su sala: borrar, silenciar, expulsar, readmitir, «solo altavoces». |
| Altavoz | Administrador o jefe | En su sala: anuncios y escribir en «solo altavoces». |

- Cada rango tiene color propio en el avatar, el nombre y la etiqueta, en la lista de conectados, los mensajes y la ficha, y también en el panel flotante: administrador verde ácido, jefe ámbar, moderador violeta, altavoz cian; el resto sin color.
- El color nunca va solo: la etiqueta con el nombre del rango se mantiene. Los tonos se ajustan en el tema claro para que se lean.
- El rango que se ve es el de la sala actual.
- Hasta 3 jefes por sala. Un cuarto se rechaza: primero hay que quitar a uno. Solo un administrador quita o sanciona a un jefe; un jefe no puede con otro jefe.
- Un moderador no sanciona a un jefe ni a otro moderador. Nadie sanciona a un administrador ni a sí mismo.
- Silencios y expulsiones valen solo en esa sala.
- Los roles no dan nada en otras salas. Una persona puede tener roles en varias.
- El equipo se nombra desde el mensaje de la persona o escribiendo su @usuario.
- El personal del estudio conserva su moderación solo en General, la sala de la radio.
- Los moderadores y altavoces actuales pasan a General. Los silencios y expulsiones actuales siguen valiendo en todas.

### Acceso
- Una sola función del servidor decide si alguien puede leer o escribir una sala. Toda ruta pasa por ella.
- Archivada, inexistente o de otro tipo: responde «no existe».
- No visible sin cuenta: exige sesión para leer.
- El interruptor general del chat (estudio) apaga todas las comunidades.

### Lobby
- Qué suena (dato real de la radio; se oculta si no hay).
- Salas con cuántas personas hay conectadas ahora. Sin cifras inventadas: con cero no se muestra número.
- Personas que sigues y están conectadas.

### Presencia
- Conectado significa tener abierta una sala. Vive en memoria del proceso, no se guarda historial.
- Cada persona puede ocultarse (`showOnline`, en la privacidad de su Space). Oculta, no aparece en listas; sí cuenta en el total anónimo.
- **Propuesta a confirmar:** visible por defecto.

### Perfiles
- Tocar un nombre abre una ficha: nombre, avatar, verificado, géneros, seguir y enlace a su Space.
- Solo Spaces publicados muestran ficha completa. Si no, solo el nombre.
- El navegador nunca recibe identificadores de cuenta: la ficha se pide por mensaje o por nombre de usuario.

### Bloquear
- Deja de verse lo que escribe la persona bloqueada, filtrado en el servidor, y se rompe el seguimiento en ambos sentidos. No puede volver a seguirte.
- No se le avisa. Los anuncios se ven aunque su autor esté bloqueado.
- Se desbloquea desde la lista «Bloqueados» de las salas.

### Reportar
- Cualquier persona con cuenta reporta un mensaje con un motivo. Un reporte por persona y mensaje.
- El jefe y los moderadores ven y cierran los reportes de su sala; los administradores, todos, también en `/admin/salas`.

### Historias de la sala
- Pedido del 2026-12-11. Como los estados de WhatsApp, pero de la sala: una fila de círculos arriba de la conversación.
- Las sube quien tiene rango en esa sala (administrador, jefe, moderador, altavoz). El color del círculo es el del rango.
- Contenido: imagen o GIF (hasta 1,8 MB, por el límite actual de Nginx) o solo texto; pie de hasta 200 letras, sin enlaces. Sin video.
- Duran 24 horas. Máximo 5 activas por persona y sala.
- Las ve quien puede leer la sala; las de alguien bloqueado se ocultan.
- Borran: su autor, y jefes, moderadores y administradores de la sala. Un moderador no borra las de un jefe o un administrador.
- No se muestra quién las vio. El navegador recuerda cuáles viste.
- Borrar o vencer elimina también el archivo.

### Diseño e interfaz
- Rutas propias con hoja de estilos propia, sin tocar el diseño del resto del sitio.
- Escritorio: riel, lista de salas, conversación, ficha de la sala. Móvil: una columna con navegación inferior.
- Enlace «Salas» en la cabecera. El panel flotante de la radio sigue siendo General.
- «Privados» y «Grupos» **no aparecen** hasta que existan. Las maquetas los mostraban apagados.

## Fuera de esta etapa

Mensajes privados, grupos, adjuntos, notificaciones, salas creadas por usuarios, imágenes de sala, eventos, reacciones y respuestas. Los pedidos de canciones siguen solo en General.

## Datos

Migración `0021`, solo aditiva:

- `conversations`: `frequency`, `description`, `rules`, `public_read` (sí por defecto), `position`, `archived_at`.
- Dos salas nuevas con identificador fijo: Electrónica e Indie. General recibe la frecuencia 88.1.
- `room_members` (sala, persona, rol, silenciado hasta, expulsado).
- `user_blocks` (bloqueador, bloqueado).
- `message_reports` (mensaje, quien reporta, motivo, detalle, estado).
- Migración `0022`: `room_stories` (sala, autor, rango, imagen, texto, creada, vence).

## Antes de desplegar (personas, no código)

- Decidir la edad mínima para registrarse. Sigue pendiente.
- Publicar en la política de privacidad el chat, la presencia, los bloqueos y los reportes.
- Copia de la base antes de migrar.
- Tener quién modere: tres salas abiertas necesitan personas.

## Límites conocidos

Presencia y tiempo real viven en memoria: sirven con un solo contenedor `web`.
