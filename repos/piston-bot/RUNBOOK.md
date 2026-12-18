# Runbook de Piston Bot

## Actualización automática del instalador

1. El instalador (Inno Setup) deja en la carpeta de instalación:
   - `PistonBot.exe` (la aplicación).
   - `version.txt` con la versión local (ej. `1.9.0`).
   - `piston-empresa.json` (entrenamiento activo, si existe).
2. Al iniciar, el script `tools/ActualizarYArrancar-PistonBot.bat` llama a
   `tools/update-piston-bot.ps1` con `-InstallDir` apuntando a la carpeta de instalación.
3. El script lee el manifiesto `https://pistonquarks.store/piston-bot-version.json`.
4. Si el manifiesto tiene una versión mayor que `version.txt`, descarga:
   - el EXE nuevo (`url` del manifiesto),
   - el entrenamiento (`training` del manifiesto) a `piston-empresa.json`.
   - el zip conversacional (`conversacional` del manifiesto) a `motor-conversacional.zip`.
5. Reemplaza `PistonBot.exe` y escribe la nueva versión en `version.txt`.
6. Arranca la aplicación.

## Control de planes y conteos

- Los planes y sus límites se gestionan en el worker
  (`workers/piston-bot-proxy/worker.js`) y en el panel
  (`https://pistonquarks.store/mi-panel`).
- Cada usuario/identidad tiene su propio contador; los conteos nunca incluyen
  contenido de mensajes (solo metadatos).

## Enlaces

- Landing: <https://pistonquarks.store/piston-bot>
- Simulador: <https://pistonquarks.store/piston-bot-simulator>
- Panel: <https://pistonquarks.store/mi-panel>
- Runbook de reparación: `docs/REPARACION_PISTONBOT.md` (en el repo principal)
