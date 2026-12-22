# Registro de errores y reglas de Piston Bot

Cada vez que algo falle, se anota aquí: qué se vio, por qué pasó, cómo se arregló y la regla para no repetirlo.
Antes de diagnosticar algo parecido, revisa este archivo primero.

## 2026-12-20 · Se concluyó que el EXE era viejo por búsqueda de strings
- Síntoma: el EXE de 40 KB no contenía "Desconectar y desvincular", "Descargar registro", "chat_archive" ni el nombre del modelo.
- Causa: esas cadenas viven en el panel y el motor, no en el instalador; la prueba no medía la versión del EXE.
- Solución: verificar por hash del EXE publicado o por frases propias del instalador ("Abrir panel y escanear QR").
- Regla: no juzgar el instalador por strings del panel; comparar hash/versión.

## 2026-12-20 · El panel mostraba la versión anterior después de instalar
- Síntoma: se abría el panel viejo aunque hubiera una instalación nueva.
- Causa: un proceso node viejo seguía ocupando el puerto (por ejemplo desde `%LOCALAPPDATA%\PistonBot\app`) y accesos directos viejos apuntaban a instaladores anteriores.
- Solución: puerto por instancia, carpeta por instancia y verificar puerto → PID → ruta antes de abrir.
- Regla: antes de abrir un panel, confirmar qué proceso escucha ese puerto y desde qué carpeta corre.

## 2026-12-20 · El puerto aparece pero no conecta
- Síntoma: el navegador muestra la URL/puerto, pero no responde.
- Causa: el servidor local no está corriendo (el panel es local; solo responde mientras el proceso de esa instancia está encendido).
- Solución: ejecutar el `INICIAR_PISTONBOT.cmd` de la instancia; el puerto correcto está en `last-instance.json`.
- Regla: "puerto en escucha" no significa "en línea"; el panel vive en la PC.

## 2026-12-20 · Dos instalaciones chocaban entre sí
- Síntoma: el segundo instalador sobrescribía archivos y el registro/serial del primero.
- Causa: misma carpeta, mismo puerto 2016 y misma huella de PC.
- Solución: instancia propia con ID único, huella = PC + ID, puerto reservado por instancia y serial oficial incremental del servidor.
- Regla: cada instalación debe tener carpeta, puerto y serial propios.

## 2026-12-20 · `.env` con dos líneas `PORT`
- Síntoma: el motor arrancaba en un puerto distinto al esperado (2013 y 2016 a la vez).
- Causa: el instalador reemplazaba solo la primera línea `PORT=`.
- Solución: reemplazar todas las coincidencias de `PORT=` en el `.env`.
- Regla: nunca asumir una sola ocurrencia al editar claves de configuración.

## 2026-12-20 · El botón "Abrir mi QR" llevaba al dashboard
- Síntoma: en vez de generar el QR, abría una página informativa del panel.
- Causa: el botón apuntaba a `d.links.setup`.
- Solución: `openMyQr()` navega a Cuenta y ejecuta `accWaStart('qr')`; si falta el número, lo pide antes.
- Regla: todo botón que diga QR debe generar el QR, no abrir una explicación.

## 2026-12-20 · La exportación de contactos podía incluir IDs y sesión
- Síntoma: se quería copiar la conversación de los primeros 20 contactos sin exponer datos internos.
- Riesgo: jid, id de mensaje, número de sesión y similares.
- Solución: `/admin/api/contacts/export20` arma solo `{nombre, telefono, mensajes:[{de, texto, fecha}]}` y el panel lo vuelve a limpiar antes de descargar.
- Regla: al compartir conversaciones, solo nombre guardado o teléfono; nunca jid, id ni sesión.

## 2026-12-20 · El JSON del Diario AHORA mencionaba a Rony
- Síntoma: una conversación simulada decía "¿Desea que Rony le contacte?".
- Solución: se reemplazó por "un asesor del diario" y se guardó el original como `.bak`.
- Regla: el dueño solo aparece si una regla explícita lo indica (responsable o investigación de nuevas tecnologías).

## 2026-12-20 · Instaladores viejos en `%LOCALAPPDATA%\Programs` seguían abriendo el panel anterior
- Síntoma: dos accesos "Instalador" abrían versiones antiguas.
- Solución: desinstalarlos y usar el EXE publicado en `pistonquarks.store/downloads/PistonBot.exe`.
- Regla: una sola fuente de instalación: el EXE publicado.

## 2026-12-22 · La instalación vieja no se retiraba antes de actualizar
- Síntoma: al reinstalar se mezclaban el motor y los puertos con la instalación anterior.
- Solución: el instalador ahora detecta la instalación legada, detiene solo su servidor, respalda licencia, entrenamiento y conversaciones, renombra `app`/`config` y retira accesos viejos antes de instalar; con `-NoCleanup` se puede omitir.
- Regla: primero limpiar (de forma reversible), después instalar.

## 2026-12-20 · Los mensajes del chat parpadeaban
- Síntoma: el historial de la conversación se redibujaba cada pocos segundos.
- Causa: doble temporizador de refresco y `innerHTML` reescrito aunque el contenido no cambiara; además el título volvía a "Cargando..." en cada refresco silencioso.
- Solución: se compara el HTML antes de tocar el DOM (mensajes y lista de chats), un solo temporizador y el título solo cambia al abrir un chat.
- Regla: en refrescos automáticos, actualizar solo si el contenido cambió y nunca reiniciar el scroll.

## 2026-12-20 · El buscador y el chat nuevo a un número no existían
- Síntoma: no se podía filtrar conversaciones ni iniciar un chat a un número desconocido desde el panel.
- Solución: buscador por chat, contacto o número; composer de nuevo chat que crea la fila al enviar el mensaje; confirmación solo la primera vez por número; la exportación y el envío guardan solo el teléfono.
- Regla: en el buscador no inventar contactos; un chat nuevo existe recién cuando el mensaje se envía.

## 2026-12-20 · "Importar empresa" duplica en vez de actualizar
- Síntoma: al importar un JSON corregido aparecía una empresa nueva.
- Causa: el importador siempre crea una empresa.
- Solución: para corregir, editar los archivos de `data\entrena\<slug>\` con el servidor detenido; si se importa, verificar y luego borrar la vieja.
- Regla: nunca borrar la empresa vieja antes de comprobar la nueva.
