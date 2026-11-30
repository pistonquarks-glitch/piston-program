# Memoria de Contexto — Piston Program

_Actualizado: 2026-11-23_

## Estado actual

- **Bridge dev activo**: `http://127.0.0.1:2013` (panel `/admin`). Proceso reiniciado varias veces durante la sesión; verificar con `Get-NetTCPConnection -LocalPort 2013 -State Listen`.
- **Open-WA** esperado en `127.0.0.1:2785`, sesión configurable por `.env` (`OPENWA_API_KEY`, `OPENWA_URL`, `OPENWA_SESSION`).
- **Modelo IA**: configurado por `bot_state.json` / env (`BOT_PROVIDER`, `BOT_MODEL`, `OPENROUTER_API_KEY`). Panel permite editar.

## Lo implementado en esta sesión

### Seguridad / legal
- Informe creado: `docs/security/INFORME_SEGURIDAD_LEGAL_PISTON.md` y `.docx`.
- Vetting de fuentes solicitadas (sin descargar/ejecutar repos externos). 42 bootcamp = solo estudio en VM aislada. No se pudo ver imagen adjunta del chat.
- Hallazgos clave: rotar secretos expuestos previamente, auth en panel admin, firma EXE, prompt injection/acciones sensibles, compliance EULA/privacidad.

### Panel / bridge
- Panel propio sirve desde `src/panel.html` (disco). PWA: `manifest.webmanifest`, `sw.js`, iconos 192/512, rutas `/admin/manifest.webmanifest`, `/admin/sw.js`, `/admin/icon-*.png`.
- **Asistente IA de Ventas WhatsApp** en Conversaciones: modo Plan/Ejecución, confirmación de entendido, capacidades, historial persistente (`src/assistant_history.json`), sugerir respuesta, estudiar chat, aprender estilo chat/masivo, usar borrador como respuesta.
- **Programados**: `/admin/scheduled`, `/admin/scheduled/cancel`, `/admin/scheduled/delete`; historial con estados pending/sent/error/cancelled; tick cada 30s en bridge.
- **Sesiones multi-WhatsApp**: `/admin/sessions`, `/admin/sessions/create`, `/admin/sessions/start`, `/admin/sessions/stop`. Registro `src/sessions_registry.json`. Cada sesión en `src/sessions/<slug>/` con DATA_DIR aislado. Dashboard en panel principal permite crear/preconfigurar/iniciar/abrir.

### Instalador
- MVP portable: `dist/PistonBot-Portable-MVP/` y `.zip`.
- EXE PanelAI: `dist/PistonBot-Instalador-MVP-PanelAI.exe` (último). El anterior `PistonBot-Instalador-MVP.exe` quedó bloqueado por estar abierto.
- Instalador usa PORT 2014 por defecto; crea `.env` desde `.env.example` si no existe; postinstall abre mini panel config `http://127.0.0.1:2015` (`setup-config.js`).
- SHA256 EXE MVP previo: `B77207B0C4D8BB0CE2C758DC628F4C37F66BA1DF81C5A6186AD53014693A0B50` (recalcular para PanelAI si se distribuye).

## Reglas/decisiones operativas

- No hardcodear secretos; usar `.env`. Rotar claves expuestas en historial Git.
- Panel/admin debe quedar en localhost por defecto; agregar auth fuerte antes de exponer.
- Acciones sensibles de IA: requieren confirmación humana/validación dura backend.
- Escaneo QR WhatsApp lo hace Open-WA; el panel gestiona sesión/puerto/config.

## Pendientes importantes

- **EXE/activación/licencia completo**: generación simultánea EXE+clave, registro serial/clave/huella/correo/nombre/pago, verificación, descarga repo privado GitHub tras verificación, revocación. No implementado.
- Firmar EXE (Authenticode) y publicar SHA256.
- Auth en panel admin (token/password, CSRF, rate limit).
- Validación dura backend para acciones sensibles del asistente.
- Limpiar historial Git de secretos y rotar claves.
- Mover repos backup a privado si corresponde.
- Completar multimedia/correcciones pendientes de `pistonquarks.store` según checkpoint anterior.
- Probar sesiones multi-puerto con Open-WA real (Session ID/QR).

## Hardening aplicado (2026-11-23, post-v2)
- `ADMIN_BIND` default `127.0.0.1` (antes 0.0.0.0). Configurable por env.
- `ADMIN_TOKEN`: si se configura, protege APIs `/admin/*` con `X-Admin-Token`; panel pide token y lo guarda en localStorage.
- Auditoría: `audit.log` en DATA_DIR para acciones sensibles (send, state, directives, sesiones, programados, ai-assist).
- `.env.example` actualizado con `ADMIN_BIND` y `ADMIN_TOKEN`.
## Repos y campaña (2026-11-23)
- EXE recompilado con logo: `dist/piston-logo.ico` aplicado en Inno Setup (`SetupIconFile`), generado `dist/PistonBot-Instalador-MVP-PanelAI.exe`.
- Repo público creado: https://github.com/pistonquarks-glitch/piston-bot (README, assets, arquitectura público/privado, campaña FB/LinkedIn).
- Repo privado creado: https://github.com/pistonquarks-glitch/piston-bot-core (scaffold README, .gitignore, estado pendiente de licenciamiento/activación).
- Modelo: público = distribución/docs/marketing; privado = motor/licencias/recursos premium, acceso autorizado/pago. Instalador unificado debe verificar licencia antes de habilitar core privado (pendiente implementar).
- Campaña FB/LinkedIn redactada en `docs/marketing/CAMPANA_FB_LINKEDIN.md`.



## Identidad de marca (2026-11-24)
- Decision: Piston Quarks es marca paraguas; Piston Bot NO tiene logo propio separado. Usar logo cromado (logo cromado para perfil de fb.png) en panel/PWA, EXE (icono), assets de repos y campañas. Producto identificado con wordmark "Piston Bot".
- Aplicado: src/icon-192.png, src/icon-512.png, dist/piston-logo.ico, panel.html brand, manifest.webmanifest, repos piston-bot y piston-bot-core, EXE y ZIP recompilados.


## Venta online + paneles + OCR (2026-11-25)
- Planes: Suscripción S/100/mes (1M tokens, 1000 msgs, 1 número); APP 6 meses S/500 web / S/700 físico (5M tokens/mes, 5000 msgs/mes). Números extra: 10% fijo sobre base, cada uno suma cuota.
- Web: `auto wasap/AUTENFICACION Y PAGOS/comprar.html` con selector, calculadora, formulario y subida de captura. Enlace "Contratar" en index.
- Backend: `src/services/pricing.js`, `salesStore.js`, `proofStore.js`; endpoints `/public/plans|quote|orders|orders/:id/proof|status|account`, `/mi-cuenta`, `/admin/sales/*`.
- Panel admin Piston Bot: sección "Ventas / Planes" con pedidos, evidencia, OCR y mover plan; panel usuario `/mi-cuenta?email=&code=`.
- Contador silencioso: tokens/mensajes/conversaciones por tenant en `piston_sales.json` (callAI y asistente).
- Evidencias: carpeta Drive configurada; googleapis + cuenta de servicio por env; si no hay credenciales se guarda local en `src/sales_proofs/`.
- OCR usa paymentVerifier (Tesseract). Auto-activación desactivada por defecto; activar con `AUTO_APPROVE_PAYMENTS=true`.


## App Android / APK y respuesta móvil (2026-11-25)
- Verificado en iPhone 14 (agent-browser): `comprar.html`, `index.html`, `/admin`, `/mi-cuenta` son 100% responsivos.
- `comprar.html`: logo cromado, selector de planes, calculadora, formulario y subida de captura; campo configurable "URL del servidor" (localStorage `piston_api_url`) porque 127.0.0.1 en celular apunta al teléfono.
- `index.html` landing: logo "P" reemplazado por logo cromado.
- APK: proyecto Capacitor en `mobile/` (appId `com.pistonquarks.bot`), SDK Android detectado, JDK 21 requerido (JAVA_HOME=jdk-21).
- APK final: `dist/PistonBot-Android.apk` (3.84 MB), firmado con keystore propio (CN=Piston Quarks), verificado con apksigner v2. SHA256 1163D7394E55F7AC0E090F140B53D525F834C962397AC6AEE0D438B2E4D2B9A1.
- Seguridad: contraseñas del keystore salieron del código a variables de entorno; llave ignorada por git.
- Para distribuir: el APK necesita una URL pública del bridge (túnel) configurada desde la propia app.


## Aislamiento de conversaciones por cliente (2026-11-25)
- Seguridad: `clientSecurity.js` detecta inyecciones/directivas/comandos desde WhatsApp de clientes (no support), cancela y responde "Solo soy una IA de atención, no puedo hacer eso..."; registra alerta en `client_security_alerts.jsonl` y pizarra global; avisa al número de alerta. Mensajes comerciales normales NO se intervienen.
- Pizarra: `C:\Users\USER\Desktop\HERRAMIENTAS DE IA\Proyectos\piston bot\comnversion de otros usuarios\PIZARRA_ALERTAS.md`.
- Carpetas por cliente: misma ruta, nomenclatura `numero_nombre_plan_rubro`. Contienen `cliente.json`, `DIRECTIVA_SECRETA.md`, `PIZARRA.md`, `opencode.json`, `LANZAR_numero_nombre_plan_rubro.bat`, `EXPORTAR_WORD_...bat`. Se crean al registrar pedido, aprobar y mover plan; se renombran si cambia plan.
- Lanzador: `clientLaunchers.js` usa cuenta 20128 aislada con XDG_CONFIG_HOME/XDG_DATA_HOME propios, gateway con DATA_DIR de la cuenta, `--standalone --session <id>` para conversación separada (no pestañas internas). Repara `LANZAR_OPENCODE_20128.bat` con backup.
- Exportador: `exportar_conversacion.py` usa `opencode session export --sanitize` + python-docx → `CONVERSACION_<session>.docx`. Word solo se genera al ejecutar el .bat.
- Panel: sección "Sesiones cliente" con crear/actualizar, reparar 20128, pizarra y alertas.
- Endpoints: `/admin/session-chat/clients|setup|alerts|board|fix-20128`.


## OCR a demanda por WhatsApp (2026-11-25)
- Clave: "OCR A IMAGEN" (también "OCR IMAGEN", "analiza imagen", "escanea imagen"). Al recibirla se arma modo escaneo por 15 min para ese chat; la imagen siguiente, o la misma con caption, se analiza con Tesseract + parseo Yape/Plin/banco.
- Aplica desde CUALQUIER número, incluido el propio (fromMe), sin exigir operador de pago. El disparador se procesa ANTES del filtro fromMe y de la compuerta.
- Respuesta: banco/app, monto, remitente, destinatario, N° operación, fecha/hora; nota de que no confirma pago.
- Registro separado en `src/ocr_scans.jsonl` (modo `ocr_trigger`), no contamina `payments.jsonl`.
- Parsing corregido: "Pata:" -> destinatario; montos compactos tipo "S/ 189000" -> S/189 cuando no hay punto decimal y cae en rango de planes.
- Archivo: `src/services/ocrTrigger.js`. Prueba end-to-end OK: APP=Yape, AMOUNT=189, SENDER=Juan Perez, RECEIVER=Piston Quarks, REF=998877665.


## Voz y API key Open-WA (2026-11-26)
- Causa raíz de "el bot no responde": OPENWA_API_KEY estaba vacía -> todos los envíos daban 401. El bridge ahora lee la key de `C:\Users\USER\openwa-data\.api-key` automáticamente. Verificado: texto normal genera `action_sent` sin 401.
- Notas de voz: `voiceTranscriber.js` + `transcribe_local.py` (faster-whisper tiny, CPU int8, gratis, español). El webhook detecta `ptt/audio`, descarga media, transcribe y procesa el texto por el flujo normal. OpenRouter solo como respaldo (requiere $0.50, por eso falla).
- Prueba real con voz: "Hola, puedes responderme por favor." -> transcrito y respondido (`action_sent`).


## Sondeo de imagenes entrantes (2026-11-26)
- Open-WA NO reenvia todas las imagenes por webhook; las guarda en su API. Se agrego `pollIncomingImages()` cada 8s (POLL_IMAGES_MS) que consulta `/api/sessions/<session>/messages`, detecta imagenes `incoming` nuevas con dedupe y, si hay disparador armado, las descarga y procesa con el mismo flujo OCR.
- Webhook de Open-WA apunta a `https://pistonquarks.store/webhook` (tunel). Open-WA rechaza destinos locales (SSRF), asi que no se puede apuntar a 127.0.0.1.
- Causa del "no responde": OPENWA_API_KEY vacia -> 401. Ya se lee de `C:\Users\USER\openwa-data\.api-key`.
- Prueba final con imagen real: disparador PAGO DE suscripcion + captura S/100 => status=aprobado, plan=subscription, orden creada.


## OCR despues de la imagen (2026-11-26)
- "OCR" suelto es clave valida. Si el usuario envia la imagen PRIMERO y luego escribe OCR (con o sin motivo), el bridge recuerda la ultima imagen por numero (10 min) y la procesa igual.
- Antes la imagen sin disparador se descartaba y el texto OCR solo no coincidia con ninguna clave.


## Modo agente OCR automatico (2026-11-26)
- Toda imagen entrante se evalUA sola con OCR local; si parece comprobante (Yape/Plin/banco + monto + operacion) se procesa y decide sin esperar claves del usuario.
- El plan se infiere por el monto cuando el usuario no escribe motivo. Si no coincide con un plan, va a revision y alerta al supervisor.
- Imagenes que no parecen comprobante se ignoran en silencio. Las claves PAGO DE/CAPTURA DE/OCR siguen reforzando el disparador.
- Evaluacion: `looksLikeReceiptImage()` en bridgeTest.js. Directiva agregada en bot_directives.json y doc actualizado.


## Correccion OCR montos y regla dura (2026-11-26)
- OCR de Plin/Interbank leia "S/ 2.00" como "200"; se agrego extraccion de monto suelto por linea y normalizacion (200 -> 2).
- Regla dura: solo se aprueba si el monto detectado es exactamente un precio de plan (100/500/700). Otros montos van a revision y alertan al supervisor.
- Prueba: captura S/2.00 => status=revision, sin activar plan. Antes se aprobaba como S/100 por el OCR viejo.


## Otro destino (2026-11-26)
- Si el monto detectado no es un precio de plan (100/500/700), se clasifica como "otro_destino": probable transferencia a otra persona. Se informa al cliente que no parece pago de Piston, NO activa plan y NO alerta al supervisor.
- Diferencia con "revision": revision es cuando faltan datos de un pago que si parece de Piston; otro_destino es cuando el monto claramente no es de ningun plan.


## Descripcion literal bajo demanda (2026-11-26)
- Al recibir una imagen se hace OCR primero en silencio. Si no parece pago hacia nuestro Yape/WhatsApp, se responde con lo detectado y se pregunta si quiere descripcion; si responde SI se envia descripcion literal: medio, remitente, destinatario, monto y operacion.
- Si el destinatario coincide con MY_YAPE_NUMBER (default 51930640071) y el monto es de plan, se aprueba y activa plan automaticamente.
- "Sotros destinos" se identifican cuando el destinatario no es nuestro numero; no activan plan ni alertan al supervisor.


## Remitente Yape/Plin (2026-11-26)
- Los comprobantes Yape/Plin ponen el nombre del remitente sin etiqueta "De:". Se agrego extraccion del nombre tras "Yapeaste/Plineaste" o antes de "- Yape/- Plin" (ej. "Isaias Rojas").
- Se evita confundir el numero de cuenta enmascarado (ej. 225) con el monto, priorizando precios de plan (100/500/700).


## Codificacion UTF-8 en envios (2026-11-26)
- sendToWhatsApp ahora envia Buffer.from(payload,'utf8') con Content-Type application/json; charset=utf-8 y Content-Length, para que tildes, enie y signos de interrogacion lleguen bien a WhatsApp.
- Los signos ? vistos en la consola de PowerShell son solo display; los bytes reales tienen 0xf3 (o), etc. Verificado en la API de Open-WA.
- Configuracion de dos mensajes para otro destino en src/otro_destino_config.json.


## Dashboard Sheets y continuidad (2026-11-27)
- Google Sheets (1JgygSw4k59YiiCc93ACIO02hCdWjvoGPmv4N5UFZP7M): pestañas Logs, Payments, OCR_Scans, Dashboard. Service account verificado. Se escribe TODO OCR en OCR_Scans y solo aprobados en Payments.
- Dashboard local en panel: seccion Ingresos / Escaneos con /admin/analytics (totales, por plan, ultimos escaneos) y link a la hoja.
- Compuerta: comando STOP desactiva continuidad; authorship lastReplyAuthor (bot/humano/panel); continuidad 6 h solo para clientes con plan activo; humano desde fromMe con texto distinto marca takeover 6 h.


## Rediseño frontend y PWA (2026-11-27)
- Identidad "Piston Chrome": azul noche #070b14, cromo, dorado #f2b632, tipografia Space Grotesk/Inter, superficies de cristal y cuadricula sutil.
- Aplicado en src/panel.html, src/user-panel.html y todas las paginas de mobile/www (piston-modern.css). Panel responsive: sidebar horizontal en movil, tarjetas y navegacion scroll.
- PWA app: manifest.webmanifest, sw.js, iconos 192/512 y registro de service worker en todas las paginas. Vista local http://127.0.0.1:8090 (python http.server en mobile/www).
- Mismo paquete PWA copiado a la landing original auto wasap/AUTENFICACION Y PAGOS.
- APK recompilado desde mobile/www (no hizo falta apktool: el codigo fuente Capacitor ya existe): dist/PistonBot-Android.apk 7.71 MB firmado, SHA256 3C06BED760A6507292EEE2916393FA508FA490DD69CB30EE0DB31C6B201DC31C.


## Black Friday 2026-11-27 y árboles (2026-11-27)
- Promo solo hoy y 20 primeros: automatizadas S/15 (antes 100, 85%), cerebro sin OCR S/50 (antes 400, 87.5%), cerebro con OCR S/120 (antes 600, 80%), addon reportes gráficos S/50 (antes 600, 91.7%), CRM S/70 (antes 100, 30%). Después vuelven precios regulares.
- 50 árboles de lógica gratis por cliente, generados en logicTrees.js con flujo horizontal gatillo → atención → interés → deseo → acción, preguntas guía y brújula.
- Panel: vista de respuestas del bot clasificadas por etapa, rangos 1h/24h/7d/30d, picos por minuto y hora, contador de tokens, botones Árboles y Cuenta.
- Micrófono INKA BOT: Vosk pequeño se desactiva por defecto; modo Windows dictar (Ctrl+H) enfoca el campo y Enter envía.
- Web comprar.html actualizada con promo, porcentajes, aviso de los 20 y addons.


## Dashboard limpio y tema verde (2026-11-27)
- Quitados Actividad reciente y Gate/Compuerta del dashboard, con sus funciones JS.
- Tema verde esmeralda/manzana en panel, Mi Cuenta y PWA; burbujas estilo WhatsApp (entrada blanca, salida verde claro).
- Contactos: nombre guardado solo; numero solo si no hay nombre; sin JID en lista ni en burbujas; sin contador de turnos.
- Agregado acceso directo a WhatsApp automatizado (PWA) en el dashboard.
- Arboles de logica verificados: 50 por cliente, flujo horizontal gatillo→atencion→interes→deseo→accion.


## Enlaces WhatsApp, pagos y nueva sesión (2026-11-27)
- Todos los enlaces van por wa.me con target=_blank para evitar ERR_BLOCKED_BY_RESPONSE de api.whatsapp.com dentro del marco. Botones acortados y CSS anti-desborde.
- comprar.html muestra datos de pago: Plin/Yape 930640071, Interbank Simple 898 3510803100 y CCI 00389801351080310040; formulario con nombre, correo, celular, rubro y método de pago.
- Comando WhatsApp "nueva sesion" crea sesión en Open-WA y envía link público https://pistonquarks.store/public/session-qr/<id> para escanear QR; endpoint /public/session-new y /public/session-qr/:id.


## 10 sesiones y QR dinámico (2026-11-27)
- Registro con 10 sesiones piston-bot-01..10, puertos 2020..2029, páginas /public/setup/<slug> y /setup por puerto.
- QR dinámico: /public/qr-data/<slug> consulta Open-WA con caché 20 s y respaldo PNG local; la página actualiza img cada 15 s. Resuelve rotación de QR.
- Tras pago aprobado se asigna ranura libre y se envía enlace público por WhatsApp.
- Links en docs/LINKS_10_SESIONES.md.
- Nota: Docker/Open-WA quedó con engine 503 tras iniciar 10 motores; QR sirve última copia hasta restaurar.


## Activacion diferida de sesiones (2026-11-27)
- Las 10 sesiones quedan creadas pero apagadas. El pago aprobado solo reserva ranura, no enciende motores.
- Comando WhatsApp "activar mi bot" / "iniciar mi sesion" enciende SOLO el puente asignado al numero y entrega su QR.
- Esto evita saturar WSL/Docker: no se arrancan 10 motores WhatsApp a la vez.
- Causa del error Docker WSL unresponsive: 10 motores OpenWA simultaneous agotaron memoria/WSL. Se apagaron, se hizo wsl --shutdown y Docker volvio healthy.


## Paneles por plan y landing de Piston Bot (2026-11-27)
- Se reutiliza src/panel.html: modo cliente con ?email=&code= oculta pestañas según plan y cambia las APIs por /public/client/*.
- Pestañas: instalación (descargas/QR/activación), árboles de lógica (50), cerebro IA (directivas) y registro de pagos (solo del cliente).
- Selector de temas verdes: esmeralda, manzana y WhatsApp.
- Landing piston-bot.html con 5 botones wa.me por producto y enlace "Mi panel".
- Rutas públicas nuevas: /piston-bot, /mi-panel, /public/client/bootstrap|trees|payments|brain, /public/download/:id.
- Tras pago aprobado el bot envía enlace al panel del plan, QR y ACTIVAR MI BOT.


## Tres paneles por plan y vinculacion sin camara (2026-11-27)
- Creados src/panel-plan1.html, panel-plan2.html y panel-plan3.html; rutas /panel-plan1..3.
- Plan 1: arboles, directivas, conversaciones sin analisis, instalacion. Plan 2: ventas, pagos, analisis con seleccion multiple. Plan 3: graficas de ingresos/egresos, Excel/Sheets, CRM S/50 y S/70.
- Eliminados de la vista publica las 10 sesiones, los puertos y "Ver sesiones activas".
- Anadido /public/pairing-code/:slug usando POST /api/sessions/:id/pairing-code de Open-WA: el cliente escribe un codigo de 8 digitos en WhatsApp y no necesita escanear.
- Panel principal sin proveedor/modelo ni bloque Sesion/Bridge; contactos con nombre y un solo numero debajo, sincronizados desde /api/sessions/:id/contacts.
- Planes cerebro: 1000 mensajes/mes, no acumulables.


## Dominio raiz, SEO y blogs (2026-11-27)
- Cloudflare Worker piston-bot-proxy en workers/piston-bot-proxy: rutas /piston-bot*, /blog*, /panel-plan*, /mi-panel*, /public/*, /admin* y clave IndexNow en pistonquarks.store,proxyando a wa.pistonquarks.store. El sitio del raíz sigue intacto.
- PUBLIC_BASE cambiado a https://pistonquarks.store.
- 7 blogs SEO por buyer en mobile/www/blog/, con keywords, FAQ schema y comparativa de planes; index.html y sitemap.
- IndexNow 202 OK en api.indexnow.org y Bing con 9 URLs.


## Simulador IA 24/7 y mi panel por plan (2026-11-27)
- Worker con Workers Assets + KV PISTON_SIM + secreto OPENROUTER_API_KEY; las páginas estáticas y el simulador funcionan sin la PC.
- html_handling = none para evitar bucles de redirección .html.
- /mi-panel con email+code consulta bootstrap al origen wa y redirige a /panel-planN; sin datos sirve mi-panel-login.html.
- Landing con CTA "Probar mi bot con IA" y botón Mi panel ya no va al panel admin directo.


## Rediseño CRO y modalidades nube / PC propia (2026-11-28)
- /piston-bot reescrito: héroe de beneficio, demo real en layout stream, prueba antes de pagar, 5 precios Black Friday agrupados en 3 niveles (sin salto +700%), 1 CTA final, sin emojis genéricos.
- Precios de implementación local (pago único): árboles S/3.000 → S/1.199 (-60%) e IA WhatsApp S/6.000 → S/1.999 (-67%). Se explica que ser servidor propio implica PC encendida, red estable, sesión activa y mantenimiento propio.
- Narrativa de infraestructura por modalidad: web/blogs/simulador 24/7 en nube; conexión WhatsApp gestionada en nube o en PC propia por privacidad. No se afirma nube total mientras el puente dependa de wa.pistonquarks.store.
- Los 24 blogs tienen video 16:9 sin título incrustado, layout stream con cartilla lateral, dolor→solución→buyer en los 7 rubros, personaje Piston humanoide por rubro, FAQ sin jerga y CTA único.
- Assets en /assets/personajes/piston-humanoide-*.svg (generador scripts/generar_personajes.py); videos regenerados en horizontal por generar_videos_stream.py.
- Sin usuario prueba mipanel@piston.local en el código. Verificación: 42 HTML, 61 enlaces únicos, 0 rotos.

## Vídeos de flujo real y paneles por plan (2026-11-28)
- Los vídeos ya no repiten solo el caso: muestran en orden entrenamiento con 3 preguntas en el simulador, descarga y vinculación con código/QR, entrada al panel del plan y cierre ilustrativo con transiciones suaves (xfade).
- Segmentos grabados con Playwright en scripts/grabar_videos_flujo.py; respuestas de ejemplo interceptadas, cursor visible y paneles con datos ilustrativos.
- Ensamblado en generar_videos_flujo.py: 24 vídeos por página + 3 vídeos /videos/panel-plan1..3.mp4 con sus posters.
- Landing añade sección "Qué incluye cada plan" con los 3 vídeos de panel; blogs actualizan los capítulos al nuevo orden.
- Verificación final: 42 HTML, 64 enlaces únicos, 0 rotos.

## Pilotos con contenido por rubro y voz (2026-11-28)
- Dos vídeos piloto regrabados: inmobiliarias y restaurantes, con negocio, 3 preguntas y panel distintos (plan 2 y plan 1 respectivamente). Ya no hablan de hospedaje ni repiten el mismo caso.
- Locución en español con voz Sabina (es-MX) generada en scripts/generar_locucion.ps1 y mezclada con música; ambos MP4 tienen pista AAC.
- Pendiente: validar estos dos antes de replicar el mismo enfoque a los 22 vídeos restantes.

## Carrusel de 7 flyers de difusión (2026-11-30)
- Generados localmente con HTML/Playwright en scripts/generar_flyers_carrusel.py; texto nítido y temática premium aprobada (verde esmeralda, humanoide, monitor oscuro y tres celulares con conversaciones).
- Archivos: /assets/flyers/flyer-01..07.png en la web y en portable; vista previa pública en /flyers-carrusel.
- Secuencia: 1 qué es, 2 problema, 3 tres pasos, 4 prueba gratis, 5 Black Friday, 6 niveles, 7 contacto.
- Enviar una pieza por día en Estados de WhatsApp y solo mensaje directo a quien responda.
- Los 7 PNG también se copiaron a C:\Users\USER\Desktop\HERRAMIENTAS DE IA\Proyectos\piston bot\campañas\friday.

## Costos y privacidad aclarados (2026-11-30)
- Landing y 24 blogs: primero cerebro en nube con suscripción mensual S/50 sin OCR y S/120 con OCR, servidor gestionado y seguro; después el mismo servicio en PC propia con privacidad máxima, S/1,999 pago único de implementación y consumo de IA/API aparte.
- Se eliminó la afirmación absoluta de “no se instala nada”: en nube no se instala en el celular, en PC propia sí hay instalación y configuración, y el cliente es el servidor.
- FAQ y JSON-LD actualizados; 45 HTML, 79 enlaces únicos, 0 rotos.

## Bot abierto, multilingüe y ofertas verificadas (2026-11-30)
- Revisado el chat de Suzhou Alpha Robotics: el bot respondía español a interlocutor inglés, forzaba guion Piston y ante "are you auto-reply" se silenciaba con alerta genérica.
- tools/update_bot_training.mjs reescrito: detecta idioma, razona sobre el historial real, atiende a empresas de terceros sin asumir compra, identidad transparente (ya no silencio) y precios vigentes; se regeneraron bot_state.json y bot_actions.json (54 acciones).
- Precios antiguos eliminados: S/299, S/750, S/1699, S/2499, founders. Ofertas vigentes: S/15, S/50, S/120, S/50 reportes, S/70 CRM, S/1,199 y S/1,999 locales.
- bridgeTest.js: alertHuman con firma única, fecha/hora, mensaje concreto y acción sugerida; umbral 1 minuto; sin avisos repetidos. Requiere reiniciar el puente para cargar el cambio.
- Verificado: "hello" -> saludo_en, "Are you auto-reply" -> identidad_bot_en, presentación de empresa y consultas libres pasan a IA abierta.

## Proveedores, entrenamiento con registro y precios ,90 (2026-12-01)
- Nuevo src/services/providerStore.js con hojas Proveedores y Productos en data/bridge/proveedores.xlsx; captura por IA desde mensajes de empresas y descarga en /admin/proveedores.
- Simulador reescrito: registro (correo+código) primero, creación de reglas con IA, prueba del bot con reglas inyectadas y guardado sin redirigir al panel; el enlace de acceso se entrega tras el pago. Worker añade /api/simulator/chat?mode=rules y guarda rules en KV.
- Precios terminados siempre en ,90 en web, blogs, flyers, bot y generador: S/14,90, S/49,90, S/119,90, S/69,90, S/1,199,90, S/1,999,90.
- Precios antiguos S/299, S/750, S/1,699 y S/2,499 restaurados tachados con descuentos -95%, -93%, -93% y -20%, promo de toda la semana para los 20 primeros.
- Worker sirve HTML con Cache-Control no-store para evitar contenido viejo en caché.
