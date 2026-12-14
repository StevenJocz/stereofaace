# Envío de música de artistas emergentes — diseño

Fecha: 2026-12-14. Estado: aprobado e implementado.

## Para qué

Un artista o banda emergente envía una canción y sus datos sin crear cuenta. El administrador o un
locutor la escucha y la acepta o la rechaza. Si la acepta, la canción suena en la radio y el artista
queda publicado en `/artistas`.

## Enfoques

Dónde suena una canción aceptada:

1. Solo en la lista «Emergentes», en rotación todo el día. Simple, sin elegir programa.
2. Solo en la lista de un programa elegido por quien aprueba. Suena únicamente en su horario.
3. **Ambas (elegida):** entra en «Emergentes» y, si se quiere, también en la lista de un programa.

## Formulario público: `/enviar-musica`

| Campo | Obligatorio | Límite |
|---|---|---|
| Correo de contacto (nunca se publica) | sí | 200 |
| Nombre de la banda o artista | sí | 120 |
| Integrantes o nombre del artista | no | 200 |
| Título de la canción | sí | 120 |
| Descripción corta de la canción | sí | 300 |
| Biografía de la banda o artista | sí | 4000 |
| Redes y enlaces (los mismos de la ficha de artista, solo `https`) | no | — |
| Foto de la banda o artista (JPG, PNG, WebP o AVIF) | sí | 5 MB |
| Canción en MP3 | sí | 20 MB |
| «Tengo los derechos y autorizo a StereoFace a emitirla y a publicar la foto y los datos» | sí | — |

Una canción por envío. Enlaces al formulario desde `/artistas`, `/radio` y el pie de página.
El formulario explica qué se publica, qué no, y enlaza la política de privacidad.

Aspecto de cartel, no de trámite: titular grande, cinta de géneros, cuatro bloques numerados, zonas para
soltar archivos con vista previa y un vinilo con la foto que se va armando. Al enviar, una pantalla de
celebración con los pasos que siguen. Las animaciones se apagan con «reducir movimiento».

Solo los envíos guardados cuentan para el límite de 3 por hora (los intentos, hasta 15).

Protección sin cuentas ni servicios nuevos: límite por IP (3 envíos por hora), campo trampa contra
robots, comprobación de origen, tamaño declarado antes de leer el cuerpo, formato verificado por el
contenido del archivo y un tope de 100 envíos pendientes.

No se envía correo al recibir el formulario: permitiría usar la web para mandar correo a terceros.

## Almacenamiento

- Tabla nueva `music_submissions` (migración aditiva `0031`).
- MP3 y foto en `MEDIA_ROOT/submissions/`, con nombres `uuid`. La ruta pública `/media` no los sirve.
  Solo se escuchan o ven desde el panel, con sesión y permiso.

## Revisión: `/admin/envios`

Permisos nuevos `submission:read` y `submission:review`: superadministrador, administrador y locutor.
Se comprueban en el servidor.

La lista muestra pendientes, aceptados y rechazados. El detalle permite escuchar la canción, ver la
foto, los textos, los enlaces y el correo.

### Aceptar

Quien revisa elige:

- artista: crear la ficha o usar una ya existente con ese nombre (la ficha existente no se modifica);
- programa (opcional): solo programas que ya tienen lista de música. Un locutor ve solo los suyos;
- géneros (opcional).

El servidor entonces, en este orden:

1. Reserva el envío (`pending` → `processing`), para que dos personas no lo acepten a la vez.
2. Sube el MP3 a AzuraCast, carpeta `Emergentes/`, con el título y artista enviados.
3. Crea la lista «Emergentes» si no existe y asigna la canción a ella y, si se eligió, a la del programa.
4. Copia la foto a medios (crédito: el artista; licencia: autorización del envío y su fecha) y crea la ficha.
5. Marca el envío como aceptado, lo registra en auditoría y avisa al artista por correo.

Si falla AzuraCast, el envío vuelve a `pending`, no se publica nada y se muestra el motivo.

La lista «Emergentes» se crea con rotación general y peso bajo. Su frecuencia y horario se ajustan
después en la Biblioteca.

### Rechazar

Motivo opcional. Se borran el MP3 y la foto; queda el registro. Se avisa por correo.

### Correo

Usa Resend, ya integrado. Si no está configurado, la decisión se guarda igual y el panel muestra el
correo del artista para escribirle a mano, sin fingir que se envió.

## Qué no incluye

- Discos o álbumes completos.
- Cuentas de artista, edición del envío o consulta de su estado.
- Reproductor de la canción en la ficha pública del artista.
- Quitar de la radio una canción aceptada: se hace desde la Biblioteca.

## Antes de desplegar (no lo hace el código)

- El proxy del servidor debe admitir cuerpos de 26 MB en la ruta del envío. La plantilla de Nginx del
  repositorio limita a `2m`, y el despliegue no sincroniza `infra/`. Hay que comprobarlo en el servidor.
- Actualizar la Política de privacidad (se edita en el panel).
- Confirmar `RESEND_API_KEY` y `EMAIL_FROM` si se quieren los avisos por correo.

## Pruebas

Validación de cada campo y archivo; límites y campo trampa; permisos por rol; aceptar con AzuraCast
simulado en la prueba (orden de llamadas y vuelta a `pending` si falla); doble aceptación; rechazo
borra los archivos; los archivos pendientes no son accesibles sin sesión.
