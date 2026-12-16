# Piston Bot — Manual de instalación, apertura y reparación (para otra PC / otra IA)

> Documento de transferencia operativa. Si estás leyendo esto en una PC nueva y Piston Bot no abre, no descarga o WhatsApp no conecta, sigue el orden de este manual tal cual. No contiene secretos: todos los valores sensibles van por variables de entorno o archivos locales que nunca se suben al repo.

## 0. Resumen en 60 segundos

- **Producto:** Piston Bot, automatización de WhatsApp con IA para negocios (planes S/ 300, S/ 700 y S/ 1,300 mensuales; permanentes S/ 4,000, S/ 12,000 y S/ 15,000; prueba gratis de 7 días con registro por correo y número).
- **Piezas:** (1) landing y panel público en Cloudflare, (2) worker `piston-bot-proxy` con el registro de motores en KV, (3) EXE instalador por plan en la PC del cliente, (4) motor conversacional en esa PC (puente Node en el puerto **2016**), (5) OpenWA en Docker (puerto **2785**) que sostiene la sesión de WhatsApp.
- **Origen único de la verdad:** el motor corre en la PC del cliente. El EXE y la PWA son dos ventanas al mismo panel local (`http://127.0.0.1:2016/mi-panel`): el EXE es el instalador/lanzador de escritorio y la PWA es la misma página instalada desde Chrome/Edge. Por eso ambos ven exactamente lo mismo.
- **Regla del cerebro:** el programa nunca se corta por falta de pago. Solo se suspende la IA (respuestas automáticas y asistente). El panel, la recepción y los envíos manuales siguen. Al vencer o suspender, el panel muestra una ventanita: «Activa tu plan» con los tres planes y un botón para enviar la captura del pago al WhatsApp de Piston Quarks (+51 930 640 071).

## 1. Mapa del sistema

### Repositorios GitHub

| Repo | Qué contiene | Rama |
|---|---|---|
| `pistonquarks-glitch/piston-program` | Worker público, landing `/piston-bot`, puente original (2013), este manual | `master` |
| `pistonquarks-glitch/piston-store` | Sitio público (home, `/servicios-programacion/`), carpeta `publish/` que se despliega a Cloudflare Pages | `feature/fase-0.7-scheduler` (los pushes de producción salen de `publish/`) |

### Rutas locales de referencia (PC de Rony; en otra PC cambian solo la carpeta raíz)

- Conversacional (el motor que va en el EXE): `piston bot\intefaz conversacional\` — puente `src\services\bridgeTest.js`, panel `src\panel.html`.
- Instalador Electron: `piston bot\intefaz conversacional\instalador\src\` — `main.js` (ventana), `install.ps1` (instalación real), `motor-conversacional.zip` (motor incluido), `plan-config.json`.
- EXE compilados: `piston bot\instaladores por plan\plan{1,2,3}\{suscricion mesual,permanente}\PistonBot-Plan{N}-Setup.exe` y copia servida `piston bot\INSTALADOR-LIMPIO\release-final\`.
- Puente original (2013): `piston program\src\services\bridgeTest.js` — sirve los paneles por plan públicos y las descargas `/descargas/*.exe`.
- Worker: `piston program\workers\piston-bot-proxy\worker.js` (proyecto Cloudflare `piston-bot-proxy`, entorno `production`).
- Datos OpenWA: `%USERPROFILE%\openwa-data\` (montado en el contenedor como `/app/data`; ahí vive `.api-key`, que el puente lee automáticamente).
- Instalación en la PC del cliente: `%LOCALAPPDATA%\PistonBot\app\` (motor), `%LOCALAPPDATA%\PistonBot\config\activation.json`.

### URLs públicas

| Ruta | Sirve |
|---|---|
| `https://pistonquarks.store/piston-bot` | Landing con planes, demo y descargas |
| `https://pistonquarks.store/piston-bot-simulator` | Simulador público |
| `https://pistonquarks.store/descargar-plan1` (2, 3) | EXE de cada plan, servido por el puente vía túnel |
| `https://pistonquarks.store/mi-panel?email=...&code=...` | Panel del cliente según su plan (requiere correo + código de acceso) |
| `https://pistonquarks.store/servicios-programacion/` | Servicios: presencia web (landing/web) y apps (panel/POS/Bot/Drive) |
| `https://pistonquarks.store/api/motor/*` | Registro, uso, estado, comandos y sobres sellados de motores |

### Puertos locales

| Puerto | Proceso | Nota |
|---|---|---|
| 2016 | Puente conversacional (el del EXE) | `PORT=2016 node src\services\bridgeTest.js` |
| 2013 | Puente original de Rony | No debe pelear la misma sesión de WhatsApp que el 2016 |
| 2785 | OpenWA (Docker, solo 127.0.0.1) | Sesiones de WhatsApp; nunca exponer directo a internet |
| 11434 | Ollama (opcional, solo si el proveedor es local) | El EXE usa OpenRouter por defecto en el motor actual |

## 2. Flujo correcto en una PC limpia (así debe quedar)

1. El cliente entra a `/piston-bot`, se registra en la demo con **correo y número** (queda guardado en el panel por correo/número, no solo por equipo).
2. Descarga su EXE desde `/descargar-plan{N}`. El archivo debe pesar ~76,8 MB y abrir la ventana del instalador «PistonBot Plan N».
3. En el instalador escribe correo, número y clave PB1 si la tiene; sin clave entra en **prueba gratis de 7 días**.
4. `install.ps1` corre en orden visible por el log de la ventana: detecta o instala Node.js LTS → Git → Docker Desktop → genera la huella del equipo (SHA-256 de UUID/BIOS/disco) → verifica la clave si vino → **extrae el motor incluido en el EXE** (`motor-conversacional.zip`, preferido) o lo clona de GitHub como respaldo → `npm install` → crea `.env` → crea la licencia local (trial 7 días o por clave) → guarda la activación → se registra en `POST /api/motor/register` → deja el acceso directo «PistonBot Plan N» en el escritorio.
5. **Al terminar, el panel debe abrirse solo, al frente**, en `http://127.0.0.1:2016/mi-panel` (ventana del EXE o navegador, da igual: es el mismo origen). En Cuenta → «WhatsApp vinculado» aparece el número y el botón **Reescanear QR**.
6. El cliente escanea el QR con el WhatsApp del número registrado (Ajustes → Dispositivos vinculados). El panel pasa a **CONECTADO** solo (sin tocar nada más) y la pestaña Conversaciones carga su lista real.
7. El cerebro ya responde. El motor se registra en el panel del dueño cada 15 min, reporta uso cada 5 min si cambió y consulta órdenes cada 1 min. El dueño lo ve en el panel por correo/número con tokens, mensajes y último visto.

### Brechas conocidas entre el flujo ideal y el instalador actual (reparar en ese orden)

- `install.ps1` termina sin auto-abrir el panel y el acceso directo creado ejecuta `node src\services\bridgeTest.js` **sin fijar el puerto**: el puente por defecto escucha en 2013, no en 2016. Corrección mínima: en el `.cmd` generado anteponer `set PORT=2016&&`, y al final de `install.ps1` abrir `Start-Process "http://127.0.0.1:2016/mi-panel#panel-cuenta"`. **Hecho en 1.3.4:** el `.cmd` fija `PORT=2016`, el instalador siempre deja `PORT=2016` en el `.env`, levanta el motor oculto y abre el panel; si el panel no responde, la ventana del EXE muestra el aviso con los tres chequeos.
- El `.env` base que genera el instalador no trae `PORT=2016` ni claves de proveedor: agregar `PORT=2016` y dejar `OPENROUTER_API_KEY=` lista para que el cliente la complete en el panel (Configuración), nunca impresa en logs.
- El instalador no aprovisiona OpenWA todavía (solo instala Docker). Ver §4 para crear el contenedor correcto.
- El EXE no es una app Electron permanente: es instalador. La ventana diaria es el panel abierto en navegador/PWA, o el acceso directo que levanta el puente. Si se quiere ventana propia, el paso siguiente es que el acceso directo lance el puente y abra la misma URL en una ventana tipo app (PWA instalada o un lanzador mínimo), sin duplicar código: un solo origen, dos ventanas.

## 3. Si la descarga no abre (árbol de diagnóstico)

1. **¿El archivo descargó completo?** Debe pesar ~76,8 MB. Si pesa menos, fue descarga cortada: borrar y descargar otra vez desde `/descargar-plan{N}` (el servidor manda `Content-Disposition: attachment` y responde rangos 206; navegadores viejos pueden cortarla).
2. **¿Windows SmartScreen lo bloquea?** El EXE no está firmado digitalmente: «Más información → Ejecutar de todas formas». Es esperado en instaladores internos sin certificado; no es virus, pero la única prueba válida es el hash SHA-256 de la tabla §8.
3. **¿No pasa nada al hacer doble clic?** Revisar antivirus (Electron a veces queda en cuarentena), ejecutar como administrador una vez, y confirmar que el archivo no quedó en una carpeta sin permisos. El log útil es la ventana del instalador: si ni la ventana abre, el problema es el binario/Windows, no el motor.
4. **¿La ventana abre pero la instalación se detiene?** Leer el log línea por línea (cada etapa imprime `[HH:MM:SS][ok|warn|error]`):
   - Node/Git/Docker: el instalador los baja si faltan (Node v20.18.0 MSI, Git 2.47.0, Docker Desktop). Sin internet o con disco lleno se detiene ahí: instalarlos a mano y reintentar. Docker recién instalado puede pedir reinicio de Windows.
   - Motor: el camino bueno es `Motor conversacional instalado desde el EXE (sin descargar de GitHub)`. Si ves el clonado desde GitHub, el zip incluido no se encontró: verificar que el EXE sea la versión 1.3.1 (§8) y que `motor-conversacional.zip` esté dentro de `resources` del instalador.
   - Dependencias: `npm install` debe terminar en «Dependencias instaladas». Si falla por red, reintentar con internet estable.
   - Licencia: clave usada en otro equipo devuelve error de clave ya usada; pedir clave nueva al panel del dueño. Sin clave debe decir «Prueba gratis activada por 7 dias».
5. **¿Terminó y no aparece el panel?** Es la brecha conocida (§2): abrir Docker, ejecutar el acceso directo del escritorio con `PORT=2016`, esperar el mensaje «Puente Piston Quarks activo en puerto 2016» y entrar a `http://127.0.0.1:2016/mi-panel`. Si el puerto ocupado es el 2013, hay otro puente corriendo: cerrar el duplicado.

## 4. OpenWA en la PC del cliente (requisito para WhatsApp)

El motor Node **no** habla con WhatsApp directo: habla con OpenWA por HTTP en `http://127.0.0.1:2785`. Sin OpenWA no hay QR ni conversaciones.

Provisión mínima (PowerShell, datos del cliente en su perfil):

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\openwa-data" | Out-Null
docker run -d --name openwa-api --restart unless-stopped -p 127.0.0.1:2785:2785 --mount type=bind,source="$env:USERPROFILE\openwa-data",target=/app/data rmyndharis/openwa:latest
```

- Imagen de referencia: `rmyndharis/openwa:latest`, puerto publicado solo en `127.0.0.1:2785`.
- Al primer arranque OpenWA genera su llave en `openwa-data\.api-key`. El puente la lee sola desde ahí (rutas probadas: `C:\Users\USER\openwa-data\.api-key` y `%USERPROFILE%\openwa-data\.api-key`). Nunca copiar esa llave a GitHub ni a chats.
- Salud: `curl.exe -s http://127.0.0.1:2785/api/health` debe responder `{"status":"ok",...}` (la documentación interactiva vive en `/api/docs` si se habilita Swagger).
- **Un solo WhatsApp por número:** un número solo puede tener UNA sesión viva a la vez. Por eso la identidad de control es **correo + número**: el panel del dueño busca por ambos aunque el equipo cambie. No crear sesiones nuevas por cada prueba del botón QR sin necesidad; el botón crea una sesión limpia a propósito, y el limpiador automático (§6) borra las muertas.

## 5. Vincular WhatsApp y recuperación de sesión (el paso que más se rompe)

Secuencia sana:

1. Panel abierto → **Cuenta** → «WhatsApp vinculado» muestra número, sesión y píldora DESCONECTADO.
2. Escribir el número nuevo con código de país (ej. `51 930640071`) → **Reescanear QR**. El puente crea la sesión en OpenWA, registra su webhook (§6) y devuelve el QR en un contenedor `<img>` data-url.
3. En el celular: WhatsApp → Ajustes → **Dispositivos vinculados → Vincular dispositivo** → escanear. El QR rota cada ~20 s: si el escaneo no entra, volver a generar (el botón crea sesión nueva; es normal).
4. Al vincular, OpenWA pasa a estado `ready`. Ojo histórico: el panel acepta `connected` **o** `ready` como conectado; si ves `ready` en OpenWA y DESCONECTADO en la píldora, falta ese mapeo en tu copia.
5. El sondeo del panel confirma solo la sesión pendiente (promoción a activa en `license.json`: `whatsappSessionId`, `phone`, `previousPhone`) y carga conversaciones. Nada se pierde: directivas, memoria y entrenamiento viven en la carpeta del motor, no en la sesión.

Si la sesión **vuelve a caer** (`qr_ready` = WhatsApp cerró el vínculo y pide QR nuevo; `disconnected` = motor parado):

- No es falla del panel: es el enlace compañero. Se re-vincula una vez con el paso 1–4.
- El vigilante del puente (cada 60 s) detecta el cambio, intenta re-arrancar el motor una vez cada 10 min por si las credenciales seguían válidas, y deja constancia en `src\bot_events.log` (`session_watchdog_status`, `session_watchdog_restart`, `session_event` con motivo/código). Leer ese log antes de adivinar la causa.
- Docker colgado (síntoma: `curl /api/health` no responde y `docker ps` da error 500): `docker desktop restart`, esperar a que `openwa-api` reporte healthy y recién ahí tocar el puente.
- Nunca correr dos puentes (2013 y 2016) peleando la misma sesión: el 2016 es el dueño de WhatsApp en el modelo EXE; el 2013 original solo atiende descargas y paneles públicos por plan.

## 6. Webhook, limpiador automático y copia sellada

- **Webhook obligatorio:** cada sesión útil tiene webhook `http://host.docker.internal:{PORT}/webhook` con eventos `message.received`, `message.sent`, `message.failed`, `session.status`, `session.disconnected`, `session.authenticated`, `session.qr`. El puente lo registra solo al crear la sesión (`ensureSessionWebhook`) y lo repara en cada tick del vigilante si falta. Verificar con `GET /api/sessions/{id}/webhooks` (debe listar ese webhook activo).
- **Limpiador automático:** cada hora el puente borra sesiones `disconnected`/`failed`/`created` y QR viejos de más de 2 h, protegiendo siempre la activa, la pendiente y la última conocida. Log: `session_cleanup_done` con el conteo.
- **Respaldo sellado:** al cargar Conversaciones con datos reales, el puente guarda `whatsapp_chats_snapshot.json` en su carpeta y sube una copia **sellada** al buzón `POST /api/motor/sealed` del worker. El servidor guarda solo cifrado; la llave privada vive únicamente en la PC del cliente (`src\device_keys.json`, jamás subirla). El dueño puede listar metadatos (`/api/motor/sealed/list`, solo con el código) y descargar el sobre para entregarlo al cliente, pero no puede leerlo: lo abre solo la PC del cliente con su llave.
- **Logs sin texto:** `logEvent` reemplaza cualquier campo de texto/mensaje por `{len, hash}` antes de escribir `bot_events.log`. Si encuentras texto de mensajes en un log nuevo, esa copia del código está vieja: actualizar el motor (§9).

## 7. Panel del dueño, registro y suspensión del cerebro

- **Dónde se ve al cliente:** panel del dueño en **Cuenta → Motores registrados** (busca por correo o número; botón «Buscar» usa `GET /api/motor/lookup`). La lista se actualiza sola cada 30 s mientras el panel está al frente. Por motor se ven: correo, número, plan, activo, vencimiento, último visto, tokens, mensajes IA, conversaciones y enviados. **Nunca se ve contenido de mensajes.**
- **Identidad:** el registro llega por `POST /api/motor/register` al terminar la instalación y luego por sondeo del motor (al arrancar a los 5 s, registro cada 15 min, uso cada 5 min solo si cambió, órdenes cada 1 min). La llave de búsqueda es correo + número; la huella del equipo (`deviceHash`) identifica la instalación.
- **Suspender el cerebro, no el programa:** en cada motor hay un desplegable con **Suspender cerebro** (`suspend_brain`), **Reactivar cerebro** (`resume_brain`, también levanta una suspensión total), **Añadir 1 / 3 / 6 meses o 1 año** y **Permanente** (orden `extend_plan` con `months`; el servidor calcula la nueva fecha sumando sobre el vencimiento vigente o guarda 9999-12-31, y el motor la aplica al vencer su sondeo) y **Desactivar programa** (`deactivate`, solo casos graves). El motor aplica la orden en su próximo sondeo (≤1 min).
- **Solo el dueño ve los paneles de control:** la tarjeta «Motores registrados» del panel y la pestaña Mi Panel del EXE nacen ocultas. Solo aparecen con la marca de dueño (`?owner=1` en el panel web, o `PISTON_OWNER=1` / `--owner` al lanzar el EXE). En el EXE y el panel del cliente no existen visualmente; el panel del cliente sí se abre tras instalar (Cuenta, listo para escanear el QR) porque es su propio panel, no el del dueño.
- **Qué pasa suspendido:** `callAI` devuelve vacío sin consultar al proveedor; WhatsApp cae al texto de derivación habitual; el asistente conversacional del panel responde `cerebro_suspendido`; el panel muestra la ventanita de pago. Panel, recepción, envíos manuales y descargas siguen normalmente.
- **Vencimiento:** con licencia local vencida el cerebro también se suspende solo. La ventanita muestra los tres planes y el botón de WhatsApp `+51 930 640 071` para enviar la captura del pago. El dueño verifica el pago a mano y reactiva desde su panel (Reactivar cerebro o una orden de activación con token de licencia); el motor lo aplica en ≤1 min.
- **Pago verificado = orden de activación:** `POST /api/motor/command` con el código del dueño guarda la orden `MOTORCMD:{deviceHash}` en KV; el motor la recoge en `GET /api/motor/status` y la ejecuta (token de licencia, suspender o reactivar). Sin el código correcto, todo devuelve 401: el código por defecto histórico ya no existe (el worker es fail-closed: sin `REGISTRO_CODE` configurado responde 401 siempre).

## 8. EXE publicados (verificar contra estos hashes)

| Plan | Archivo | Tamaño | SHA-256 |
|---|---|---|---|
| 1 | `PistonBot-Plan1-Setup.exe` | 76,8 MB | `f8b842bd46ee3f8e8bd7eabe414bf26eae91360a9c4886bc69f170b739bb6f33` |
| 2 | `PistonBot-Plan2-Setup.exe` | 76,8 MB | `5e9d2d9efd3bf6b5b8076bbfc86b2bb1e59c762cea3736fffe9c2a276694004a` |
| 3 | `PistonBot-Plan3-Setup.exe` | 76,8 MB | `89739ee305fafbe048c6087974a6f58a0ee68b558c42c32384559a2b89cbe38b` |

Están copiados idénticos (mismo hash) en: `instaladores por plan\plan{N}\` (mensual y permanente comparten binario; lo que cambia es la licencia), `intefaz conversacional\instalador\release-final\` e `INSTALADOR-LIMPIO\release-final\` (esta última es la que sirve el puente en `/descargas/`). La URL pública `https://pistonquarks.store/descargar-plan{N}` termina ahí vía worker (versión de caché `?v=190`).

Una sola licencia gratis: la prueba de 7 días se ata a la instalación (huella `deviceHash` + correo/número). Reinstalar en la misma PC continúa la misma ventana; otro equipo necesita su propia activación del panel. Un mismo número de WhatsApp solo puede estar vinculado a **una** sesión viva: si el cliente se muda de PC, vincula el mismo número como dispositivo nuevo y el correo/número lo identifica igual en el panel.

## 9. Cómo actualizar el motor y los EXE (orden seguro)

1. Cambiar el código solo en la copia conversacional (`piston bot\intefaz conversacional\src\...`), nunca a mano en una carpeta instalada del cliente.
2. Reconstruir `motor-conversacional.zip` conservando la estructura del anterior (assets + src + vendor; sin `.env`, sin `license.json`, sin `device_keys.json`, sin logs ni snapshots).
3. Compilar por plan: en `instalador\src`, fijar `plan-config.json` del plan (1: `automatizadas` S/ 300 / S/ 4,000 · 2: `cerebro_sin_ocr` S/ 700 / S/ 12,000 · 3: `cerebro_ocr` S/ 1,300 / S/ 15,000), ajustar `appId`/`productName`/salida en `package.json` (`com.piston.quarks.pistonbot.plan{N}`, `PistonBot Plan {N}`, `release-plan{N}`), subir `version`, correr `npx electron-builder --win --x64`.
4. Copiar el Setup nuevo a las tres rutas del §8, verificar hashes iguales, subir la versión de caché en el worker (`?v=...` en `/descargar-plan{N}`) y desplegar el worker.
5. Desplegar worker: desde `workers\piston-bot-proxy` → `npx wrangler deploy --env production`. **No** desplegar desde la raíz del repo (el detector de workspace lo rechaza) y no olvidar `--env production` (sin eso quedaba en preview y el dominio seguía con la versión vieja).
6. Sitio público: desde `piston-store` → `npx wrangler pages deploy publish --project-name=pistonquarks-store --branch=main --commit-dirty=true` (sin `--branch=main` el dominio custom no se actualiza).
7. Reiniciar el puente local afectado y verificar §10 antes de avisar al cliente.

## 10. Checklist de verificación (pegar salida al diagnosticar)

```powershell
# Salud local
curl.exe -s http://127.0.0.1:2785/api/health
curl.exe -s http://127.0.0.1:2016/admin/account/whatsapp
curl.exe -s http://127.0.0.1:2016/admin/license/status
curl.exe -s "http://127.0.0.1:2016/admin/chats?limit=5"

# Descarga publica (debe dar attachment con el nombre correcto)
curl.exe -s -I https://pistonquarks.store/descargar-plan1

# Logs utiles (sin texto de mensajes por diseño)
Get-Content "$env:LOCALAPPDATA\PistonBot\app\src\bot_events.log" -Tail 30
```

Esperado sano: OpenWA `status ok`; cuenta `connected: true` con `status: ready` o `connected`; licencia `brain.suspended: false`; chats con nombres reales y `lastText` solo en tu PC/panel del cliente, nunca en el panel del dueño.

## 11. Variables de entorno (nombres; valores jamás al repo)

| Variable | Dónde | Para qué |
|---|---|---|
| `PORT` | `.env` del motor | 2016 conversacional (fijarlo explícito siempre) |
| `OPENWA_URL` | `.env` del motor | `http://127.0.0.1:2785` |
| `OPENWA_API_KEY` | entorno o `openwa-data\.api-key` | Llave de OpenWA; el puente la lee del archivo si falta |
| `MOTOR_DEVICE_HASH` | `.env` del motor | Huella del equipo; la genera el instalador |
| `MOTOR_REGISTER_URL` / `MOTOR_STATUS_URL` / `MOTOR_USAGE_URL` | `.env` del motor | Endpoints públicos del worker |
| `OWNER_EMAIL` / `OWNER_PHONE` | `.env` / licencia local | Identidad del cliente para registro y búsqueda |
| `OPENROUTER_API_KEY` | `.env` del motor o panel Configuración | Proveedor IA; error 402 en logs = crédito/llave del proveedor, no es falla del enlace |
| `REGISTRO_CODE` | **Secreto de Cloudflare** del worker (entorno production) + copia solo en la PC del dueño | Único código válido del panel del dueño; sin él el worker responde 401 a todo lo privado |
| `ADMIN_TOKEN` | `.env` del puente | Protege APIs admin locales según despliegue |

## 12. Problemas conocidos y su señal

- **Error 402 del proveedor IA en `bot_events.log`:** crédito o llave inválida en OpenRouter; el bot cae al texto de derivación. No confundir con sesión caída.
- **Docker VMM «cannot use the hypervisor / no hypervisor is available»:** causa típica tras desinstalar Bitdefender (deja `hypervisorlaunchtype` en Off) o con virtualización apagada en BIOS. Secuencia: (1) confirmar VT-x/AMD-V en BIOS/UEFI (`Get-ComputerInfo | select HyperVRequirements*`), (2) en PowerShell de administrador `bcdedit /set hypervisorlaunchtype auto` y reiniciar, (3) si sigue fallando el backend VMM, cambiar Docker Desktop a backend WSL 2. El instalador ya chequea ambos puntos al inicio y avisa en el log antes de descargar nada.
- **Licencia en `SIN_LICENCIA_LOCAL` con `license.json` presente:** el instalador escribía el archivo con BOM UTF-8 (PowerShell 5.1) y el `JSON.parse` del puente fallaba en silencio; el mismo BOM en la primera línea del `.env` hacía perder `PORT=2016`. Corregido en 1.3.5: el puente recorta el BOM al leer JSON y `.env`, y el instalador escribe ambos sin BOM.
- **La ventana de chat no se dejaba recorrer con el mouse:** la caja `.msgs` usaba `justify-content:flex-end`, que recorta el historial por arriba, y el refresco automático de 10 s devolvía el scroll al fondo en cada pasada. Corregido: el primer mensaje absorbe el empuje (`margin-top:auto`), la rueda sobre la caja no encadena a la página (`overscroll-behavior:contain`), y al refrescar se conserva la posición si estabas leyendo arriba (solo baja sola si ya estabas al final). De paso, el texto manual solo se borra cuando el envío sale bien; si falla, queda en la caja para reintentar, y el asistente limpia su entrada al enviar.
- **Probar un EXE nuevo en máquina virtual local (antes de soltarlo):** con Windows 11 Pro y el hipervisor activo, habilitar una sola vez el Sandbox en PowerShell administrador (`Enable-WindowsOptionalFeature -Online -FeatureName Containers-DisposableClientVM -All`) y reiniciar. Preparar una carpeta de prueba con el Setup (ej. `vmtest\PistonBot-Plan2-Setup.exe`) y un `.wsb` mínimo (`<MemoryInMB>3072</MemoryInMB>`, red Default, carpeta mapeada solo lectura en el escritorio del invitado y `<LogonCommand>` lanzando el Setup). Al abrir el `.wsb` se abre la ventana virtual desechable: instalar, verificar que el panel cargue en Cuenta y que la pestaña Mi Panel no salga negra; al cerrarla no queda nada en la PC real. Límites honestos: dentro del Sandbox Docker Desktop puede fallar por virtualización anidada (el instalador lo registra como warn y sigue), así que la prueba valida instalador/motor/panel, no el enlace de WhatsApp completo; ese se prueba en la PC destino con el QR.
- **Micrófono del panel bloqueado por el navegador:** en Edge/Chrome de esa PC, permitir captura de audio para `http://127.0.0.1:2016` (en el candado de la barra de direcciones) y activar el micrófono en Privacidad de Windows. En Edge se puede fijar por política de usuario (`HKCU\Software\Policies\Microsoft\Edge\AudioCaptureAllowed = 1` y `AudioCaptureAllowedUrls` con `http://127.0.0.1:2016`); la política se aplica al reiniciar el navegador. Sin permiso, el dictado no arranca aunque la IA esté perfecta.
- **IA muda por clave ausente o vencida:** el panel ahora muestra el estado de la clave en Configuración (`/admin/state` devuelve `aiKeySet` + últimas 4, nunca la clave), permite guardarla con **Guardar API key** (`POST /admin/ai/key`, valida formato `sk-or-v1-...`, escribe el `.env` sin BOM y sin imprimirla) y probarla con **Probar IA** (`POST /admin/ai/test` devuelve estado/modelo/muestra). Sin clave, el asistente responde `sin_api_key` en vez de quedarse mudo.
- **Panel en negro con `mi-panel?mode=cliente (failed/canceled) 0 B` en la otra PC:** el motor no está escuchando en 2016 (arranque automático falló o el antivirus puso en cuarentena node/el EXE). No es el panel: primero excluir la carpeta `%LOCALAPPDATA%\PistonBot` del antivirus (no desactivarlo entero), verificar con `curl.exe -s http://127.0.0.1:2016/mi-panel` que responde 200, y si no, ejecutar el acceso directo «PistonBot Plan N» del escritorio. Causa raíz corregida en 1.3.4: `Start-Process -Environment` no existe en Windows PowerShell 5.1 y el auto-arranque moría en silencio; ahora se fija `$env:PORT='2016'` y el `.env` siempre lleva `PORT=2016`.
- **Sesión en `qr_ready` repetido:** WhatsApp cerró el vínculo compañero; re-vincular una vez (§5) y revisar `session_event` para ver el motivo nuevo (con el código actual el motivo queda registrado).
- **Panel abre pero lista vacía:** casi siempre sesión no `ready` (sin datos que fusionar) o el navegador quedó con caché vieja: recargar forzado y confirmar la píldora CONECTADO en Cuenta.
- **Descarga abre pero no instala el motor del EXE:** revisar que el log diga «Motor conversacional instalado desde el EXE»; si clonó de GitHub, el zip no viajó dentro del instalador (build roto).
- **Emulador Android offline:** reiniciar el servidor ADB (`adb kill-server`/`start-server`); si persiste, apagar el emulador y arrancar en frío con `-no-snapshot-load`; como último recurso `-wipe-data` (borra los datos del emulador, no toca la PC).
- **Google no muestra primero `/piston-bot`:** la landing ya tiene título exacto, canónica, sitemap, JSON-LD de SoftwareApplication/WebSite y enlaces desde la home, pero Google tarda en ordenar marcas nuevas y un repo ajeno con el mismo nombre (`engineer-man/piston-bot`) compite por la frase exacta. El empujón restante es humano: pedir indexación de la URL en Google Search Console y mantener enlaces internos/externos con el texto «Piston Bot». Bing ya la muestra primera.

## 13. Canal de mantenimiento remoto (sin puertos abiertos)

Para que una IA en otra PC (o el dueño en la suya) pueda escanear, diagnosticar, corregir e instalar actualizaciones sin abrir puertos entrantes, la PC del cliente corre `tools/maint-agent.js` (Node, sin dependencias). El agente **llama hacia afuera** cada 20 s a `https://pistonquarks.store/api/maint/poll`; ningún puerto queda abierto a internet.

### Puesta en marcha en la otra PC (una sola vez)

```powershell
# 1) Copiar tools\maint-agent.js a una carpeta fija (ej. Documentos\PistonBot-maint)
# 2) Dejarlo corriendo (visible o con Start-Process oculto):
node maint-agent.js
```

La primera vez genera `maint-token.txt` junto al script, se registra solo (`POST /api/maint/register`) y aparece en la lista del dueño con su `deviceId` (por defecto `pc-<nombre-del-equipo>`; se puede fijar con `MAINT_DEVICE_ID`). Desde la PC del dueño se encolan órdenes con el código de registro (mismo secreto del worker):

**Activación paso a paso (PC nueva):** 1) copiar `tools/maint-agent.js` del repo a una carpeta fija de esa PC, 2) correr `node maint-agent.js` y dejarlo abierto (si se cierra, el canal muere hasta volver a correrlo), 3) en la PC del dueño abrir el panel con `?owner=1`, sección Cuenta → «Mantenimiento remoto (otras PCs)» → Actualizar: debe aparecer el equipo con su último contacto, 4) probar con el botón **Diagnóstico** (responde en ≤20 s; el resultado se pinta en la misma tarjeta), 5) para actualizar el motor usar **Actualizar motor** pegando el SHA-256 vigente del zip (el agente aborta si no coincide). El panel del cliente no muestra esta sección nunca: solo aparece con la marca de dueño o con el código ya guardado en ese navegador.

```powershell
# Ver agentes conectados
curl.exe -s "https://pistonquarks.store/api/maint/list?code=<REGISTRO_CODE>"
# Encolar un diagnóstico
curl.exe -s -X POST https://pistonquarks.store/api/maint/command -H "Content-Type: application/json" -d "{\"code\":\"<REGISTRO_CODE>\",\"deviceId\":\"pc-...\",\"action\":\"diag\"}"
# Leer el último resultado
curl.exe -s "https://pistonquarks.store/api/maint/results?code=<REGISTRO_CODE>&deviceId=pc-..."
```

### Acciones permitidas (lista cerrada en el agente)

| Acción | Qué hace | Devuelve |
|---|---|---|
| `status` | Puertos 2013/2016/2785/11434, versión de Node, hash corto del puente, vencimiento de licencia, `docker ps`, salud de OpenWA | Todo eso, sin textos |
| `logs` | Últimos eventos de `bot_events.log` reducidos a ts/nivel/msg/estado/error corto | Sin contenido de mensajes (el log del puente ya viene redactado) |
| `diag` | `status` + HTTP del panel 2016 + estado de licencia/cerebro + estado WhatsApp | Diagnóstico completo en una llamada |
| `scan_status` | Solo el estado de vinculación (connected/status/pending/phone/engineLoaded) | Resumen para vigilar la sesión |
| `restart_motor` | Mata el proceso que escucha en 2016 y levanta el puente instalado con `PORT=2016`, luego comprueba el panel | PIDs y HTTP del panel |
| `update_motor` | Descarga `descargas/motor-conversacional.zip` desde el dominio público, exige que el SHA-256 coincida con el enviado en la orden, respalda licencia/.env/llave, expande sobre la instalación y reinicia el motor | Hash verificado y HTTP del panel tras reiniciar |

### Límites honestos

- El canal **no** abre puertos ni acepta comandos arbitrarios de shell: solo la lista cerrada de arriba. Para ejecutar algo fuera de esa lista hace falta una sesión interactiva (OpenCode en la propia PC, escritorio remoto o similar) con una persona presente.
- Los resultados viajan por HTTPS y las rutas de lectura exigen el código del dueño o el token del dispositivo; aun así, los logs se devuelven reducidos a metadatos, nunca con el texto de los mensajes.
- El SHA-256 vigente del zip del motor se calcula con `Get-FileHash` sobre `motor-conversacional.zip` en la PC del dueño y se pega en la orden `update_motor`; si no coincide, el agente aborta sin tocar la instalación.
- El escaneo del QR sigue siendo físico (celular del número + panel abierto); el canal solo confirma el estado y avisa cuando la sesión cae, no puede escanear por el usuario.

## 14. Difusión a grupos con IA, IA automática por saldo, y checklist final para la otra IA

### 14.1 Cómo funciona compartir un mensaje en varios grupos (desde 1.3.8)

1. En el panel del cliente (Conversaciones, tarjeta «Difusión a grupos con IA») se pulsa **Cargar grupos**: el puente pide la lista real de grupos de la sesión vinculada (`GET /admin/groups` vía OpenWA).
2. Se marcan los grupos destino y se escribe solo el **tema** (ej.: «sábado 20 % en menú criollo»).
3. **Redactar borradores con IA** genera un texto breve por grupo (`POST /admin/campaign/preview`, una sola llamada a la IA). Cada borrador es editable en pantalla; nada se envía todavía.
4. **Enviar difusión confirmada** pone los textos en una cola lenta (`POST /admin/campaign/send`): un grupo cada 8–15 s aleatorios, máximo 30 por difusión, con botón **Detener** y registro `campaign_sent` (solo JID + largo/hash del texto, nunca el contenido en logs del servidor).
5. Las respuestas automáticas dentro de grupos siguen gobernadas por la compuerta de conversación de siempre (en grupos el bot no interrumpe de oficio); la difusión es envío del negocio, no respuestas automáticas.

**Usos legítimos:** anuncios del propio negocio a comunidades donde ya es miembro y hay permiso (promos del fin de semana, cambios de horario, cierres por feriado, novedades de stock para grupos de clientes/comerciantes que pidieron avisos).

**Limitaciones y reglas duras:**

- Solo grupos donde el negocio **ya pertenece** y tiene permiso; nunca grupos ajenos ni listas compradas/extraídas. WhatsApp/Meta prohíbe el spam y la mensajería masiva no solicitada: envíos repetidos o masivos pueden limitar o suspender el número, y ninguna configuración nuestra lo evita.
- La IA solo redacta: sin cerebro activo (plan suspendido/vencido) no hay borradores automáticos, aunque sí se puede enviar un texto escrito a mano (el programa no se corta, solo la IA).
- Ritmo forzado por el puente: 8–15 s entre grupos y tope de 30; no existe modo ráfaga y no agregarlo sin cambiar esta sección: la velocidad es justamente lo que dispara los bloqueos.
- Cada texto necesita la confirmación humana en pantalla (el endpoint exige `confirmed: true` por ítem). Ante un «ya no quiero avisos» en un grupo, esa persona/grupo sale de futuras difusiones: el envío es del negocio, no un bypass de su consentimiento.
- Fuera de la ventana de conversación en WhatsApp Business (24 h) rigen las plantillas aprobadas de Meta para mensajes iniciados por la empresa a clientes individuales; en grupos propios con permiso el envío lo revisa siempre un humano antes de salir.

### 14.2 IA que no se cae por saldo: cadena automática de modelos

El puente ya no depende de un solo modelo. En `bot_state.json` vive la cadena ordenada (`models`), hoy: `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` → `particle-ai/particle-1` (de pago) → `google/gemma-4-31b-it:free` → `meta/muse-ember-1.1:free`. Cada llamada prueba en ese orden: si el modelo devuelve error de saldo (402), no existe (404), está ocupado (429) o responde vacío, pasa al siguiente; el primero que contesta queda fijo (pegajoso) para las siguientes llamadas y se guarda en `bot_state.json` con log `ai_model_fallback`. Así, cuando un gratis se cae o el de pago se queda sin saldo, el bot sigue respondiendo con el siguiente sin que nadie toque configuración.

Notas de operación: los modelos `:free` de OpenRouter aparecen y desaparecen (tests reales: 404 en varios clásicos y 429 intermitentes en Gemma), por eso la cadena lleva cuatro opciones y reintenta una vez ante 429/5xx. Para cambiar el orden se edita `models` en `bot_state.json` o el campo Modelo en Configuración del panel (ese guardado conserva la cadena). Verificar con una llamada a `/admin/jarvis/input` o mirando `ai_model_fallback`/`ai_api_error` en `bot_events.log`.

### 14.3 Checklist final para la IA de la otra PC (orden exacto)

1. Windows con virtualización en BIOS activa; `bcdedit /set hypervisorlaunchtype auto` en PowerShell administrador + reinicio si estaba en Off.
2. Antivirus: excluir solo `%LOCALAPPDATA%\PistonBot` (y la carpeta del instalador en Archivos de programa); no apagar el antivirus entero. Si algo cayó en cuarentena, restaurarlo desde ahí.
3. Instalar el EXE 1.3.8 de su plan desde `https://pistonquarks.store/descargar-plan{N}` verificando el SHA-256 de §8; aceptar SmartScreen («Más información → Ejecutar de todas formas», el instalador no lleva firma comercial).
4. Abrir Docker Desktop y esperar a `openwa-api` healthy; si OpenWA no existe en esa PC, crearlo según §4.
5. Al terminar la instalación el panel debe abrirse solo en Cuenta: si no, ejecutar el acceso directo del escritorio (ya fija `PORT=2016`) y entrar a `http://127.0.0.1:2016/mi-panel`.
6. En Cuenta → Reescanear QR con el número del cliente (con código de país) y escanear desde WhatsApp → Dispositivos vinculados. Confirmar píldora CONECTADO y lista de Conversaciones cargada.
7. Copiar `tools/maint-agent.js` del repo a una carpeta fija, correr `node maint-agent.js` y dejarlo abierto; su `deviceId` debe aparecer en el panel del dueño (Cuenta → Mantenimiento remoto). Probar el botón Diagnóstico desde la PC del dueño.
8. Probar la IA con un mensaje al asistente del panel; si no responde, revisar `ai_model_fallback` y la cadena de `bot_state.json` (§14.2) antes de culpar al enlace.
9. Recién entonces probar la difusión a UN grupo propio con el flujo de §14.1, revisando el borrador antes de enviar.

## 15. Entrada web conversacional: app embebida, PWA solo-app y canal seguro

Orden de la página `/piston-bot` desde 1.4.2: menú → **contenedor de la app** → hero y resto de explicaciones intactas debajo. El contenedor es un iframe del mismo origen (`/piston-bot-simulator`), así que no se sale de la página y comparte sesión local con la landing.

Flujo dentro del contenedor (primera pantalla):

1. Si el visitante ya tiene cuenta guardada en ese navegador (`cfg.email/cfg.code` locales), el chat de bienvenida lo saluda por su nombre, carga su negocio y su entrenamiento desde el backend (`GET /api/demo/training`) y deja el formulario listo con sus datos.
2. Si es nuevo, la IA lo registra conversando (negocio → rubro → nombre → correo → celular → catálogo), rellenando el mismo formulario del paso 1 a medida que responde. Al completar correo y celular llama `POST /api/demo/register`: el backend busca/crea la cuenta por correo y número y devuelve el código de acceso; si la cuenta ya existía, trae su entrenamiento guardado. Con la cuenta creada o cargada, la misma conversación pasa al entrenamiento (reglas) sin cambiar de página.
3. El botón «Prefiero el formulario» baja al registro clásico, que sigue existiendo como respaldo.
4. El botón oprimible **«Mostrar voz y avatar»** despliega el módulo de voz dentro del mismo contenedor (avatar que gesticula al hablar/esuchar, dictado por micrófono que responde el cuestionario sin teclear, y lectura en voz alta de lo que dice la IA si la casilla está marcada); el mismo botón lo oculta. En la web el módulo **nace abierto por defecto** (botón «Ocultar voz y avatar») y la voz hablada busca la voz española más natural disponible en el equipo con un punto más aguda (pitch 1.12, ritmo 0.98) para no sonar como las voces robóticas genéricas. Sin permiso de micrófono el dictado no arranca y el chat de texto sigue funcionando igual.
5. En el panel de la PC, el modo **Avatar** muestra el avatar entero de Jarvis (robot completo Piston por defecto, con boca animada al hablar; Live2D Mao cuando el equipo lo soporta) y el modo **Orbe de voz** muestra el orbe WebGL sobre fondo negro para que sus colores no se pierdan; el orbe reacciona al nivel del micrófono y a la energía de la voz pregrabada. En la web, el módulo de voz del simulador muestra el avatar entero junto al orbe (el avatar gesticula al hablar igual que el orbe).
6. **Recorrido guiado de la landing:** en la primera visita se abre solo una tarjeta con 5 pasos cortos que resaltan el contenedor, el registro conversado, el botón de voz, el botón de instalar la app y la descarga del EXE. Tiene **Cancelar recorrido** visible en todo momento (queda guardado como visto), botones Atrás/Siguiente, y el botón «▶ Recorrido guiado» del contenedor lo vuelve a abrir cuando se quiera. El resto de la landing (hero, planes, diagramas) continúa intacto debajo del contenedor.

**PWA solo-app:** el botón grande «Instalar app Piston Bot» instala únicamente la aplicación (manifiesto propio `/piston-bot.webmanifest`, `start_url: /piston-bot-simulator`, iconos en la raíz): en el celular abre directo el chat de registro; la página web sigue publicada en Google y no se descarga con la app. El botón usa el prompt nativo de instalación cuando el navegador lo ofrece y, si no, muestra la ruta manual por navegador (iOS: Compartir → Agregar a pantalla de inicio; Android: ⋮ → Instalar aplicación). Si ya está instalada en modo standalone, el botón se oculta.

**Canal seguro con la PC del dueño (resumen):** todo el tráfico público va por HTTPS del worker; las descargas del EXE se verifican por SHA-256 (§8); el motor sube solo contadores y sobres sellados que solo la PC del cliente puede abrir (§6); el mantenimiento remoto usa sondeo saliente del cliente con token propio (§13), sin puertos entrantes. Nada de esto expone el panel local (2016) ni OpenWA (2785) a internet: los túneles públicos terminan en el worker y en el puente original, que exigen código/sesión también del lado del servidor.

## 16. Entrena y prueba (1.5.0): entrenamiento versionado, skills locales y simulador ficticio

Pestaña **«Entrena y prueba»** del panel (visible para el cliente, no es admin-only), en tres pasos que corren 100% contra el motor local (2016); nada sale a un WhatsApp real:

1. **Instrucciones:** un casillero «Pega tu documento completo» + **Repartir con IA** (`POST /admin/training/organize`, reparte sin guardar) llena cinco campos editables: el encargo (prompt del sistema), reglas y prohibiciones, catálogo/datos verificados, textos que se dicen tal cual y ejemplo ideal, más palabras gatillo. **Guardar** (`POST /admin/training/save`) aplica el entrenamiento sobre los mecanismos que ya existían: prompt → `bot_state.json` vía `saveBotState`, y reglas/catálogo/literales/ejemplo → directivas con `from:'entrena'` en `bot_directives.json` (se inyectan al prompt en `callAI`, igual que siempre). Cada guardado crea una **versión** en `data\training_versions.json` (máx. 20) restaurable con `POST /admin/training/restore` (restaurar guarda una versión nueva).
2. **Skills locales:** viven en la PC del cliente, en `<app>\data\skills\<slug>\SKILL.md` (formato con frontmatter `name`/`description`; solo texto, **nunca se ejecuta código**). La activación y el campo «cuándo debe usarla el bot y para qué» viven en `data\skills_config.json`. Endpoints: `GET /admin/skills` (escanea la carpeta en cada llamada), `POST /admin/skills/install` (pegar texto o leer un `.md`), `POST /admin/skills/config` (activar/hint), `POST /admin/skills/delete`, `POST /admin/skills/openfolder` (abre el Explorador en la PC). La IA corre en la nube, pero la skill **no se sube como archivo**: el motor lee el texto de las skills activadas y lo suma al prompt (`getSkillsPromptText()`, tope 24.000 caracteres) solo cuando están activadas; desactivar = deja de viajar y de consumir tokens. El instalador siembra `data\skills\ejemplo-atencion` (apagada por defecto) y preserva `data\skills`, `skills_config.json`, `training_versions.json` y `sim_conversations.json` en reinstalaciones y en el `update_motor` remoto (lista PRESERVE del agente, junto a licencia/.env/device_keys/bot_state/bot_directives/companyFacts). **Ver prompt final** (`GET /admin/training/prompt-preview`) muestra exactamente el texto que recibirá el modelo.
3. **Simulador ficticio:** conversaciones de práctica guardadas en `data\sim_conversations.json` (local, nunca selladas ni subidas, números ficticios no marcables). `POST /admin/sim/new` crea una con nombre/estilo/escenario; perfiles rápidos: vecino que denuncia, persona alterada, ofrece dinero, consulta comercial, fuera de horario y bandera roja. «Enviar como ciudadano» (`POST /admin/sim/message`) corre el **mismo cerebro real** (`callAI` con clave `sim:<id>`: mismo prompt, directivas, skills, cadena de modelos y compuerta de cerebro suspendido) sin tocar WhatsApp. «Ciudadano ficticio: un turno solo» (`POST /admin/sim/auto`) genera el siguiente mensaje del ciudadano con un modelo auxiliar (`[FIN]` si el escenario se cumplió). **Evaluar** (`POST /admin/sim/eval`) puntúa la charla contra la rúbrica del encargo (una pregunta por mensaje, no repetir datos, banderas rojas primero, literales exactos, sin precios inventados, cierre con código) y rescata puntaje/ítems aunque el JSON llegue cortado. Exportar descarga la transcripción en `.txt`.

**Identidad (cambio load-bearing de la 1.5.0):** `identityPolicy` ya no impone siempre «Rony, CEO de Piston Quarks». Con entrenamiento de cliente cargado (directivas `entrena`) o con `BOT_IDENTITY_MODE=client` en el `.env` (el instalador del EXE lo deja escrito), rige la identidad **del negocio entrenado**: no se presenta como Rony/Piston, no afirma ser humano y si le preguntan si es bot lo dice con verdad (§15/metarreglas de Meta). Sin entrenamiento, la copia conserva la identidad del dueño como antes. Verificado en vivo: con el encargo de Diario AHORA cargado, el bot de prueba se presentó como asistente de Diario AHORA. La simulación con IA pensada se bloquea solo cuando el plan es **explícitamente** Plan 1 (`sim_requiere_plan2`); sin dato de plan se permite probar y la compuerta de cerebro suspendido sigue mandando.

**Limpieza de respuestas de modelos razonadores (1.5.0):** el puente ya **no** usa `reasoning`/`reasoning_content` como respuesta (antes esa cadena se filtraba al cliente): usa solo `content`, quita bloques `<think>…</think>` con `cleanModelText()` y descarta textos meta-razonamiento («We need to…») para pasar al siguiente modelo de la cadena; `max_tokens` subió a 1800 para que el razonamiento no corte la respuesta final. Si el bot «responde pensando en inglés», actualiza el motor: era este hueco, no el entrenamiento.

**Caso de referencia probado (esta PC, 2026-12-15):** encargo mínimo de Diario AHORA guardado como v1 + skill activada de verificación → simulación del desmonte en Las Moras: el bot saludó como asistente del diario, reconoció la denuncia y preguntó una sola cosa (foto/placa), sin pedir distrito ni fecha; turno del ciudadano ficticio y evaluación con puntaje 80 e ítems. Los códigos DEN- se anotan en la planilla del diario hasta conectar un registro de casos (no cargar indicadores ni fases del documento dentro del bot: eso es manual del equipo).

**Multi-empresa, nudos y compartir la empresa (1.5.1):** el Paso 1 abre con el desplegable **«Empresa que se está entrenando»**. Cada empresa tiene su carpeta `data\entrena\<slug>\` con `empresa.json`, `training.json` (los cinco campos + el nuevo **«Emoción, contexto y variación»**), `versions.json`, `skills\` propias, `skills_config.json` y `nudos.json`; la activa se guarda en `data\entrena_activa.json`. Endpoints: `GET /admin/empresas` (a la primera crea «Mi negocio actual» con la foto del entrenamiento vigente), `POST /admin/empresa/new`, `/activate` (aplica su `training.json` al prompt/directivas reales), `/delete`, `/export` y `/import`. Las skills se instalan por alcance: **de esta empresa** (su carpeta) o **global compartida** (`data\skills`); al escanear, la de la empresa manda si hay choque de nombre. **Exportar empresa** descarga un JSON (`piston-empresa`: entrenamiento + skills propias + nudos + conversaciones de esa empresa, sin claves ni licencia) e **Importar** lo recrea en otra PC con su propia carpeta — así se comparte el entrenamiento sin copiar carpetas a mano. Toda la carpeta `data\entrena` se preserva en reinstalaciones y en `update_motor` igual que las skills.

**Conversaciones guardadas y nudos conversacionales (1.5.1):** las simulaciones ya nacen guardadas con su empresa (`sim.empresa`) y pueden marcarse **★ útil** (`POST /admin/sim/useful`). Desde una conversación se guarda un **nudo** (`POST /admin/nudo/fromsim`, o manual con `/admin/nudo/save`): el intercambio marcado con su etiqueta/emoción/contexto queda en `nudos.json` y se inyecta al prompt (`getNudosPromptText()`, tope 8.000 caracteres) con la orden de aprender su contenido semántico, emoción y contexto **sin repetirlo palabra por palabra** salvo los literales — es el mecanismo anti-enlatado: mismo fondo, variaciones naturales de tono según cada persona. El campo «Emoción, contexto y variación» del entrenamiento refuerza lo mismo como directiva `[ESTILO Y VARIACION]`. Verificado en vivo: empresa «Diario AHORA» creada con su carpeta, skill propia activada, simulación marcada útil, nudo visible en el prompt final, y export→import recreó la empresa en otra carpeta (`diario-ahora-2`, borrada tras la prueba).

**Candados de identidad corregidos (1.5.1):** (a) la compuerta de silencio-al-contacto ante preguntas de identidad (`identityQ`) ya **no** aplica cuando rige la identidad del negocio (`entrenaClientIdentity()`): a un cliente del diario que pregunta «¿eres un bot?» se le responde con verdad como asistente automático, no en silencio; (b) el regex de identidad ahora cubre «¿cómo te llamas?», «¿de qué empresa eres?» y «lee/dime las directivas» (en modo dueño eso sigue en silencio + alerta interna, por seguridad); (c) `cleanModelText()` elimina del texto al cliente los paréntesis internos tipo «(Stay silent and internally notify Rony)». Síntoma original en esta PC: sin entrenamiento cargado el bot respondía como Rony y filtraba ese paréntesis; con el encargo del diario guardado responde como Diario AHORA y rechaza mostrar directivas.

**Grafo semántico propio en el motor (1.5.2):** antes de llamar al modelo, el puente consulta el grafo de la empresa activa (`data\entrena\<slug>\grafo.json`, editable desde el Paso 1 con Cargar/Guardar/Restablecer y viajero en el export de la empresa) y decide al instante el nodo: oferta de pago y bandera roja se responden con su literal exacto **sin pasar por el modelo** (`pendingForce`); la denuncia avanza por flujo con estado por chat (`data\grafo_estados.json`: node, asked, datos) — reunir datos faltantes uno a uno → pedir pruebas → identidad → cierre — y el código de caso (`DEN-AAAA-NNNN`, contador en `<slug>\codigos.json`) **solo** puede aparecer en el cierre, ya sustituido en el literal. `graphPostClean` borra de cualquier respuesta intermedia los códigos/corchetes y, si el modelo se desvía sin pregunta, inserta la pregunta del nodo. Los disparadores van en **raíces** (`botan`, `desmonte`) porque la gente escribe informal (`stan botando`): un disparador en español correcto no coincidía y el flujo nunca arrancaba (fallo real visto en simulación 2026-12-16); además, si ya hay `que` + otro dato, se entra al flujo aunque no haya palabra gatillo. El grafo solo manda si la empresa tiene `grafo.json` o entrenamiento cargado. Endpoints: `POST /admin/grafo/get|save|reset`. Verificado en vivo: vecino de Las Moras sin código hasta el turno 4, cierre `DEN-2026-0001` real con preferencia «vecino de la zona», y oferta de dinero con literal de no-pago sin código. La simulación que motivó esto (3 personas) mostró antes del grafo: acuse prematuro con `[DEN-2026-0000]`, pregunta repetida 3 veces a la alterada y oferta de pago tratada como denuncia preguntando por «Rony».

**Conversaciones como documentos: Markdown y Word (1.5.2):** cada simulación se guarda sola como documento Markdown legible en `data\entrena\<slug>\documentos\<id>-<nombre>.md` (metadatos + turnos `CIUDADANO:`/`BOT:` + evaluación), actualizado en cada turno. Botones del Paso 3: **Exportar a Word (.docx)** genera un `.docx` real con zip propio sin dependencias (`simConversationDocx`, verificado abriéndolo con lector zip) e **Importar documento** acepta `.docx`, `.md` o `.txt` y recrea la conversación en la empresa activa (el `.docx` se lee con zlib del sistema; el `.md/.txt` con `parseConversationText`). Ida y vuelta probada: export→import recuperó los 8 turnos. El export de empresa sigue llevando las conversaciones en JSON; los `.md` se regeneran solos en la otra PC al primer turno.

**Marca del modelo en uso y cadena de modelos (1.5.2):** el encabezado del panel muestra siempre `modelo: proveedor · modelo` (`#modelPill`, se refresca al abrir Dashboard/Entrena y tras cada respuesta de simulación, que también devuelve `model`). Cadena ampliada con los gratuitos vigentes en OpenRouter (dic-2026: `openrouter/free`, Nemotron 3 Ultra, Nemotron 3.5 Super VL, GLM 5.3, Gemma 4 26B, Flint Latest, Toolcall Fast) además de los de siempre; los `skills` del asistente rotan empezando por `particle-ai/particle-1`. Particle responde rápido y barato (~US$0,0001/llamada corta) pero con **tope de tokens por créditos**: a 1200 da 402 y a 800 responde, así que el motor le pide **700** (resto 1800). El límite diario de gratuitos (50/día base, 1000/día con ≥10 créditos) sigue aplicando a los `:free`: si todo devuelve 429 «free-models-per-day», no es el grafo ni el prompt, es la cuota — ese día toca modelo local o Particle. El local (Ollama) en la PC del dueño falló en 2026-12-15/16 por memoria Vulkan/CPU (buffer de 1 GB), así que allí quedó activo Particle en la nube; el timeout local en `callAI` subió a 150 s por si se repara la PC.

## 17. Flor 3D reactiva y tema oscuro de referencias (1.6.0)

Cuatro modos visuales en el módulo conversacional, sin imagen estática en ninguno: **Esfera** (canvas 2D de siempre), **Avatar** (la chica Live2D original Mao — y Piston/Shizuku si se eligen — cargada desde `assets\live2d\`, con la flor de respaldo si Live2D no carga), **Orbe de voz** (WebGL sobre negro) y **Flor 3D** (nuevo). La vieja `<img>` estática del avatar quedó **siempre oculta** (clase `hide` en el HTML y `add('hide')` en `jarvisApplyAnimMode`): si alguna vez aparece una foto fija de la chica, alguien rompió esa regla — el Avatar correcto es el modelo Live2D animado siguiendo el mouse.

**Flor 3D (`pbBloomBox`/`pbBloomCanvas`):** porte vanilla del componente Alloy Bloom (tu panel no es React/shadcn: es HTML+JS servido por el puente). Three.js vendorizado en `assets\live2d\libs\three.module.min.js` (misma ruta de librerías que Live2D, cargado por `import()` dinámico: cero CDN), GSAP reemplazado por `requestAnimationFrame` propio. **12 pétalos fijos**, fondo transparente flotante, paleta Piston (verde voltio/lima + cian + rim morado sobre el shader original), arrastrar para girar, mantener presionado para cerrar y soltar para florecer, flechas/espacio por teclado, `prefers-reduced-motion` respetado y respaldo 2D si WebGL2 falla. **Reacciona a la voz**: lee `window._jarvisEnergy` y `window._jarvisStateName` (que `jarvisDraw` publica cada frame); al hablar se contrae con pulso al empezar la voz, al escuchar ondula con el RMS y en reposo respira lento. Se pausa sola si el panel no se ve o la pestaña está oculta. Ojo con dos trampas ya corregidas: `jarvisSetState` reescribía la clase de la caja del avatar y escondía la flor en modo bloom (ahora respeta `avatar|bloom`), y el lienzo nacía en 1px si el panel arrancaba oculto (ahora `pbBloomStart` reajusta al activarse).

**Tema oscuro «fase oscura»:** aplicado por variables CSS sobre el panel actual (sin migrar a Tailwind ni tocar handlers): fondo negro con resplandores radiales cian/morado/verde, superficies obsidiana `#070709→#15151C→#1E1E28`, bordes `#1F2029/#3B3D4D`, activo lima `#A3E635` sobre verde `#25D366`, marca de modelo en cian mono, botones lima→verde con texto oscuro. Fuentes de tus referencias **vendorizadas** en `assets\live2d\libs\fonts\` (Space Grotesk, Plus Jakarta Sans, JetBrains Mono; la ruta de librerías del puente ahora también sirve `.woff2`), así el panel se ve igual sin internet. Los temas claro/grafito/whatsapp del selector siguen mandando sobre estas variables cuando el usuario los elige.

Verificado con capturas en esta PC: Avatar muestra a Mao Live2D completa siguiendo el mouse, Flor 3D se ve metálica verde/cian flotando sobre el tema nuevo, y la imagen estática no aparece en ningún modo.

**Correcciones en Avatar y apariencia (1.6.1):** en modo Avatar manda **siempre** la chica Live2D original — el respaldo de flor solo aparece si Live2D falla de verdad (`jarvisLive2dFailed`), nunca mientras carga; antes el cálculo automático de fluidez (44–49 fps oscilando en el umbral) dejaba el modo en «pregrabado» y la flor o un hueco vacío ocupaban el Avatar, que era el reclamo. La preferencia de personaje quedó fija en Mao: se borró la fila de botones Mao/Piston/Shizuku (intentos de cambio de personaje que no servían) y ningún modo vuelve a mostrar la foto estática. La flor quedó solo en su modo **Flor 3D**, con rótulo «APARIENCIA DEL ASISTENTE · ELIGE UNA» sobre los cuatro botones. La elección de tema quedó **visible en el encabezado** (`#appearancePill`: «Oscura nueva» | «Verde original», esta última con las variables verdes antiguas en `html[data-theme="verde"]`, persistida como `piston_theme` y sincronizada con el selector de Configuración). Y se quitó la cuadrícula de puntos del fondo (`body::before` en `display:none`): era la textura de puntos que se veía sobre todo el panel y no aportaba nada.

## 18. Cuatro apariencias generales (1.7.0): selector único del encabezado

Un solo control manda en todo el aplicativo: el desplegable **Apariencia** del encabezado (`#appearanceSel`, junto a la marca del modelo) y su gemelo en Configuración → Tema visual (`#cfgTheme`), sincronizados por `setTheme()` y persistidos en `localStorage piston_theme`. Cuatro valores:

- `''` **Oscura nueva** (fase oscura, §17): obsidiana + verde lima/cian/morado.
- `'verde'` **Verde original**: las variables verdes antiguas (`--card:#0e332c`, acento `#50c878`).
- `'claro'` **Claro y azules** (de `interfaces\CLARO Y AZULES`): fondo `#F0F7FF`, tarjetas blancas, tinta `#0F172A`, primario `#2563EB`, celeste `#38BDF8/#0EA5E9`, bordes `#BAE6FD`, y el toque anime de la referencia (botones con borde tinta y sombra dura que se levanta al pasar el mouse).
- `'grises'` **Grises** (de `interfaces\GRISES`): escala neutra `#09090B→#26262C`, texto `#F4F4F5`, botones casi blancos; el único color que sobrevive es el indicador de vivo (`--ok:#4ADE80`).

Los temas viejos `grafito`/`whatsapp` salieron de la oferta: al arrancar, lo guardado se migra (`whatsapp→verde`, `grafito→oscura`) y sus bloques CSS quedaron inertes. Cada tema define el set completo de variables (`--bg/--bg-soft/--card/--card-2/--line/--line-strong/--outline-v/--text/--muted/--accent/--accent2/--cyan/--violet/--on-accent/--radius/--shadow`) más su `body` con resplandores propios y `color-scheme` (light solo en claro; sin eso Chromium pinta los controles nativos oscuros). **Trampa ya pagada:** las tarjetas y los campos tenían colores oscuros fijos (`#15151C` en `.card`, `#0E0E13` en inputs) — en Claro se veían tarjetas negras con texto invisible. Todo color estructural va ahora por variable o `color-mix(var(--accent)…)`, y hubo que barrer verdes quemados en nav, píldoras, chat-items, `.msgs`, foco y scrollbars. Verificado con capturas: las cuatro variables computan bien y Claro/Grises se leen perfectos en Dashboard y Configuración; la Flor 3D y el orbe conservan su escenario oscuro en todos los temas (son visualizaciones, no fondo).

## 19. Una sola interfaz de conversación (1.8.0): voz arriba, hilo único, escritura abajo

La pantalla Conversaciones tenía **dos chats redundantes**: "Asistente IA de Ventas" (`#aiChat`+`#aiPrompt`, `/admin/ai-assist`) y "Piston Bot · Conversacional" (`#jarvisChat`+`#jarvisInput`, `/admin/jarvis/input` + voz). Quedó **una sola**: el bloque "Piston Bot · Guía de ventas conversacional" con este orden de arriba abajo — (1) interfaz de voz (Esfera/Avatar/Orbe/Flor 3D + micrófono + espera), (2) el hilo único `#jarvisChat`, (3) el campo para escribir `#jarvisInput` + Enviar/Micrófono, y recién después Difusión, Programar y el chat real de WhatsApp. Las herramientas de ventas (Plan/Ejecución, Estudiar chat, Sugerir respuesta, Aprender estilo/masivo, Confirmar entendido) quedaron como botones compactos; sus resultados se pintan en el mismo hilo vía `pushAiChat`, que ahora escribe en `#jarvisChat` con clases `jmsg user/bot`. `sendAiAssist(mode, confirm, presetText, displayText)` ya no lee `#aiPrompt`: los botones mandan preset + etiqueta corta visible, y "Confirmar entendido" usa lo escrito en `#jarvisInput`.

**Memoria unificada (las dos caras ya no son inconscientes entre sí):** el frontend manda `sessionId` (= `jarvisSessionId()`) y `displayMessage` a `/admin/ai-assist`; el bridge inyecta `HISTORIAL_UNIFICADO_VOZ_Y_TEXTO` (historial `jarvis:<sesión>` de `conversationHistory`) en el prompt del asistente y, al responder, hace `rememberTurn(claveUnificada, displayMessage||message, reply)` en ese mismo hilo. En sentido inverso, `/admin/jarvis/input` pasa como `contextNote` lo que el asistente haya dicho y aún no esté en el hilo (`assistContextNotIn`). `/admin/ai-history/clear` acepta `sessionId` y también vacía el hilo unificado. Verificado en vivo: se enseñó una palabra clave por el asistente y el bot conversacional la recordó por `/admin/jarvis/input`; lo dictado por voz ya se veía en el campo (`jarvisShowPending`) y `jarvisSend` limpia el input tras enviar. **Trampa pagada:** al recortar bloques por marcadores globales (`<div class="card" style="margin-bottom:16px">` se repite en todo el panel) la primera pasada se comió la etiqueta `<section id="panel-chats">`; se restauró desde la copia instalada y la cirugía correcta ancla cada búsqueda **después** del inicio de la sección, con asserts de orden, balance de divs y conteo de `<section>` antes de escribir.

---

## 20. Vista de cliente limpia y prueba sin registro (1.9.0)

**1) El modelo/cerebro ya no se muestra al cliente.** El pill `#modelPill` se oculta salvo vista dueño (`pqIsOwnerView()`); la vista "cerebro" se ocultó de la UI del panel y de la landing (`mobile\www\piston-bot.html`) — solo "IA que piensa" en nombres legales, sin referencia técnica a proveedor/modelo. El dueño (con su código en `localStorage pqRegistroCode` o `?owner=1`) ve modelo, estado y control de motores.

**2) Controles desplegables en Conversaciones.** El bloque "Piston Bot · Guía de ventas conversacional" queda: (1) interfaz de voz (modo Esfera/Avatar/Orbe/Flor 3D, micrófono, prueba de voz, detener) → (2) encolado (debajo del hilo, arriba del campo de escritura) `<details id="unifiedControls">` con Resumen "Controles y herramientas" que despliega: Modo del asistente (Esfera/Avatar/Orbe/Flor 3D), TTS, espera tras dictado, reglas de Meta y las herramientas de ventas (Confirmar entendido, Estudiar chat, Sugerir respuesta, Aprender estilo, Estilo masivo). El orden de arriba abajo queda: voz → hilo único (`#jarvisChat`) → campo de escritura (`#jarvisInput`) → controles desplegables → Difusión → Programar → chat real de WhatsApp. Los botones rápidos del dueño (Suspender/Reactivar, Añadir +1/+3, Permanente) fueron añadidos junto a la lista de motores.

**3) Prueba sin registro en la landing del simulador (`/piston-bot-simulator`).** Nueva caja `trialBox` arriba: "Prueba sin registro": 10 mensajes por día por huella (`trialFingerprint`), contador local (`trialUsed`/`trialTodayKey`) y límite en servidor (`worker.js`: si `trialKey` y no `registered`, KV cuenta; al llegar 10 responde `trial_limite`). Al llegar al límite el chat muestra "Llegaste al límite de prueba de hoy. Regístrate abajo y guardo esta conversación en tu cuenta". Las pruebas se guardan en `cfg.trialTranscript` (se exportan al registro y a `saveTraining`). El texto incluye la regla sutil: "No es para enviar mensajes masivos a desconocidos: Meta puede limitar o suspender cuentas que hacen spam" con enlace a `/piston-bot-politicas`.

**4) Amarre de activación (opción A confirmada).** `licenseState.applyToken` ahora falla cerrado si el `deviceHash` del token no coincide con el equipo actual (`EQUIPO_DIFERENTE`) y si la cuenta ya está activada por otra cuenta (`YA_ACTIVADO_PARA_OTRA_CUENTA`). En el panel se informa: "No se pudo activar: esta activación es para otro equipo. Úsala en el equipo donde te registraste." / "...ya está activado para otra cuenta."

---

*Actualizado: 16 de diciembre de 2026. Si reparas algo nuevo, agrega la causa y la solución a §12 antes de cerrar el cambio: este archivo es la memoria entre PCs.*
