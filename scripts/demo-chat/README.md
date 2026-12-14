# Conversaciones de muestra en las salas

`conversaciones.json` trae la charla de las tres salas (10 invitados por sala). `sembrar.mjs` la publica con las
cuentas registradas como jefe, moderadores y altavoces. Los visitantes las ven como reales: quítalas con `borrar`
cuando termine la demostración.

## En el servidor

Desde la carpeta del proyecto. No se ha probado todavía dentro del contenedor.

1. Copiar los archivos: `docker compose cp scripts/demo-chat/. web:/app/demo-chat`
2. Generar el JSON de cuentas y rangos: `docker compose exec -u root -w /app/demo-chat web node sembrar.mjs equipo`
3. Revisarlo (todas las cuentas deben ser de prueba; las que se llaman «prueba», «test» o «demo» reciben un
   nombre común, que se puede cambiar en el archivo): `docker compose exec -w /app/demo-chat web cat equipo.json`
4. Ensayo, no guarda nada: `docker compose exec -w /app/demo-chat web node sembrar.mjs aplicar`
5. Publicar: `docker compose exec -w /app/demo-chat web node sembrar.mjs aplicar --confirmar`

## Para que aparezca de a un mensaje (recomendado)

En lugar de los pasos 4 y 5: `docker compose exec -w /app/demo-chat web node sembrar.mjs repetir --confirmar`

Cada visitante ve la charla desde el principio, con una respuesta cada 20 segundos más o menos, durante unos 40 minutos con la sala a la vista
(`--minutos N` para estirarla o acortarla); su navegador recuerda por dónde iba. Los participantes salen en la lista
de la sala. No crea mensajes en la base ni cambia cuentas ni rangos reales. Necesita la web desplegada con esta función.

Para quitarlo todo: `docker compose exec -w /app/demo-chat web node sembrar.mjs borrar --confirmar`.

Copia `equipo.json` fuera del contenedor si quieres conservarlo: se pierde al volver a desplegar.
El registro de lo publicado queda en la base de datos, así que `borrar` sigue funcionando después de un despliegue
(basta con repetir el paso 1).
