# Informe de verificación · Piston Bot

Fecha: 2026-12-22
Alcance: EXE instalador, motor/panel, worker del sitio, landing y documentación de instalación.
Método: comprobación automática de sintaxis, integridad de artefactos, pruebas en vivo y revisión cruzada con los errores corregidos.

## 1. Herramientas usadas y resultado

| Herramienta | Uso | Resultado |
|---|---|---|
| `node --check` | Sintaxis del worker y del puente | OK en `workers/piston-bot-proxy/worker.js` y en `src/services/bridgeTest.js` (repo y motor empaquetado) |
| Validador HTML/JS propio | Landing y registro | OK: `piston-bot.html` y `piston-bot-simulator.html` (HTML válido y JavaScript inline válido) |
| Parser de PowerShell | Instalador y diagnóstico | OK: `install-piston-bot.ps1` y `diagnostico-pistonbot.ps1` |
| `csc` (.NET Framework) | EXE instalador | Compila sin errores; EXE 1.9.2 con el instalador y el motor incrustados |
| Integridad ZIP | Motor empaquetado | OK, 24 archivos, sin corrupción |
| Hash SHA256 | EXE publicado vs local | Coinciden; el sitio sirve exactamente el EXE verificado |
| Manifiesto | Versión publicada | `https://pistonquarks.store/piston-bot-version.json` = 1.9.2 |

### Analizador formal TLA-ts

- Repo clonado completo en `C:\Users\USER\Desktop\HERRAMIENTAS DE IA\Proyectos\skill y repos\analizador de codigo` (unos 382 MB, dentro del límite de 1 GB).
- CLI `tla` v0.0.24 probado con su propio ejemplo del README (`counter.ts`).
- Resultado: falla con `TlaStackLimitError: tla-ts can't check this program within the stack: its check overflowed its 8 MB stack` en Node 24.11.1 y en Node 26.15.1, con `--stack-size=8000` y con `--stack-size=65500`.
- Conclusión: el analizador no es usable en este Windows por ahora (es una herramienta de verificación formal para modelos pequeños de TypeScript, no un auditor de todo un código JS/HTML). No bloquea a Piston Bot; queda el repo y el intento documentado para retomarlo.

## 2. Qué líneas están bien

No se encontraron errores de sintaxis en los archivos comprobados:

- `workers/piston-bot-proxy/worker.js` — OK.
- `src/services/bridgeTest.js` (motor) — OK.
- `src/panel.html` y el panel del motor (JavaScript inline) — OK.
- `mobile/www/piston-bot.html` y `mobile/www/piston-bot-simulator.html` — OK.
- `mobile/www/downloads/install-piston-bot.ps1` y `diagnostico-pistonbot.ps1` — OK.
- `installer-src/PistonBotLauncher.cs` — compila sin errores.

## 3. Qué estaba mal y ya se corrigió

| Problema | Dónde estaba | Estado |
|---|---|---|
| Dos líneas `PORT` en `.env` (2013 y 2016) | Instalador PS1 | Corregido: reemplaza todas las líneas `PORT=` |
| Dos instalaciones compartían carpeta, puerto y serial | Instalador PS1 | Corregido: carpeta por instancia, puerto reservado y serial oficial |
| Serial asignado por PC y no por instalación | Worker `/api/motor/register` | Corregido: serial oficial incremental por instancia, estable al reinstalar |
| Se abría el panel anterior tras instalar | Operación / accesos | Corregido: puerto por instancia, `last-instance.json` y diagnóstico de puerto |
| «Abrir mi QR» llevaba al dashboard | `src/panel.html` (`installQr`) | Corregido: navega a Cuenta y genera el QR; pide número si falta |
| Mensajes parpadeando | Panel (`renderMessages`, `renderChatList`, temporizadores) | Corregido: no redibuja si no cambió, un solo temporizador |
| Exportación de contactos podía incluir jid/ID/sesión | Panel + worker | Corregido: solo nombre o teléfono y mensajes |
| No había buscador ni chat a números nuevos | Panel | Corregido: buscador y composer que crea el chat al enviar |
| Varios botones Actualizar | Panel | Corregido: uno solo en la barra del chat |
| El JSON del Diario AHORA mencionaba a Rony | `empresa-diario-ahora.json` | Corregido; respaldo `.bak` |
| Se juzgaba el EXE por textos del panel | Proceso de diagnóstico | Documentado: comparar hash/versión, no strings del panel |
| «Importar empresa» duplica en vez de actualizar | Operación del panel | Documentado: editar `data/entrena/<slug>` o importar y verificar antes de borrar |

## 4. Qué sigue pendiente o depende del entorno

1. Retirar la instalación vieja en cada PC (detener su proceso, respaldar licencia, renombrar `PistonBot\app` y `config`, borrar accesos e instaladores antiguos). El instalador no borra nada por sí solo.
2. OpenWA/Docker debe estar corriendo en la PC de destino para el QR de WhatsApp; el panel es local y solo responde mientras su servidor está encendido.
3. La clave del proveedor de IA se configura en el panel de cada PC (el `.env` inicial queda sin clave).
4. Faltan los datos del diagnóstico de la PC donde falló la instalación del Diario AHORA; sin ese informe los errores de esa máquina no se pueden confirmar.
5. La memoria del chat en el sitio es por palabras clave en KV; falta memoria vectorial real.
6. La PWA se instala desde el navegador; el manifiesto ya viaja dentro del motor.

## 5. Checklist «apto para otra PC»

- [x] EXE publicado coincide con el compilado y verificado.
- [x] Instalador con ventana de datos, serie, QR y actualizaciones.
- [x] Motor incluido dentro del EXE como respaldo.
- [x] Registro, serial y descargas en línea sin depender de una PC.
- [x] Multi-instancia sin choque de carpeta, puerto ni serial.
- [x] Panel con QR correcto, sin parpadeo, buscador y chat nuevo.
- [ ] Limpieza de la instalación vieja en cada PC (manual, una vez).
- [ ] Clave de IA y OpenWA configurados en la PC de destino.
- [ ] Informe del diagnóstico de la PC del Diario AHORA revisado.

## 6. Cómo reproducir la verificación

```powershell
node --check workers\piston-bot-proxy\worker.js
node --check src\services\bridgeTest.js
iwr https://pistonquarks.store/downloads/diagnostico-pistonbot.ps1 -OutFile "$env:TEMP\diag.ps1" -UseBasicParsing; & "$env:TEMP\diag.ps1"
```

En otra PC: descargar `https://pistonquarks.store/downloads/PistonBot.exe` y ejecutar el diagnóstico antes y después de instalar.
