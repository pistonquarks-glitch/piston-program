# Repositorio doctor de Piston Bot

Este repositorio reúne el contexto mínimo para entender, operar y actualizar
Piston Bot (el asistente de WhatsApp con IA de Piston Quarks).

## Página pública

- Landing: <https://pistonquarks.store/piston-bot>
- Simulador (prueba sin registro): <https://pistonquarks.store/piston-bot-simulator>
- Panel local: <https://pistonquarks.store/mi-panel>

## Elementos clave del repositorio

- `mobile/www/piston-bot.html` — landing de la página pública.
- `mobile/www/piston-bot-simulator.html` — simulador de prueba (registro, entrenamiento, reglas).
- `tools/update-piston-bot.ps1` — script de actualización automática del instalador.
- `tools/ActualizarYArrancar-PistonBot.bat` — arranca tras comprobar la actualización.
- `mobile/www/piston-bot-version.json` — manifiesto de versión (versión, URL del EXE, URL del entrenamiento JSON, URL del zip conversacional).
- `tools/install-piston-bot.ps1` — instalador sellado: pide correo y número de WhatsApp, genera la huella de PC, guarda la activación y se registra en `POST /api/motor/register`; incluye serial de la instalación. El EXE sellado no puede copiarse; es un instalador para el equipo donde se registra.

## Qué falta / enlaces de contexto

- El manifiesto `piston-bot-version.json` debe publicarse en el servidor
  (`https://pistonquarks.store/piston-bot-version.json`) con la versión y las URLs
  de los artefactos nuevos.
- El instalador Inno Setup (`dist/PistonBot-Instalador.iss`) debe incluir
  `version.txt`, `PistonBot.exe` y el JSON de entrenamiento en la carpeta de
  instalación para que el script de actualización los reemplace.
- Para controlar planes y conteos por usuario, usar el worker
  (`workers/piston-bot-proxy/worker.js`) y el panel (`mi-panel`).
- Para el runbook completo de reparación, ver `docs/REPARACION_PISTONBOT.md`.
