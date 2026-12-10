# Auditoría del aplicativo Piston Bot

Fecha: 2026-12-10. Alcance: solo el aplicativo (`piston program`, worker en la nube e instalador EXE).
No se revisó la carpeta `skill y repos` (indicación expresa del usuario).

Método: auditoría de arquitectura por capas (12 capas de un sistema agente/LLM) con evidencia de
código y pruebas prácticas ejecutadas (sintaxis, unidades aisladas, puente en puerto aislado y
sondeos públicos en vivo). Lo que no se ejecutó se marca como teórico.

## Veredicto

La base funciona y las pruebas duras pasan (sintaxis completa, guardián de verdad, registro/
entrenamiento demo, descargas), pero **no está listo para abrir el panel admin al público sin
cerrar dos cosas**: el admin público estaba abierto sin clave (CRÍTICO, ya corregido en esta
auditoría) y el código de administración de motores sigue siendo el valor por defecto conocido
`piston2026` si no se fija el secreto en el worker (ALTO, pendiente de decisión del dueño).
Además los logs guardan texto de mensajes, lo que contradice la promesa pública de privacidad
local y debe redactarse.

## Hallazgos por severidad

### CRÍTICO — C-1: Panel admin público accesible sin clave (CORREGIDO hoy)
- Síntoma: cualquiera con la URL podía leer usuarios, ventas, consumo y registros de motores.
- Evidencia antes del arreglo: `GET /admin/sales/users`, `/admin/sales/overview` y
  `/admin/remote-motors` en `pistonquarks.store` respondían 200 sin credenciales (overview
  exponía hasta IDs de chats en `usage.jids`).
- Causa raíz: el guardián admin solo actuaba si `ADMIN_TOKEN` estaba configurado; en la
  configuración real no lo está, así que el worker proxificaba `/admin*` abierto.
- Arreglo aplicado: guardián fail-closed por host. Todo acceso `/admin/*` que no viene de
  `127.0.0.1/localhost` exige token (`X-Admin-Token` o `?token=`), aceptando `ADMIN_TOKEN` o
  `PANEL_CODE`; sin secretos configurados responde 503. El acceso local del EXE/panel no cambia.
- Prueba práctica después: local 200 sin clave; público 401 sin clave en las tres rutas;
  público 200 con clave; la página shell sigue cargando; descargas intactas.

### ALTO — H-1: Código de administración de motores por defecto conocido
- El worker protege `/api/license/create`, `/api/motor/list`, `/api/motor/update` y
  `/api/motor/command` comparando contra `env.REGISTRO_CODE || 'piston2026'` (worker.js:214,
  232, 317, 339, 368) y el puente usa el mismo respaldo para listar motores (bridgeTest.js:3584).
  Como no hay secreto `REGISTRO_CODE` en las variables del worker, el valor vigente es el
  conocido (verificado en vivo: la lista respondió con ese código).
- Riesgo: quien adivine/lea el código puede listar clientes (correo/número), cambiar planes o
  desactivar motores de clientes.
- Recomendación: fijar `REGISTRO_CODE` como secreto de Cloudflare con un valor nuevo, quitar el
  respaldo `|| 'piston2026'` (fail-closed 503) y poner el mismo valor en el `.env` del puente.

### ALTO — H-2: Los logs guardan texto de los mensajes
- `webhook_received` registra el texto completo del mensaje (bridgeTest.js:1915) y hay
  `console.log('Mensaje:', msgText)` (1912); unos diez eventos más guardan recortes de 120–500
  caracteres, incluidas alertas de identidad con el texto del cliente.
- Esto contradice la promesa pública («no vemos tus conversaciones», modo local) y la regla de
  la casa de no almacenar contenido para métricas (las métricas sí cumplen: solo conteos).
- Recomendación: redactar en logs (longitud + hash corto), dejar el texto solo donde sea
  operativo y local (p. ej. alerta de identidad), con retención corta declarada.

### ALTO — H-3: Licencia local falsificable y fail-open sin licencia
- Sin `license.json`, el estado es `enforced:false, active:true`: borrar el archivo deja el
  motor libre en la PC del cliente (el registro remoto igual se envía).
- La activación local (trial/instalador) es JSON sin firma: el cliente puede editar el
  vencimiento. Sí hay verificación PB1 con HMAC cuando se aplica token
  (`licenseService.verifyLicense`), y el webhook sí bloquea respuestas si la licencia está
  vencida y es exigible (bridgeTest.js:2154).
- Hoy se corrigió un caso: `deactivate()` escribía `disabled:true` pero `getStatus` lo ignoraba;
  ahora lo honra en ambas ramas.
- Recomendación: estado local firmado o latido del servidor con consecuencia (el sondeo remoto
  ya existe: usar su respuesta para bloquear), y tratar «sin licencia» como inactivo tras la
  primera activación registrada.

### MEDIO — M-1: Monolitos
- `bridgeTest.js`: 3,635 líneas / 237 KB con servidor, webhook, IA, pagos, ventas, licencias,
  descargas y sondeo remoto. `panel.html`: 1,134 líneas con JS embebido.
- Evidencia práctica del costo: un `q.get` sin `.searchParams` en demo/login tumbó el proceso
  completo (corregido en el acto). Cada cambio en el monolito arriesga rutas vecinas.
- Recomendación: partir por dominios (rutas públicas/demo, admin, webhook/IA, pagos) manteniendo
  los servicios ya separados; panel con JS en archivo aparte.

### MEDIO — M-2: Precisión de contadores
- El reintento único de IA (429/5xx/vacío) sobrescribe `usageInfo`: si el segundo intento sale
  bien, los tokens del primero se pierden. Con Ollama local no hay usage y se estima (~4
  caracteres/token), aproximado por diseño.
- `recordOutbound` solo se llama desde el envío de texto: los conteos remotos de imagen, audio,
  video y documento quedan siempre en 0 aunque se envíen otros tipos por otras rutas.
- Recomendación: acumular usage entre intentos y contar outbound en cada envío real con su tipo.

### MEDIO — M-3: Persistencia y memoria de trabajo
- `salesStore` reescribe el JSON completo en cada mensaje IA y en cada envío (atomic rename,
  bien), pero es O(n) por evento y dos procesos sobre el mismo directorio se pisan.
- La memoria de conversación del bot (historial por chat) vivía solo en RAM: 12 turnos por chat
  en memoria; al reiniciar se perdía el hilo inmediato (el perfil de contacto sí persiste).
  **Corregido 2026-12-10:** se persiste en `conversation_memory.json` local por chat
  (máx. 200 chats, escritura atómica con debounce) y se recarga al arrancar; verificado en
  E2E aislado (semilla 2 turnos → turno → reinicio → turno = 6, sin perder el hilo).
- Recomendación: escritura con debounce/lote para contadores y persistir el último hilo por chat.

### MEDIO — M-4: Disponibilidad y límites del plan gratuito
- Descargas EXE, registro demo y paneles dinámicos dependen de la PC encendida + túnel. Los
  assets estáticos siguen, pero `/descargar-plan*` y `/api/demo/*` caen si el puente está apagado.
- El 2026-12-10 el worker devolvió `KV put() limit exceeded` en vivo: el sondeo cada minuto
  agotaba el cupo diario gratuito. Mitigado con throttle (registro 15 min, consumo 5 min solo si
  cambió), pero con decenas de clientes el KV gratuito no alcanza: planear KV pagado o Durable
  Objects para el registro de motores.

### MEDIO — M-5: Render de conversaciones del panel (teórico, confianza 0.6)
- `renderMessages` (panel.html:598) y `summarizeChats` (bridgeTest.js:623) trabajan sobre
  eventos globales con mapeos conocidos como frágiles (tipos, `fromMe`, LID→número real).
  No se re-verificó con WhatsApp real en esta auditoría (no se tocó la sesión OpenWA).
- Recomendación: modelo de eventos por `waMessageId` + dirección + estado de envío, como ya
  se diagnosticó antes; es la deuda visible más importante del panel.

### MEDIO — M-6: Capa de prompt (1) y respuesta (9)
- Cada llamada concatena prompt del negocio + directivas + companyFacts + sobreescritura de
  identidad: contexto duplicado (capas 1 y 5) y una contradicción interna («no dices que eres
  IA» junto a «nunca mientes»). La pregunta de identidad sí está resuelta en código (silencio
  al contacto + alerta), que es la parte correcta.
- `truthGuard.safe()` reemplaza la respuesta COMPLETA por un fallback genérico si detecta un
  monto o promesa no confirmados. Probado: es seguro (precio inventado S/999 y «te garantizo»
  quedan bloqueados; precio real S/300 pasa), pero es burdo: pierde el resto de la respuesta.

### BAJO — L-1 a L-3
- L-1: el repositorio del motor es PÚBLICO (verificado con `gh`): el instalador clona sin
  credenciales en PCs de clientes (funciona), pero todo el código es visible. El `.env` sí está
  fuera de git (`.gitignore` + no trackeado, verificado). Nunca poner secretos en el repo.
- L-2: el instalador descarga Node/Git/Docker por internet si faltan (no es offline) y no tiene
  icono propio (electron-builder usa el genérico).
- L-3: doble almacén de entrenamiento en la demo: KV del worker (`/api/simulator/save`, legado)
  y `demo_trainings.json` del panel (actual). Unificar en el del panel y retirar el legado.

## Mapa de capas (teórico) con veredicto

| # | Capa | Veredicto | Nota |
|---|------|-----------|------|
| 1 | Prompt de sistema | Medio | Bloat por concatenación; contradicción de identidad mitigada por código |
| 2 | Historial de sesión | Medio | Solo RAM, 12 turnos/chat; no persiste entre reinicios |
| 3 | Memoria larga | Medio | Perfil por contacto persiste y alimenta el guardián; sin mezcla entre chats (clave por chat) |
| 4 | Destilación | Bajo | Sin capa automática; directivas/árboles manuales |
| 5 | Recall activo | Medio | Prompt + historial + directivas + facts se repiten en cada llamada |
| 6 | Selección de herramientas | OK | Acciones por keywords en código, no tool-calling del modelo: disciplina por código |
| 7 | Ejecución | Medio | OpenWA con timeouts y conteo solo si el envío sale bien; tipos de medio sin contar |
| 8 | Interpretación | Medio | 1 reintento explícito ante 429/5xx/vacío; el usage del primer intento se pierde |
| 9 | Moldeado de respuesta | Medio | truthGuard seguro pero reemplaza todo el mensaje ante un monto dudoso |
| 10 | Render/transporte | Alto→corregido | Admin público abierto (C-1) cerrado hoy; renderer de chats pendiente (M-5) |
| 11 | Reparaciones ocultas | Bajo | No hay segundo pase LLM oculto; reintento y guardián son explícitos en código |
| 12 | Persistencia | Alto | Logs con texto de mensajes (H-2); contadores solo-metadatos cumplen |

## Pruebas prácticas ejecutadas

| Prueba | Resultado |
|--------|-----------|
| Sintaxis: 23 servicios JS, worker (.mjs), JS embebido del panel, instalador (main/preload/trainingImport/build) | PASS en todo |
| truthGuard (unidad): precio real S/300 pasa; S/999 inventado bloquea (riesgo 60); «te garantizo» bloquea; saludo pasa | PASS |
| Demo en puente aislado (puerto 2014, datos temporales): registro, guardar entrenamiento, cargar por número, código malo 403, datos malos 400 | PASS (2 corridas) |
| Importador JSON del EXE (módulo aislado): 5 directivas, 3 productos, 1 árbol; reimportar suma 0; respaldos creados | PASS |
| Panel admin público antes del arreglo (sonda en vivo): 200 sin clave en users/overview/remote-motors | FALLA CONFIRMADA (C-1) |
| Panel admin público después: 401 sin clave, 200 con clave, local 127 sin cambios, shell pública 200, descarga EXE 200 MZ | PASS |
| Descargas /descargar-plan1..3 y demos /demo-plan1..3 en vivo tras recompilar | PASS (tamaños 76,117,645 / 76,117,688 / 76,117,651) |
| Visibilidad del repo del motor (`gh repo view`) | PUBLIC (el clon del cliente funciona sin credenciales) |
| `.env` fuera de git (`.gitignore` + `ls-files`) | PASS |

No cubierto en esta auditoría: envío real por WhatsApp (no se tocó la sesión OpenWA), instalación
en PC limpia sin internet, y carga concurrente. Quedan como pruebas pendientes recomendadas.

## Plan de corrección ordenado (código primero)

1. **H-1 (esta semana):** secreto `REGISTRO_CODE` real en el worker + quitar el respaldo
   `piston2026` de worker y puente (fail-closed). Es el siguiente hueco público.
2. **H-2:** redactar logs (longitud/hash), conservar texto solo en alertas locales con retención.
3. **H-3:** consecuencia al latido remoto y «sin licencia» inactivo tras primera activación.
4. **M-5:** reconstruir el modelo de eventos del panel (id de mensaje + dirección + estado).
5. **M-2/M-3:** acumular usage en reintentos, contar todos los tipos de envío, persistir hilos
   y escribir contadores con lote.
6. **M-1/M-4:** partir el monolito por dominios; plan de capacidad KV (pagado o DO) antes de
   crecer clientes; servir descargas desde almacenamiento de objetos cuando se pueda.
7. **M-6/L-3:** recortar duplicación de prompt, suavizar el fallback del guardián por oración,
   y retirar el almacén KV legado de la demo.

## Arreglos ya aplicados en esta auditoría

- C-1: guardián fail-closed del admin público por host (local intacto).
- H-3 parcial: `getStatus` ahora honra `disabled` (desactivar desde el panel sí bloquea).
- Ambos verificados en vivo (401/200 según clave) y con sintaxis en verde.
