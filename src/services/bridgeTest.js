const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const paymentVerifier = require('./paymentVerifier');
const conversationGate = require('./conversationGate');
const pricing = require('./pricing');
const { SalesStore, normEmail } = require('./salesStore');
const { ProofStore } = require('./proofStore');
const { ClientSecurity } = require('./clientSecurity');
const clientLaunchers = require('./clientLaunchers');
const { OcrTrigger } = require('./ocrTrigger');
const { transcribeAudio } = require('./voiceTranscriber');
const logicTrees = require('./logicTrees');
const ProviderStore = require('./providerStore');

const PORT = parseInt(process.env.PORT || '2013', 10);
const ADMIN_BIND = process.env.ADMIN_BIND || '127.0.0.1';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const OLLAMA_URL = 'http://localhost:11434/api/generate';
const OPENWA_URL = 'http://127.0.0.1:2785';
// API key del cliente Open-WA (usada en send-text y para descargar medios)
let OPENWA_API_KEY = process.env.OPENWA_API_KEY || '';
if (!OPENWA_API_KEY) {
    for (const kf of ['C:\\Users\\USER\\openwa-data\\.api-key', path.join(os.homedir(), 'openwa-data', '.api-key')]) {
        try { const v = fs.readFileSync(kf, 'utf8').trim(); if (v) { OPENWA_API_KEY = v; break; } } catch (e) {}
    }
}
const DATA_DIR = process.env.SESSION_DATA_DIR ? path.resolve(process.env.SESSION_DATA_DIR) : path.join(__dirname, '..');
const SESSION_NAME = process.env.SESSION_NAME || 'Principal';
const SESSION_SLUG = process.env.SESSION_SLUG || 'principal';
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
const salesStore = new SalesStore(DATA_DIR);
const proofStore = new ProofStore(DATA_DIR);
const CLIENTS_ROOT = clientLaunchers.CLIENTS_ROOT;
const clientSecurity = new ClientSecurity(DATA_DIR, CLIENTS_ROOT);
const ocrTrigger = new OcrTrigger();
const OCR_SCANS_FILE = path.join(DATA_DIR, 'ocr_scans.jsonl');
const OTRO_DESTINO_CONFIG_FILE = path.join(__dirname, '..', 'otro_destino_config.json');
function readOtroDestinoConfig() { try { return JSON.parse(fs.readFileSync(OTRO_DESTINO_CONFIG_FILE, 'utf8')); } catch (e) { return { enabled: false }; } }
const WHATSAPP_PAYMENTS_FILE = path.join(DATA_DIR, 'whatsapp_payments.jsonl');
const SUPERVISOR_JID = '51928059006@c.us';
const supervisorAlertAt = new Map();
const polledImageIds = new Set();
const autoProcessedImageIds = new Set();
const POLL_IMAGES_MS = parseInt(process.env.POLL_IMAGES_MS || '8000', 10);
clientLaunchers.ensureExportScript();
const USAGE_TENANT = process.env.USAGE_TENANT_ID || SESSION_SLUG || 'principal';
const PAYMENTS_FILE = path.join(DATA_DIR, 'payments.jsonl');
const MEDIA_TMP_DIR = path.join(DATA_DIR, 'payments');
const DEFAULT_MODEL = 'qwen2.5-coder:3b'; // Modelo local (Ollama) o remoto (OpenRouter) segun BOT_PROVIDER
const DEFAULT_PROVIDER = 'ollama'; // 'ollama' | 'openrouter'
let BOT_PROVIDER = DEFAULT_PROVIDER;
let BOT_MODEL = DEFAULT_MODEL;
// System prompt del asistente Piston Quarks (Gema 4 - IngenierÃ­a Conversacional)
// OPTIMIZADO con metodologÃ­a Prompt Master (github.com/nidhinjs/prompt-master) para Qwen2.5 via Ollama
const DEFAULT_SYSTEM_PROMPT = [
  'Eres Pistón Bot, asistente de IA de Piston Quarks (Huánuco/Lima, Perú).',
  'Detecta el idioma del interlocutor y responde en ese idioma, con frases cortas de WhatsApp.'
].join('\n');
let SYSTEM_PROMPT = DEFAULT_SYSTEM_PROMPT;

// Estado editable del bot (palabras/frases de activaciÃ³n + prompt de entrenamiento)
const DEFAULT_KEYWORDS = ['precio', 'catÃ¡logo', 'catalogo', 'planes', 'servicios', 'hola', 'informaciÃ³n', 'informacion'];
let BOT_STATE_KEYWORDS = [...DEFAULT_KEYWORDS];
const BOT_STATE_FILE = path.join(DATA_DIR, 'bot_state.json');
const ACTIONS_FILE = path.join(DATA_DIR, 'bot_actions.json');
const DIRECTIVES_FILE = path.join(DATA_DIR, 'bot_directives.json');
const LOG_FILE = path.join(DATA_DIR, 'bot_events.log');
// Operadores de pagos autorizados (OCR): por defecto el numero de soporte principal.
// Editable desde el panel admin (/admin/state, campo paymentOperators).
const DEFAULT_PAYMENT_OPERATORS = []; // fail-closed: ningun numero autorizado por defecto; agregar desde /admin
let PAYMENT_OPERATORS = [...DEFAULT_PAYMENT_OPERATORS];
let BOT_ACTIONS = [];
let BOT_DIRECTIVES = [];
let LAST_SESSION_ID = process.env.OPENWA_SESSION || 'b1ff3640-6e6e-44bb-a601-42d5c605ceea';

function readBody(req, limitBytes) {
    const max = limitBytes || 16 * 1024 * 1024;
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', c => {
            size += c.length;
            if (size > max) { reject(new Error('body_too_large')); return; }
            chunks.push(c);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function sendJson(res, code, obj) {
    res.writeHead(code, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Token',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS'
    });
    res.end(JSON.stringify(obj));
}

function planExpiry(planId) {
    const p = pricing.PLANS[String(planId || '')];
    const months = p ? p.durationMonths : 1;
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    return d.toISOString();
}

function logEvent(level, msg, data) {
    try {
        const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...(data || {}) }) + '\n';
        fs.appendFileSync(LOG_FILE, line, 'utf8');
    } catch (e) { /* ignore log errors */ }
}

function loadBotState() {
    try {
        const raw = fs.readFileSync(BOT_STATE_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.keywords) && parsed.keywords.every(k => typeof k === 'string') && typeof parsed.prompt === 'string') {
            BOT_STATE_KEYWORDS = parsed.keywords.map(k => k.trim().toLowerCase()).filter(k => k.length > 0);
            SYSTEM_PROMPT = parsed.prompt;
        }
        if (typeof parsed.provider === 'string' && parsed.provider) BOT_PROVIDER = parsed.provider;
        if (typeof parsed.model === 'string' && parsed.model) BOT_MODEL = parsed.model;
        if (Array.isArray(parsed.paymentOperators) && parsed.paymentOperators.every(k => typeof k === 'string') && parsed.paymentOperators.length) {
            PAYMENT_OPERATORS = parsed.paymentOperators.map(s => String(s).trim()).filter(Boolean);
        }
    } catch (e) { /* sin archivo -> defaults */ }
    return { keywords: [...BOT_STATE_KEYWORDS], prompt: SYSTEM_PROMPT, provider: BOT_PROVIDER, model: BOT_MODEL, paymentOperators: [...PAYMENT_OPERATORS] };
}

function saveBotState(next) {
    if (Array.isArray(next.keywords)) BOT_STATE_KEYWORDS = next.keywords.map(k => k.trim().toLowerCase()).filter(k => k.length > 0);
    if (typeof next.prompt === 'string') SYSTEM_PROMPT = next.prompt;
    if (typeof next.provider === 'string') BOT_PROVIDER = next.provider;
    if (typeof next.model === 'string') BOT_MODEL = next.model;
    if (Array.isArray(next.paymentOperators) && next.paymentOperators.length) PAYMENT_OPERATORS = next.paymentOperators.map(s => String(s).trim()).filter(Boolean);
    fs.writeFileSync(BOT_STATE_FILE, JSON.stringify({ keywords: BOT_STATE_KEYWORDS, prompt: SYSTEM_PROMPT, provider: BOT_PROVIDER, model: BOT_MODEL, paymentOperators: PAYMENT_OPERATORS }, null, 2));
}

function getBotState() {
    return { keywords: [...BOT_STATE_KEYWORDS], prompt: SYSTEM_PROMPT, provider: BOT_PROVIDER, model: BOT_MODEL, paymentOperators: [...PAYMENT_OPERATORS] };
}

// Operador de pagos autorizado (OCR). SOLO la lista paymentOperators (configurable en /admin).
// fail-closed: con lista vacia nadie puede verificar pagos hasta agregar numeros propios.
function isPaymentOperator(...ids) {
    for (const raw of ids) {
        const s = String(raw || '');
        if (!s) continue;
        const digits = s.replace(/\D/g, '');
        for (const op of PAYMENT_OPERATORS) {
            const od = String(op || '').replace(/\D/g, '');
            if (od && (digits.includes(od) || s.includes(op))) return true;
        }
    }
    return false;
}

// --- Pagos por OCR (Tesseract local + IA) ---
const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

// Descarga el media adjunto de un mensaje (imagen) desde Open-WA. Devuelve Buffer o null.
function isImagePayload(payload) {
    const p = payload || {};
    const typo = String(p.type || (p._data && p._data.type) || (p.media && p.media.mimetype) || '').toLowerCase();
    const mime = String((p.media && p.media.mimetype) || p.mimetype || (p._data && p._data.mimetype) || '').toLowerCase();
    return typo === 'image' || typo === 'photo' || /image/.test(typo) || /image/.test(mime) || !!(p.hasMedia && /image|photo|media/.test(typo + ' ' + mime));
}

function downloadMediaBuffer(sessionId, chatId, messageId) {
    return new Promise((resolve) => {
        const target = `${OPENWA_URL}/api/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(chatId)}/${encodeURIComponent(messageId)}/media`;
        const chunks = [];
        const req = http.request(target, {
            method: 'GET',
            headers: { 'X-API-Key': OPENWA_API_KEY }
        }, (res) => {
            if (res.statusCode !== 200) {
                let b = '';
                res.on('data', (c) => b += c);
                res.on('end', () => { logEvent('warn', 'payment_media_http_' + res.statusCode, { sessionId, chatId, messageId, body: String(b).slice(0, 300) }); resolve(null); });
                return;
            }
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
        });
        req.on('error', (e) => { logEvent('error', 'payment_media_req_error', { sessionId, error: e.message }); resolve(null); });
        req.setTimeout(30000, () => { req.destroy(); logEvent('error', 'payment_media_timeout', { sessionId, chatId, messageId }); resolve(null); });
        req.end();
    });
}

// Verificacion de consistencia IA (OpenRouter / ernies). Un intento; el wrapper reintenta una vez.
function _aiVerifyOnce(ocrText, parsed) {
    if (!process.env.OPENROUTER_API_KEY) return Promise.resolve('');
    const body = JSON.stringify({
        model: BOT_PROVIDER === 'openrouter' ? BOT_MODEL : 'baidu/ernie-5.5-flash-preview:free',
        messages: [
            { role: 'system', content: 'Eres verificador de comprobantes (Yape/Plin/transferencia bancaria) para Piston Quarks. Analiza el OCR y los datos extraídos. Identifica si es posible: aplicación/banco, de quién es/remitente, para quién/destinatario, monto, número de operación, fecha/hora y celular/cuenta. Responde SOLO: "VÁLIDO" o "SOSPECHOSO" seguido de una frase corta que mencione los datos clave detectados o faltantes/inconsistentes. No pienses en voz alta.' },
            { role: 'user', content: 'Hoy es ' + new Date().toLocaleDateString('es-PE') + '. Texto OCR del comprobante:\n"""\n' + String(ocrText || '').slice(0, 1800) + '\n"""\nDatos extraídos: ' + JSON.stringify({ app: parsed.app, method: parsed.method, amount: parsed.amount, currency: parsed.currency, reference: parsed.reference, date: parsed.date, time: parsed.time, sender: parsed.sender, receiver: parsed.receiver, phone: parsed.phone, account: parsed.account, successMarkers: parsed.successMarkers }) + '\nVeredicto:' }
        ],
        stream: false,
        max_tokens: 700
    });
    return new Promise((resolve) => {
        const req = https.request(OPENROUTER_ENDPOINT, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + process.env.OPENROUTER_API_KEY,
                'HTTP-Referer': 'https://pistonquarks.store',
                'X-Title': 'Piston Quarks Bot'
            }
        }, (res) => {
            let b = '';
            res.on('data', (c) => b += c);
            res.on('end', () => {
                try {
                    const p = JSON.parse(b);
                    if (p && p.error) { logEvent('error', 'payment_ai_error', { error: JSON.stringify(p.error).slice(0, 300) }); resolve(''); return; }
                    const msg = p && p.choices && p.choices[0] && p.choices[0].message;
                    const raw = (msg && (msg.content || msg.reasoning || msg.reasoning_content || '')) || '';
                    const m2 = String(raw).match(/(V[ÃA]LIDO(?:A)?|SOSPECHOSO)\b[^\n\r]{0,180}/i);
                    const verdict = m2 ? m2[0].trim().replace(/\s+/g, ' ') : (String(raw).trim().length <= 120 && !/thinking|need answer|razon/i.test(raw) ? String(raw).trim() : '');
                    resolve(verdict);
                } catch (e) { logEvent('error', 'payment_ai_parse_error', { error: e.message, raw: String(b).slice(0, 300) }); resolve(''); }
            });
        });
        req.on('error', (e) => { logEvent('error', 'payment_ai_req_error', { error: e.message }); resolve(''); });
        req.setTimeout(25000, () => { req.destroy(); logEvent('error', 'payment_ai_timeout', {}); resolve(''); });
        req.write(body);
        req.end();
    });
}

// Wrapper: 1 reintento si el pool gratis responde vacio/429 (free tier inestable)
async function aiVerifyReceipt(ocrText, parsed) {
    let v = await _aiVerifyOnce(ocrText, parsed);
    if (!v) { await new Promise(r => setTimeout(r, 1500)); v = await _aiVerifyOnce(ocrText, parsed); }
    return v;
}

// Registro local de pagos verificados/rechazados (payments.jsonl)
function savePaymentRecord(rec) {
    try { fs.appendFileSync(PAYMENTS_FILE, JSON.stringify(rec) + '\n', 'utf8'); } catch (e) { /* ignore */ }
}

// Maneja mensajes con imagen: descarga -> OCR -> parseo -> IA -> responde + registra
async function handlePaymentImage(sessionId, remoteJid, altIds, payload, opts = {}) {
    const forceOcr = !!opts.forceOcr;
    const scanMode = !!opts.scanMode;
    // Shape real de Open-WA (message.received): { id, type:'image', chatId, from, mimetype: media.mimetype, media:{mimetype, data, omitted} }
    const messageId = String(payload?.id || payload?.messageId || payload?.key?.id || payload?._data?.id || payload?._data?.id?._serialized || '').trim();
    const chatId = String(payload?.chatId || payload?.from || remoteJid || 'unknown');
    const typo = String(payload?.type || payload?._data?.type || payload?.media?.mimetype || '').toLowerCase();
    const mediaInfo = (payload && payload.media) || payload?._data?.media || null;
    const mime = String((mediaInfo && mediaInfo.mimetype) || payload?.mimetype || payload?._data?.mimetype || '').toLowerCase();
    const isImage = isImagePayload(payload);
    if (!isImage) { logEvent('info', 'payment_skip_non_image', { sessionId, from: remoteJid, type: typo, mime }); return; }
    if (!messageId) { logEvent('warn', 'payment_missing_messageid', { sessionId, from: remoteJid, keys: Object.keys(payload || {}).slice(0, 10) }); return; }

    if (!forceOcr && !isPaymentOperator(...altIds)) {
        logEvent('info', 'payment_ignored_unauthorized', { sessionId, from: remoteJid });
        await sendToWhatsApp(sessionId, remoteJid, 'Solo el equipo autorizado de Piston Quarks puede verificar comprobantes de pago. Para consultas, escríbenos.');
        return;
    }
    if (forceOcr) logEvent('info', 'ocr_trigger_image_accepted', { sessionId, from: remoteJid, scanMode, altIds: altIds.filter(Boolean).slice(0, 6) });

    logEvent('info', 'payment_image_received', { sessionId, from: remoteJid, messageId, type: typo || null, chatId });

    // Prioridad: media embebido en el webhook (base64); si viene omitido/ausente, descargar por API
    let media = null;
    const embedded = mediaInfo && typeof mediaInfo.data === 'string' && mediaInfo.data.length > 0;
    if (embedded) {
        try { media = Buffer.from(mediaInfo.data, 'base64'); logEvent('info', 'payment_media_embedded', { sessionId, sizeBytes: media.length }); }
        catch (e) { logEvent('error', 'payment_media_b64_error', { error: e.message }); }
    }
    if (!media) media = await downloadMediaBuffer(sessionId, chatId, messageId);
    if (!media) {
        await sendToWhatsApp(sessionId, remoteJid, 'No pude descargar la imagen del comprobante. Verifica que llegÃ³ como imagen y reenvÃ­ala.');
        return;
    }

    try { fs.mkdirSync(MEDIA_TMP_DIR, { recursive: true }); } catch (e) { /* ignore */ }
    const tmpName = 'payment_' + Date.now() + '_' + String(messageId).replace(/[^A-Za-z0-9_-]/g, '') + '.bin';
    const tmpPath = path.join(MEDIA_TMP_DIR, tmpName);
    try { fs.writeFileSync(tmpPath, media); } catch (e) { logEvent('error', 'payment_tmp_write_error', { error: e.message }); }

    const ext = (mime.includes('png')) ? '.png' : (mime.includes('webp') ? '.webp' : (mime.includes('tif') ? '.tif' : '.jpg'));
    const finalPath = tmpPath.replace(path.extname(tmpName), ext);
    try {
        if (path.normalize(finalPath) !== path.normalize(tmpPath)) {
            try { fs.renameSync(tmpPath, finalPath); }
            catch (e) { fs.copyFileSync(tmpPath, finalPath); }
        }
    } catch (e) { logEvent('error', 'payment_rename_error', { error: e.message }); return; }

    let ocr = '';
    try {
        ocr = await paymentVerifier.ocrImage(finalPath, 'spa+eng');
        logEvent('info', 'payment_ocr_done', { sessionId, messageId, chars: ocr.length });
    } catch (e) { logEvent('error', 'payment_ocr_error', { error: e.message }); }

    const parsed = paymentVerifier.parseReceipt(ocr);
    const consistency = paymentVerifier.verifyReceiptConsistency(parsed);
    const aiVerdict = opts.decisionMode ? '' : await aiVerifyReceipt(ocr, parsed);
    const reply = scanMode ? ocrTrigger.buildReply(parsed, consistency) : paymentVerifier.buildReceiptReply(parsed, consistency, aiVerdict || null);

    const status = consistency.ok ? 'verificado' : 'revision';
    const record = {
        ts: new Date().toISOString(),
        from: remoteJid,
        messageId,
        status,
        app: parsed.app || null,
        method: parsed.method || null,
        amount: parsed.amount,
        currency: parsed.currency || null,
        reference: parsed.reference || null,
        date: parsed.date || null,
        time: parsed.time || null,
        sender: parsed.sender || null,
        receiver: parsed.receiver || null,
        phone: parsed.phone || null,
        account: parsed.account || null,
        note: parsed.note || null,
        consistencyScore: consistency.score,
        consistencyReasons: consistency.reasons,
        aiVerdict,
        imagePath: finalPath,
        rawText: String(ocr || '').slice(0, 2000)
    };
    if (scanMode) {
        try { fs.appendFileSync(OCR_SCANS_FILE, JSON.stringify({ ...record, mode: 'ocr_trigger' }) + '\n', 'utf8'); logEvent('info', 'ocr_scan_recorded', { from: remoteJid, amount: record.amount, app: record.app }); } catch (e) { logEvent('error', 'ocr_scan_record_error', { error: e.message }); }
    } else {
        savePaymentRecord(record);
    }
    logEvent('info', status === 'verificado' ? 'payment_verified' : 'payment_needs_review', { sessionId, from: remoteJid, messageId, amount: parsed.amount, method: parsed.method, score: consistency.score });

    if (process.env.PAYMENTS_DRY_RUN === '1') {
        logEvent('info', 'payment_dry_run_reply', { sessionId, from: remoteJid, reply });
        try { fs.unlinkSync(finalPath); } catch (e) { /* ignore */ }
        return;
    }
    if (opts.decisionMode) {
        // El aviso final lo envía finalizeWhatsappPayment; conservamos la imagen como evidencia.
        logEvent('info', 'ocr_decision_mode_result', { sessionId, messageId, amount: parsed.amount, app: parsed.app });
        return { parsed, consistency, record, ocr };
    }
    await sendToWhatsApp(sessionId, remoteJid, reply);
    try { fs.unlinkSync(finalPath); } catch (e) { /* conservar copia si falla el borrado */ }
    return { parsed, consistency, record, ocr };
}

// Cargar estado persistido (keywords + prompt + provider/model) al arrancar el puente
loadBotState();

// Cargar manual de acciones (respuestas predefinidas por intento)
function loadBotActions() {
    try {
        const raw = fs.readFileSync(ACTIONS_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.actions)) BOT_ACTIONS = parsed.actions;
    } catch (e) { /* sin archivo -> sin acciones predefinidas */ }
}
loadBotActions();

// Directivas de comunicacion/aprendizaje (agregadas por apoyo principal)
function loadDirectives() {
    try {
        const raw = fs.readFileSync(DIRECTIVES_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.directives)) BOT_DIRECTIVES = parsed.directives.filter(d => d && typeof d.text === 'string' && d.text.trim());
    } catch (e) { BOT_DIRECTIVES = []; }
    return BOT_DIRECTIVES;
}
function saveDirectives() {
    fs.writeFileSync(DIRECTIVES_FILE, JSON.stringify({ directives: BOT_DIRECTIVES }, null, 2), 'utf8');
}
function getDirectivesPromptText() {
    if (!BOT_DIRECTIVES.length) return '';
    const lines = BOT_DIRECTIVES.map((d, i) => `${i + 1}. ${d.text}`).join('\n');
    return '\n\nDIRECTIVAS DE COMUNICACION Y MEJORA (definidas por apoyo principal, aplicar en respuestas cuando corresponda, sin salir del alcance):\n' + lines;
}
function addDirective(text) {
    const t = String(text || '').trim();
    if (!t) return null;
    BOT_DIRECTIVES.push({ text: t, addedAt: new Date().toISOString(), from: 'support' });
    saveDirectives();
    return t;
}
function clearDirectives() {
    BOT_DIRECTIVES = [];
    saveDirectives();
}
loadDirectives();

// Numero de apoyo principal (interno): responde a todo desde este numero, con conocimiento completo del ecosistema
const SUPPORT_NUMBER_DIGITS = '51928059006';
const SUPPORT_NUMBER_LOCAL = '928059006';
// LIDs/IDs conocidos del numero de apoyo (WhatsApp multi-device puede enviar @lid en vez de @c.us)
const SUPPORT_KNOWN_IDS = ['173929649971325']; // soporte principal observado en logs
// (Operadores de pagos: definido arriba junto con la inicializacion de estado)
function isSupportNumber(...ids) {
    for (const raw of ids) {
        const s = String(raw || '');
        const digits = s.replace(/\D/g, '');
        if (!digits) continue;
        if (digits.includes(SUPPORT_NUMBER_DIGITS) || digits.includes(SUPPORT_NUMBER_LOCAL)) return true;
        for (const kid of SUPPORT_KNOWN_IDS) {
            if (s.includes(kid) || digits.includes(kid)) return true;
        }
    }
    return false;
}

// Buscar una accion predefinida cuyo trigger matchee el mensaje entrante (prefiere match mas especifico/largo)
function findAction(text) {
    const lowerMsg = (text || '').toLowerCase();
    let best = null;
    let bestLen = -1;
    for (const action of BOT_ACTIONS) {
        const triggers = action.triggers || [];
        for (const t of triggers) {
            const tl = (t || '').toLowerCase();
            if (tl && lowerMsg.includes(tl)) {
                if (tl.length > bestLen) {
                    best = action;
                    bestLen = tl.length;
                }
            }
        }
    }
    return best;
}

// Extrae campos del mensaje enviado por la Calculadora ROI (Huanuco)
function parseHuanucoCalculator(text) {
    const t = text || '';
    const get = (labelRe) => {
        const m = t.match(labelRe);
        return m ? m[1].trim().replace(/^\*+|\*+$/g, '').trim() : '';
    };
    const isCalc = /calculadora\s+de\s+pist/i.test(t) || /p[eÃ©.]rdida\s+mensual\s+total\s+estimada/i.test(t) || /plan\s+sugerido/i.test(t);
    if (!isCalc) return null;
    const negocio = get(/\*?Negocio\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const sector = get(/\*?Sector\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const problemas = get(/\*?Problemas\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const ticket = get(/\*?Ticket\s*Promedio\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const clientes = get(/\*?Clientes\s*Perdidos\s*al\s*Mes\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const fuga = get(/\*?Fuga\s*de\s*Inventario\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const horas = get(/\*?Horas\s*Perdidas\s*al\s*Mes\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const perdida = get(/\*?P[eÃ©.\uFFFD]rdida\s*mensual\s+total\s+estimada\*?\s*[:\-]?\s*([^\n\r]+)/i) || get(/P[eÃ©.\uFFFD]?rdida\s*mensual\s+total\s+estimada\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const plan = get(/\*?Plan\s*Sugerido\*?\s*[:\-]?\s*([^\n\r]+)/i);
    const nombreM = t.match(/Mi\s+nombre\s+es\s+([^,\n\r\.]+)/i);
    const nombre = nombreM ? nombreM[1].trim() : '';
    return { negocio, sector, problemas, ticket, clientes, fuga, horas, perdida, plan, nombre, raw: t };
}

function buildHuanucoCalculatorResponse(data) {
    const nombre = data.nombre || 'hola';
    const negocio = data.negocio && data.negocio !== 'No indicado' ? data.negocio : 'tu negocio';
    const sector = data.sector && data.sector !== 'No indicado' ? data.sector : 'tu sector';
    const perdida = data.perdida || 'la estimada';
    const plan = data.plan || 'el plan sugerido';
    const planLower = (plan || '').toLowerCase();
    let solucion = 'SEO local/Google Maps, web o catalogo y automatizacion por WhatsApp para recuperar clientes';
    if (planLower.includes('enterprise')) solucion = 'estrategia integral: posicionamiento, captacion multicanal y automatizacion (WhatsApp/web) para escalar ventas';
    else if (planLower.includes('pro')) solucion = 'Google Maps optimizado, campanas locales y automatizacion WhatsApp para captar leads rapido';
    else if (planLower.includes('basic')) solucion = 'SEO local y automatizacion basica para dejar de perder clientes y ordenar consultas';
    const problemas = data.problemas && data.problemas !== 'Ninguno indicado' ? ` Problemas: ${data.problemas}.` : '';
    return `Hola ${nombre}, recibi tu diagnostico de la calculadora para ${negocio} (${sector}). Perdida estimada ${perdida}, recomiendo ${plan} (ROI 150-200%, recuperas inversion con primeros clientes).${problemas} Te propongo ${solucion}. Coordinemos diagnostico/llamada con Rony: +51 930 640 071. Que dia te viene bien?`;
}

function isPagePayload(text) {
    const t = (text || '').toLowerCase();
    if (/calculadora\s+de\s+pist|p[eÃ©.\uFFFD]rdida\s+mensual\s+total\s+estimada|plan\s+sugerido/i.test(t)) return true;
    const hints = [
        'quiero una demo piston quarks', 'agendar una demo piston quarks', 'visite mi hotel',
        'demostracion 30 min del sistema came', 'cotizacion del sistema came', 'hola came',
        'quiero una web para mi negocio', 'quiero subtitular un video', 'prueba de un minuto de subtitulado',
        'cotizar marketing y video publicitario', 'quiero informacion de piston quarks', 'quiero informaciÃ³n de piston quarks',
        'solicitar demo', 'sistemca', 'agendar una demostracion'
    ];
    return hints.some(h => t.includes(h));
}

// Â¿El mensaje entrante cita/responda a un mensaje del bot? (el cliente lo estÃ¡ llamando)
function isQuotedToBot(payload) {
    if (!payload || typeof payload !== 'object') return false;
    const candidates = [
        payload.quotedMsg, payload.quoted, payload.quotedMessage,
        payload._data && payload._data.quotedMsg,
        payload._data && payload._data.quoted,
        payload.contextInfo, payload._data && payload._data.contextInfo
    ].filter(Boolean);
    for (const q of candidates) {
        if (q.fromMe === true) return true;
        const inner = q.quotedMessage || q.message || null;
        if (inner && inner.fromMe === true) return true;
        const author = String(q.participant || q.author || (inner && inner.participant) || '');
        const d = author.replace(/\D/g, '');
        if (d && d.includes('51930640071')) return true;
    }
    return false;
}

function readRecentEvents(limit = 200) {
    try {
        if (!fs.existsSync(LOG_FILE)) return [];
        const content = fs.readFileSync(LOG_FILE, 'utf8');
        const lines = content.split('\n').filter(Boolean);
        const slice = lines.slice(-Math.max(1, Math.min(limit, 1000)));
        const events = [];
        for (const line of slice) {
            try { events.push(JSON.parse(line)); } catch (e) { /* skip */ }
        }
        return events.reverse();
    } catch (e) {
        return [];
    }
}

function readChatState() {
    try {
        const chatFile = path.join(DATA_DIR, 'chat_state.json');
        if (!fs.existsSync(chatFile)) return {};
        const parsed = JSON.parse(fs.readFileSync(chatFile, 'utf8'));
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (e) {
        return {};
    }
}

function summarizeChats(limit = 80) {
    const state = readChatState();
    const events = readRecentEvents(500);
    const lastByChat = {};
    for (const ev of events) {
        const jid = String(ev.from || ev.chat || ev.jid || '');
        if (!jid || lastByChat[jid]) continue;
        lastByChat[jid] = ev;
    }
    const rows = Object.entries(state).map(([jid, st]) => {
        const botIntervened = !!(st.lastBotAt || st.turns);
        const humanIntervened = !!(st.lastHumanAt);
        const aiSuspected = !!(st.aiSuspected);
        let intervention = 'none';
        if (aiSuspected) intervention = 'ai_detected';
        else if (botIntervened && humanIntervened) intervention = 'both';
        else if (humanIntervened) intervention = 'human_only';
        else if (botIntervened) intervention = 'bot_only';
        return {
            jid,
            name: st.name || st.pushname || '',
            pushname: st.pushname || '',
            number: st.number || String(jid || '').replace(/@.*$/, '').replace(/\D/g, ''),
            isBusiness: !!st.isBusiness,
            aiSuspected,
            aiSuspectedReason: st.aiSuspectedReason || '',
            mode: st.mode || 'bot',
            lastHumanAt: st.lastHumanAt || 0,
            lastBotAt: st.lastBotAt || 0,
            lastUserAt: st.lastUserAt || 0,
            lastSeenAt: st.lastSeenAt || st.lastUserAt || st.lastBotAt || st.lastHumanAt || 0,
            lastText: st.lastText || '',
            lastBotText: st.lastBotText || '',
            turns: st.turns || 0,
            greeted: !!st.greeted,
            botIntervened,
            humanIntervened,
            intervention,
            lastEvent: lastByChat[jid] || null
        };
    });
    rows.sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
    return rows.slice(0, limit);
}

function chatEvents(jid, limit = 120) {
    const key = String(jid || '').trim();
    if (!key) return [];
    const events = readRecentEvents(1200);
    const out = [];
    for (const ev of events) {
        const ej = String(ev.from || ev.chat || ev.jid || '');
        if (ej === key) out.push(ev);
        if (out.length >= limit) break;
    }
    return out.reverse();
}

function extractContactInfo(payload, remoteJid) {
    const p = payload || {};
    const sender = p.sender || p.contact || p._data?.sender || {};
    const name = String(
        sender.pushname || sender.name || sender.shortName || sender.verifiedName || sender.formattedName ||
        p.notifyName || p.pushname || p._data?.notifyName || p._data?.pushname || ''
    ).trim();
    const number = String(sender.id || remoteJid || '').replace(/@.*$/, '').replace(/\D/g, '');
    const isBusiness = !!(sender.isBusiness || sender.isEnterprise || p.isBusiness);
    return { name, pushname: String(sender.pushname || p.notifyName || p._data?.notifyName || '').trim(), number, isBusiness };
}

function detectAiSuspected(text, fromMe) {
    if (fromMe) return null;
    const t = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!t) return null;
    const patterns = [
        /\bsoy (una?|el) (ia|inteligencia artificial|bot|asistente virtual|asistente de ia|modelo de lenguaje)\b/,
        /\bcomo (ia|inteligencia artificial|bot|asistente virtual|modelo de lenguaje)\b/,
        /\bfui cread[oa] por\b/,
        /\bsoy chatgpt\b/, /\bsoy gemini\b/, /\bsoy claude\b/, /\bsoy copilot\b/,
        /\blanguage model\b/, /\bi am an ai\b/, /\bas an ai\b/, /\bi'm an ai\b/
    ];
    for (const re of patterns) {
        if (re.test(t)) return 'Mensaje con autoidentificación de IA/bot';
    }
    return null;
}

const PANEL_FILE = path.join(__dirname, '..', 'panel.html');
function getAdminHtml() {
    try {
        return fs.readFileSync(PANEL_FILE, 'utf8');
    } catch (e) {
        return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Pistón Panel</title></head><body style="font-family:Arial;padding:24px;background:#0b1220;color:#fff"><h1>Pistón Panel</h1><p>No se pudo cargar panel.html: ${String(e.message || e)}</p><p>Ruta esperada: ${PANEL_FILE}</p></body></html>`;
    }
}

const conversationHistory = {};

function historyToMessages(hKey) {
    const hist = conversationHistory[hKey] || [];
    const out = [];
    for (const line of hist) {
        if (line.startsWith('User: ')) out.push({ role: 'user', content: line.slice(6) });
        else if (line.startsWith('AI: ')) out.push({ role: 'assistant', content: line.slice(4) });
    }
    return out;
}

function rememberTurn(hKey, prompt, aiText) {
    if (!conversationHistory[hKey]) conversationHistory[hKey] = [];
    if (prompt) conversationHistory[hKey].push('User: ' + prompt);
    if (aiText && String(aiText).trim()) conversationHistory[hKey].push('AI: ' + String(aiText).trim());
    while (conversationHistory[hKey].length > 12) conversationHistory[hKey].shift();
}

async function callAI(prompt, historyKey, contextNote) {
    const hKey = String(historyKey || 'default');
    if (!conversationHistory[hKey]) {
        conversationHistory[hKey] = [];
    }
    const userContent = contextNote ? (String(contextNote) + '\n\n' + String(prompt || '')) : String(prompt || '');

    const effectivePrompt = SYSTEM_PROMPT + getDirectivesPromptText();
    const isOpenRouter = (BOT_PROVIDER === 'openrouter');
    const target = isOpenRouter ? OPENROUTER_ENDPOINT : OLLAMA_URL;

    const requestHeaders = isOpenRouter
        ? {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + (process.env.OPENROUTER_API_KEY || ''),
              'HTTP-Referer': 'https://pistonquarks.store',
              'X-Title': 'Piston Bot'
          }
        : { 'Content-Type': 'application/json' };

    const buildBody = () => {
        if (isOpenRouter) {
            // Historial real: el guion de 5 fases necesita memoria del hilo.
            return JSON.stringify({
                model: BOT_MODEL,
                messages: [
                    { role: 'system', content: effectivePrompt },
                    ...historyToMessages(hKey),
                    { role: 'user', content: userContent }
                ],
                stream: false,
                max_tokens: 600,
                temperature: 0.5
            });
        }
        const fullPrompt = effectivePrompt + '\n' + (conversationHistory[hKey] || []).join('\n') + '\nUser: ' + userContent;
        return JSON.stringify({
            model: BOT_MODEL,
            prompt: fullPrompt,
            stream: false,
            options: { num_ctx: 4096, num_predict: 400, temperature: 0.5 }
        });
    };

    let usageInfo = { prompt_tokens: 0, completion_tokens: 0 };
    const attempt = () => new Promise((resolve) => {
        const reqMod = target.startsWith('https://') ? https : http;
        const req = reqMod.request(target, {
            method: 'POST',
            headers: requestHeaders
        }, (res) => {
            let responseBody = '';
            res.on('data', (chunk) => responseBody += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(responseBody);
                    if (parsed && parsed.usage && isOpenRouter) {
                        usageInfo = {
                            prompt_tokens: parseInt(parsed.usage.prompt_tokens, 10) || 0,
                            completion_tokens: parseInt(parsed.usage.completion_tokens, 10) || 0
                        };
                    }
                    if (parsed && parsed.error) {
                        logEvent('error', 'ai_api_error', { chat: hKey, provider: BOT_PROVIDER, model: BOT_MODEL, status: res.statusCode, error: JSON.stringify(parsed.error).slice(0, 500) });
                    }
                    let aiText = '';
                    if (isOpenRouter) {
                        const msg = parsed && parsed.choices && parsed.choices[0] && parsed.choices[0].message;
                        aiText = (msg && (msg.content || msg.reasoning || msg.reasoning_content || msg.text)) || '';
                    } else {
                        aiText = (parsed && (parsed.response || (parsed.message && parsed.message.content) || '')) || '';
                    }
                    aiText = String(aiText || '').replace(/^\s*(AI|Asistente|Assistant)\s*:\s*/i, '').trim();
                    if (!aiText) {
                        logEvent('warn', 'ai_empty_response', { chat: hKey, provider: BOT_PROVIDER, model: BOT_MODEL, status: res.statusCode, raw: String(responseBody || '').slice(0, 500) });
                    }
                    resolve({ text: aiText, status: res.statusCode });
                } catch (e) {
                    logEvent('error', 'ai_parse_error', { chat: hKey, provider: BOT_PROVIDER, model: BOT_MODEL, error: e.message, raw: String(responseBody || '').slice(0, 500) });
                    resolve({ text: '', status: res.statusCode });
                }
            });
        });
        req.on('error', (e) => {
            logEvent('error', 'ai_request_error', { chat: hKey, provider: BOT_PROVIDER, model: BOT_MODEL, error: e.message });
            resolve({ text: '', status: 0 });
        });
        req.setTimeout(45000, () => {
            req.destroy();
            logEvent('error', 'ai_timeout', { chat: hKey, provider: BOT_PROVIDER, model: BOT_MODEL });
            resolve({ text: '', status: 0 });
        });
        req.write(buildBody());
        req.end();
    });

    let result = await attempt();
    // Reintento Ãºnico: 429 / 5xx / vacÃ­o (el modelo gratis falla de vez en cuando).
    if (!result.text || result.status === 429 || result.status >= 500) {
        await new Promise(r => setTimeout(r, 1500));
        const retry = await attempt();
        if (retry.text) result = retry;
    }

    // Contador silencioso de consumo (tokens/mensajes/conversaciones) por tenant.
    try {
        const totalTokens = (usageInfo.prompt_tokens || 0) + (usageInfo.completion_tokens || 0);
        if (totalTokens > 0 || result.text) {
            salesStore.recordUsage(USAGE_TENANT, { tokens: totalTokens, messages: result.text ? 1 : 0, jid: hKey });
        }
    } catch (e) { /* el contador nunca debe romper el bot */ }

    if (result.text) {
        rememberTurn(hKey, prompt, result.text);
    } else {
        logEvent('warn', 'ai_no_text_after_retry', { chat: hKey, provider: BOT_PROVIDER, model: BOT_MODEL, status: result.status });
    }
    return result.text || '';
}

function isSendOk(sendResult) {
    try {
        const parsed = JSON.parse(String(sendResult || ''));
        if (parsed && (parsed.error || parsed.statusCode >= 400)) return false;
        return true;
    } catch (e) {
        return false;
    }
}

// Asistente IA del panel (no usa historial del bot cliente; usa contexto de chats para análisis).
async function callAssistantAI(systemPrompt, userPrompt) {
    const isOpenRouter = (BOT_PROVIDER === 'openrouter');
    const target = isOpenRouter ? OPENROUTER_ENDPOINT : OLLAMA_URL;
    const requestHeaders = isOpenRouter
        ? {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + (process.env.OPENROUTER_API_KEY || ''),
            'HTTP-Referer': 'https://pistonquarks.store',
            'X-Title': 'Piston Panel Assistant'
        }
        : { 'Content-Type': 'application/json' };
    const body = isOpenRouter
        ? JSON.stringify({ model: BOT_MODEL, messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }], stream: false, max_tokens: 900, temperature: 0.4 })
        : JSON.stringify({ model: BOT_MODEL, prompt: systemPrompt + '\n\n' + userPrompt, stream: false, options: { num_ctx: 4096, num_predict: 700, temperature: 0.4 } });
    const reqMod = target.startsWith('https://') ? https : http;
    return await new Promise((resolve) => {
        const req = reqMod.request(target, { method: 'POST', headers: requestHeaders }, (res) => {
            let responseBody = '';
            res.on('data', (chunk) => responseBody += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(responseBody);
                    try {
                        if (parsed && parsed.usage && isOpenRouter) {
                            salesStore.recordUsage('panel_assistant', {
                                tokens: (parseInt(parsed.usage.prompt_tokens, 10) || 0) + (parseInt(parsed.usage.completion_tokens, 10) || 0),
                                messages: 1
                            });
                        }
                    } catch (e) {}
                    let aiText = '';
                    if (isOpenRouter) {
                        const msg = parsed && parsed.choices && parsed.choices[0] && parsed.choices[0].message;
                        aiText = (msg && (msg.content || msg.reasoning || msg.reasoning_content || msg.text)) || '';
                    } else {
                        aiText = (parsed && (parsed.response || (parsed.message && parsed.message.content) || '')) || '';
                    }
                    resolve(String(aiText || '').trim());
                } catch (e) { resolve(''); }
            });
        });
        req.on('error', () => resolve(''));
        req.setTimeout(60000, () => { req.destroy(); resolve(''); });
        req.write(body);
        req.end();
    });
}

function buildChatTranscript(jid, limit = 80) {
    const events = chatEvents(jid, limit);
    const lines = [];
    for (const ev of events) {
        if (ev.msg === 'webhook_received' && ev.text) lines.push(`[CLIENTE ${ev.ts || ''}] ${String(ev.text).replace(/\s+/g, ' ').slice(0, 500)}`);
        if ((ev.msg === 'ai_sent' || ev.msg === 'action_sent' || ev.msg === 'calc_huanuco_sent' || ev.msg === 'panel_send') && (ev.reply || ev.text)) {
            lines.push(`[BOT/HUMANO ${ev.ts || ''} ${ev.msg}] ${String(ev.reply || ev.text).replace(/\s+/g, ' ').slice(0, 500)}`);
        }
    }
    return lines.slice(-limit).join('\n');
}

function collectOwnerStyleSample(maxChats = 25, perChat = 20) {
    const chats = summarizeChats(maxChats);
    const samples = [];
    for (const c of chats) {
        const events = chatEvents(c.jid, perChat);
        for (const ev of events) {
            if ((ev.msg === 'panel_send' || ev.msg === 'human_alert_sent') && (ev.text || ev.reply)) {
                samples.push(String(ev.text || ev.reply).replace(/\s+/g, ' ').slice(0, 280));
            }
        }
    }
    return samples.slice(-120);
}

const SCHEDULED_FILE = path.join(DATA_DIR, 'scheduled_messages.json');
function readScheduled() { try { if (fs.existsSync(SCHEDULED_FILE)) return JSON.parse(fs.readFileSync(SCHEDULED_FILE, 'utf8')); } catch (e) {} return []; }
function writeScheduled(items) { try { fs.writeFileSync(SCHEDULED_FILE, JSON.stringify(items, null, 2), 'utf8'); } catch (e) {} }

const ASSIST_HISTORY_FILE = path.join(DATA_DIR, 'assistant_history.json');
function readAssistHistory() { try { if (fs.existsSync(ASSIST_HISTORY_FILE)) return JSON.parse(fs.readFileSync(ASSIST_HISTORY_FILE, 'utf8')); } catch (e) {} return { messages: [], plans: [] }; }
function writeAssistHistory(data) { try { fs.writeFileSync(ASSIST_HISTORY_FILE, JSON.stringify(data, null, 2), 'utf8'); } catch (e) {} }
function pushAssistHistory(entry) {
    const data = readAssistHistory();
    data.messages = Array.isArray(data.messages) ? data.messages : [];
    data.messages.push(entry);
    if (data.messages.length > 200) data.messages = data.messages.slice(-200);
    writeAssistHistory(data);
    return data;
}

const SESSIONS_REGISTRY = path.join(__dirname, '..', 'sessions_registry.json');
function readSessionsRegistry() { try { if (fs.existsSync(SESSIONS_REGISTRY)) return JSON.parse(fs.readFileSync(SESSIONS_REGISTRY, 'utf8')); } catch (e) {} return []; }
function writeSessionsRegistry(items) { try { fs.writeFileSync(SESSIONS_REGISTRY, JSON.stringify(items, null, 2), 'utf8'); } catch (e) {} }
function slugify(s){ return String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40) || ('session-'+Date.now()); }
function ensureSessionFiles(dir, cfg) {
    fs.mkdirSync(dir, { recursive: true });
    const defaults = {
        'bot_state.json': JSON.stringify({ keywords: cfg.keywords||[], prompt: cfg.prompt||SYSTEM_PROMPT, provider: cfg.provider||BOT_PROVIDER, model: cfg.model||BOT_MODEL, paymentOperators: cfg.paymentOperators||PAYMENT_OPERATORS }, null, 2),
        'bot_directives.json': JSON.stringify({ directives: cfg.directives||[] }, null, 2),
        'bot_actions.json': fs.existsSync(path.join(__dirname,'..','bot_actions.json')) ? fs.readFileSync(path.join(__dirname,'..','bot_actions.json'),'utf8') : JSON.stringify({actions:[]},null,2),
        'chat_state.json': '{}',
        'payments.jsonl': '',
        'scheduled_messages.json': '[]',
        'assistant_history.json': JSON.stringify({messages:[],plans:[]},null,2)
    };
    for (const [name, content] of Object.entries(defaults)) {
        const p = path.join(dir,name);
        if (!fs.existsSync(p)) fs.writeFileSync(p, content, 'utf8');
    }
}
function sessionRuntimeStatus(item) {
    const st = { ...item, running: false };
    try { if (item.pid) { process.kill(Number(item.pid), 0); st.running = true; } } catch (e) { st.running = false; }
    return st;
}

function auditAdmin(action, detail = {}) {
    try {
        const rec = { ts: new Date().toISOString(), action, ...detail };
        fs.appendFileSync(path.join(DATA_DIR, 'audit.log'), JSON.stringify(rec) + '\n', 'utf8');
    } catch (e) {}
}

// Aviso interno a Rony cuando el bot no puede resolver algo (relevo real a humano).
const ALERT_NUMBER = '51930640071@c.us';
const ALERT_THROTTLE_MS = 60 * 1000;
const alertSentAt = new Map();

const alertedSignatures = new Set();

// --- Registro de proveedores y productos en Excel ---
let PROVIDER_STORE = null;
function getProviderStore() {
    if (!PROVIDER_STORE) PROVIDER_STORE = new ProviderStore(path.join(DATA_DIR, 'proveedores.xlsx'));
    return PROVIDER_STORE;
}

function parseJsonLoose(text) {
    try {
        const t = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
        const a = t.indexOf('{'), b = t.lastIndexOf('}');
        if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    } catch (e) {}
    return null;
}

async function extractProviderInfo(text) {
    if (!process.env.OPENROUTER_API_KEY) return null;
    const sys = 'Extrae datos de proveedor DE ESTE MENSAJE. Responde SOLO JSON: {"empresa":"","contacto":"","whatsapp":"","correo":"","pais":"","rubro":"","transporte":"","detalleTransporte":"","productos":[{"producto":"","descripcion":"","precio":"","moneda":"","precioAnterior":"","descuento":"","transporteIncluido":"","observaciones":""}]}. Si no hay datos de proveedor, responde {"empresa":""}. No inventes.';
    const body = JSON.stringify({ model: BOT_MODEL || 'baidu/ernie-5.5-flash-preview:free', messages: [
        { role: 'system', content: sys }, { role: 'user', content: String(text || '').slice(0, 4000) }
    ], max_tokens: 500, temperature: 0 });
    return await new Promise(resolve => {
        const req = https.request('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + process.env.OPENROUTER_API_KEY,
                'HTTP-Referer': 'https://pistonquarks.store', 'X-Title': 'Piston Bot' }
        }, res => {
            let raw = ''; res.on('data', c => raw += c);
            res.on('end', () => { try { const d = JSON.parse(raw); resolve(parseJsonLoose(d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content)); } catch (e) { resolve(null); } });
        });
        req.on('error', () => resolve(null)); req.setTimeout(20000, () => req.destroy()); req.end(body);
    });
}

async function recordProviderIfAny(text, remoteJid) {
    const t = String(text || '');
    if (t.length < 60) return false;
    if (!/(our company|we are from|i am from|somos de|nuestra empresa|proveedor|supplier|robots|export|manufactur|co\.,?\s*ltd|company)/i.test(t)) return false;
    const data = await extractProviderInfo(t);
    if (!data || !data.empresa) return false;
    getProviderStore().upsertProvider({ ...data, whatsapp: data.whatsapp || String(remoteJid || '') });
    if (Array.isArray(data.productos) && data.productos.length) getProviderStore().addProducts(data.empresa, data.productos);
    logEvent('info', 'provider_recorded', { sessionId: LAST_SESSION_ID, chat: String(remoteJid || ''), empresa: data.empresa, productos: (data.productos || []).length });
    return true;
}


async function alertHuman(sessionId, remoteJid, reason, userText, botText) {
    try {
        const key = String(remoteJid || '');
        const when = new Date().toISOString();
        const signature = String(reason || '') + '|' + key + '|' + String(userText || '').slice(0, 140);
        if (alertedSignatures.has(signature)) return false;
        alertedSignatures.add(signature);
        if (alertedSignatures.size > 500) alertedSignatures.clear();
        const msg = [
            'ALERTA INTERNA · ' + when,
            'Motivo: ' + String(reason || ''),
            'Chat: ' + key,
            'Mensaje del cliente: "' + String(userText || '').slice(0, 220) + '"',
            'Contexto/respuesta del bot: "' + String(botText || '').slice(0, 300) + '"',
            'Acción sugerida: entra a ese chat y responde tú, o envía DIRECTIVA: ... al supervisor.',
            'Aviso único para este mensaje; no se repite el mismo texto genérico.'
        ].join('\n');
        const result = await sendToWhatsApp(sessionId, ALERT_NUMBER, msg);
        logEvent(isSendOk(result) ? 'info' : 'warn', 'human_alert', { sessionId, chat: key, reason, ok: isSendOk(result), signature, sendResult: String(result || '').slice(0, 200) });
        return isSendOk(result);
    } catch (e) {
        logEvent('warn', 'human_alert_error', { error: String(e && e.message || e) });
        return false;
    }
}

// Decide con OCR local si una imagen parece comprobante de pago.
async function looksLikeReceiptImage(payload, sessionId, remoteJid, altIds) {
    try {
        const msgId = String(payload?.id || payload?.messageId || payload?._data?.id || '').trim();
        const chatId = String(payload?.chatId || payload?.from || remoteJid || 'unknown');
        const mediaInfo = (payload && payload.media) || (payload && payload._data && payload._data.media) || null;
        const mime = String((mediaInfo && mediaInfo.mimetype) || payload?.mimetype || payload?._data?.mimetype || '').toLowerCase();
        let buf = null;
        if (mediaInfo && typeof mediaInfo.data === 'string' && mediaInfo.data.length) {
            try { buf = Buffer.from(mediaInfo.data, 'base64'); } catch (e) {}
        }
        if (!buf && msgId) buf = await downloadMediaBuffer(sessionId, chatId, msgId);
        if (!buf) return false;
        try { fs.mkdirSync(MEDIA_TMP_DIR, { recursive: true }); } catch (e) {}
        const ext = mime.includes('png') ? '.png' : (mime.includes('webp') ? '.webp' : '.jpg');
        const tmp = path.join(MEDIA_TMP_DIR, 'auto_' + Date.now() + '_' + String(msgId).replace(/[^A-Za-z0-9_-]/g, '') + ext);
        fs.writeFileSync(tmp, buf);
        let text = '';
        try { text = await paymentVerifier.ocrImage(tmp, 'spa+eng'); } catch (e) {}
        try { fs.unlinkSync(tmp); } catch (e) {}
        if (!text) return false;
        const p = paymentVerifier.parseReceipt(text);
        const markerRe = /yape|plin|bcp|bbva|interbank|scotiabank|banco\s+de\s+la\s+naci[oó]n|banbif|pichincha|mibanco|transferencia|comprobante|pago\s+exitoso|operaci[oó]n/i;
        const hasAmount = p.amount != null && p.amount > 0;
        const hasMarker = markerRe.test(text) || !!p.app || !!p.method;
        const ok = hasAmount && hasMarker;
        logEvent('info', 'ocr_auto_check', { sessionId, from: remoteJid, ok, amount: p.amount, app: p.app || p.method || null });
        return ok;
    } catch (e) { return false; }
}

// ===helpers paneles por plan===
function waRequest(path, method='GET', body=null, timeout=12000) {
    const data = body ? JSON.stringify(body) : null;
    return new Promise((resolve) => {
        const req = http.request(`${OPENWA_URL}${path}`, {
            method,
            headers: { 'X-API-Key': OPENWA_API_KEY, 'Content-Type': 'application/json', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) }
        }, (res) => {
            let b = ''; res.on('data', c => b += c);
            res.on('end', () => { try { resolve({ status: res.statusCode, data: JSON.parse(b || 'null') }); } catch (e) { resolve({ status: res.statusCode, data: null }); } });
        });
        req.on('error', () => resolve({ status: 0, data: null }));
        req.setTimeout(timeout, () => { req.destroy(); resolve({ status: 0, data: null }); });
        if (data) req.write(data);
        req.end();
    });
}

function panelNumberForPlan(planId) {
    if (planId === 'automatizadas' || planId === 'subscription' || planId === 'annual' || planId === 'lifetime') return 1;
    if (planId === 'cerebro_sin_ocr' || planId === 'cerebro_ocr') return 2;
    if (planId === 'reportes_graficos' || planId === 'crm' || planId === 'app_web' || planId === 'app_fisico') return 3;
    return 1;
}

function planPanelUrl(planId, user) {
    const n = panelNumberForPlan(planId);
    let url = PUBLIC_BASE + '/panel-plan' + n;
    if (user && user.email && user.accessCode) url += '?email=' + encodeURIComponent(user.email) + '&code=' + encodeURIComponent(user.accessCode);
    return url;
}

async function chatsWithContactNames(limit) {
    const rows = summarizeChats(limit);
    const r = await waRequest('/api/sessions/' + encodeURIComponent(LAST_SESSION_ID || '') + '/contacts', 'GET', null, 9000);
    const byNumber = new Map();
    if (r.status === 200 && Array.isArray(r.data)) {
        for (const c of r.data) {
            const num = String(c.number || String(c.id || '').replace(/@.*$/, '')).replace(/\D/g, '');
            const nm = String(c.name || c.pushName || c.pushname || '').trim();
            if (num && nm && !byNumber.has(num)) byNumber.set(num, nm);
        }
    }
    for (const row of rows) {
        const num = String(row.number || '').replace(/\D/g, '');
        const nm = byNumber.get(num);
        if (nm) { row.name = nm; row.pushname = nm; }
        row.title = String(row.name || row.pushname || '').trim() || String(row.number || '').replace(/\D/g, '') || 'Contacto';
        row.subtitle = String(row.name || row.pushname || '').trim() ? String(row.number || '') : '';
    }
    return rows;
}

// === Paneles por cliente/plan (Piston Bot) ===
const PUBLIC_BASE = process.env.PUBLIC_BASE_URL || 'https://pistonquarks.store';
const PANEL_TABS_BY_PLAN = {
    automatizadas: ['instalacion', 'arboles', 'pagos'],
    cerebro_sin_ocr: ['instalacion', 'arboles', 'cerebro', 'pagos'],
    cerebro_ocr: ['instalacion', 'arboles', 'cerebro', 'pagos'],
    reportes: ['instalacion', 'pagos', 'cerebro'],
    crm: ['instalacion', 'cerebro', 'arboles', 'pagos'],
    reportes_graficos: ['instalacion', 'pagos', 'cerebro'],
    crm_panel: ['instalacion', 'cerebro', 'arboles', 'pagos'],
    subscription: ['instalacion', 'arboles', 'pagos'],
    annual: ['instalacion', 'arboles', 'pagos'],
    lifetime: ['instalacion', 'arboles', 'cerebro', 'pagos']
};
const PANEL_TAB_LABELS = {
    instalacion: 'Instalación',
    arboles: 'Árboles de lógica',
    cerebro: 'Cerebro IA / Directivas',
    pagos: 'Registro de pagos'
};
const DOWNLOADS = [
    { id: 'apk', label: 'App Android (APK)', file: 'PistonBot-Android.apk', mime: 'application/vnd.android.package-archive' },
    { id: 'exe', label: 'Instalador Windows (EXE)', file: 'PistonBot-Instalador-MVP-PanelAI.exe', mime: 'application/octet-stream' },
    { id: 'zip', label: 'Portable Windows (ZIP)', file: 'PistonBot-Portable-MVP.zip', mime: 'application/zip' }
];

function clientFromQuery(req) {
    const q = new URL(req.url, 'http://localhost').searchParams;
    const email = String(q.get('email') || '').trim();
    const code = String(q.get('code') || '').trim().toUpperCase();
    if (!email || !code) return null;
    const user = salesStore.findUserByEmail(email);
    if (!user || String(user.accessCode || '').toUpperCase() !== code) return null;
    return user;
}

function tabsForPlan(planId) {
    const base = PANEL_TABS_BY_PLAN[String(planId || '')] || ['instalacion', 'arboles', 'pagos'];
    return base.map(id => ({ id, label: PANEL_TAB_LABELS[id] || id }));
}

function slotForUser(user) {
    const items = readSessionsRegistry();
    const digits = String(user.phone || '').replace(/\D/g, '');
    return items.find(x => x.assignedTo && (
        normEmail(x.assignedTo.email) === normEmail(user.email) ||
        String((x.assignedTo.jid || '').replace(/\D/g, '')) === digits
    )) || null;
}

function bootstrapForUser(user) {
    const catalog = pricing.catalog();
    const plan = (catalog.plans || []).find(x => x.id === user.planId) || (catalog.addons || []).find(x => x.id === user.planId) || null;
    const tabs = tabsForPlan(user.planId);
    const slot = slotForUser(user);
    const slug = slot ? slot.slug : SESSION_SLUG;
    const usage = salesStore.getUsage(user.id);
    return {
        ok: true,
        user: {
            name: user.name, email: user.email, phone: user.phone, business: user.business,
            planId: user.planId, planStatus: user.planStatus,
            planStartedAt: user.planStartedAt, planExpiresAt: user.planExpiresAt
        },
        plan,
        tabs,
        session: { slug, port: slot ? slot.port : PORT, name: slot ? slot.name : SESSION_NAME },
        links: {
            panel: PUBLIC_BASE + '/mi-panel',
            planPanel: planPanelUrl(user.planId, user),
            planNumber: panelNumberForPlan(user.planId),
            setup: PUBLIC_BASE + '/public/setup/' + encodeURIComponent(slug),
            qrData: PUBLIC_BASE + '/public/qr-data/' + encodeURIComponent(slug),
            activateWa: 'https://wa.me/51930640071?text=' + encodeURIComponent('ACTIVAR MI BOT - ' + (user.phone || user.email)),
            helpWa: 'https://wa.me/51930640071?text=' + encodeURIComponent('Ayuda con mi panel de Piston Bot')
        },
        downloads: DOWNLOADS.map(d => ({ id: d.id, label: d.label, url: PUBLIC_BASE + '/public/download/' + d.id })),
        usage: { tokens: usage.tokens, messages: usage.messages, conversations: usage.conversations, period: usage.period }
    };
}

function paymentsForUser(user) {
    const digits = String(user.phone || '').replace(/\D/g, '');
    const email = normEmail(user.email);
    const rows = [];
    try {
        for (const line of fs.readFileSync(WHATSAPP_PAYMENTS_FILE, 'utf8').split('\n')) {
            if (!line.trim()) continue;
            try {
                const r = JSON.parse(line);
                const from = String(r.jid || r.client || r.phone || '').replace(/\D/g, '');
                if ((digits && (from === digits || from.endsWith(digits.slice(-9)))) || normEmail(r.email) === email) {
                    rows.push({ orderId: r.orderId || null, status: r.status, amount: r.amount || null,
                        planId: r.planId || null, app: r.app || null, reference: r.reference || null, ts: r.ts || null });
                }
            } catch (e) {}
        }
    } catch (e) {}
    const orders = salesStore.findOrdersByEmail(user.email).map(o => ({
        orderId: o.id, status: o.status, totalLabel: o.quote && o.quote.totalLabel,
        planId: o.planId, createdAt: o.createdAt, reviewedAt: o.reviewedAt
    }));
    return { ok: true, payments: rows, orders };
}

function serveStaticFromMobile(res, file) {
    const rel = String(file).replace(/^[\/\\]+/, '').replace(/\.\.[\/\\]/g, '');
    const p = path.join(__dirname, '..', '..', 'mobile', 'www', rel);
    if (!fs.existsSync(p)) { sendJson(res, 404, { ok: false, error: 'pagina_no_disponible' }); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    fs.createReadStream(p).pipe(res);
}

// Cache de QR por sesión: evita consultar Open-WA 10 veces por segundo.
const qrCache = new Map();
const qrLocks = new Map();
const QR_TTL_MS = 20000;

// Página pública de configuración de una sesión WhatsApp.
function setupPageHtml(slot) {
    const name = String(slot.name || 'Sesión');
    const port = Number(slot.port || 0);
    const slug = String(slot.slug || '');
    const jid = String(slot.jid || '');
    const panelUrl = '/mi-panel';
    const apiQr = '/public/qr-data/' + encodeURIComponent(slug);
    return [
        '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
        '<title>Configurar ' + name + ' - Piston Bot</title>',
        '<link rel="icon" href="/admin/icon-192.png">',
        '<style>',
        ':root{--bg:#061a16;--card:#0e332c;--line:rgba(80,200,152,.22);--text:#eafff6;--muted:#9fd8c2;--gold:#50c878}',
        '*{box-sizing:border-box}body{margin:0;font-family:Inter,"Segoe UI",Arial,sans-serif;color:var(--text);background:linear-gradient(180deg,#061a16,#0a2a24 45%,#061a16);min-height:100vh}',
        '.wrap{max-width:720px;margin:0 auto;padding:24px 16px 60px}',
        '.brand{display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:22px}',
        '.brand img{width:48px;height:48px;border-radius:12px;background:linear-gradient(135deg,#d8ffe9,#50c878)}',
        '.brand h1{font-size:18px;margin:0}.brand p{margin:3px 0 0;color:var(--muted);font-size:12px}',
        '.card{background:linear-gradient(180deg,rgba(255,255,255,.04),rgba(255,255,255,.01));border:1px solid var(--line);border-radius:16px;padding:18px;box-shadow:0 16px 40px rgba(0,0,0,.25)}',
        'h2{font-size:18px;margin:0 0 12px}.small{font-size:12px;color:var(--muted);line-height:1.6}',
        '.qr{display:block;width:260px;max-width:100%;margin:16px auto;padding:10px;background:#fff;border-radius:14px}',
        'ol{line-height:1.8}.btn{display:inline-block;background:linear-gradient(135deg,var(--gold),#2f9e68);color:#041a13;padding:10px 15px;border-radius:10px;text-decoration:none;font-weight:800;border:0;cursor:pointer}',
        '.ghost{background:rgba(255,255,255,.05);color:var(--text);border:1px solid var(--line)}',
        'input{background:#0b2420;color:var(--text);border:1px solid var(--line);border-radius:9px;padding:10px;font:inherit;font-size:12px}',
        '.slot{display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(141,182,0,.14);border:1px solid rgba(141,182,0,.35);color:#d9ff9b;font-size:11px}',
        '.qrstate{text-align:center;font-size:11px;color:var(--muted);margin-top:-6px}.code{font-size:26px;font-weight:900;letter-spacing:.18em;color:#b7ffd0;text-align:center;margin:10px 0}',
        '</style></head><body><div class="wrap">',
        '<div class="brand"><img src="/admin/icon-192.png" alt="Piston Quarks"><div><h1>Piston Bot · ' + name + '</h1><p>Configuración automatizada de WhatsApp</p></div></div>',
        '<div class="card"><span class="slot">PUERTO ' + port + ' · ' + slug + '</span>',
        '<h2>Vincula tu WhatsApp sin instalar nada</h2>',
        '<p class="small">Todo está preconfigurado. Solo elige un método: código de 8 dígitos (sin cámara) o QR.</p>',
        '<h3 style="font-size:14px;margin-top:18px">Opción 1 · código, sin cámara</h3>',
        '<p class="small">En WhatsApp entra a <b>Dispositivos vinculados</b> → <b>Vincular con número de teléfono</b>. Escribe tu número aquí y te daremos el código.</p>',
        '<input id="phone" placeholder="519xxxxxxxx" maxlength="15"><button class="btn" onclick="getCode()">Obtener código</button>',
        '<div id="codeBox" class="code" style="display:none"></div><p class="small" id="codeMsg"></p>',
        '<h3 style="font-size:14px;margin-top:18px">Opción 2 · QR</h3>',
        '<p class="small">Abre esta página en la PC y escanea el QR con la cámara del celular. El QR se renueva solo.</p>',
        '<img id="qrImg" class="qr" src="/public/session-qr/' + encodeURIComponent(jid) + '" alt="QR de WhatsApp">',
        '<div id="qrState" class="qrstate">Cargando QR...</div>',
        '<p><a class="btn ghost" href="' + panelUrl + '" target="_blank" rel="noopener">Abrir mi panel</a></p>',
        '<script>',
        '(function(){var api=' + JSON.stringify(apiQr) + ';var slug=' + JSON.stringify(slug) + ';var img=document.getElementById("qrImg");var st=document.getElementById("qrState");',
        'async function refresh(){try{var r=await fetch(api+"?t="+Date.now(),{cache:"no-store"});var d=await r.json();if(d&&d.dataUrl){img.src=d.dataUrl;st.textContent=d.stale?"Ultima copia, reintentando":"QR vigente "+(d.age||0)+" s";}else{st.textContent="Reintentando...";}}catch(e){st.textContent="Sin conexion, ultima copia";}}refresh();setInterval(refresh,15000);',
        'window.getCode=async function(){var ph=(document.getElementById("phone").value||"").replace(/\\D/g,"");var m=document.getElementById("codeMsg");if(ph.length<8){m.textContent="Numero invalido";return;}m.textContent="Generando...";try{var r=await fetch("/public/pairing-code/"+encodeURIComponent(slug),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({phone:ph})});var d=await r.json();if(d.ok){document.getElementById("codeBox").textContent=d.code;document.getElementById("codeBox").style.display="block";m.textContent="Escribe este codigo en WhatsApp dentro de los proximos 2 minutos.";}else{m.textContent="No se pudo: "+(d.error||"intenta de nuevo");}}catch(e){m.textContent="Sin conexion";}};})();',
        '</script></div></div></body></html>'
    ].join('');
}

function nextFreeSlot() {
    const items = readSessionsRegistry();
    return items.find(x => !x.assignedTo) || null;
}

// Obtiene el QR vigente de una sesión con caché corta y respaldo local.
async function getQrData(slug) {
    const item = readSessionsRegistry().find(x => x.slug === slug);
    if (!item) return { ok: false, error: 'sesion_no_encontrada' };
    const jid = String(item.waSession || '');
    const now = Date.now();
    const cached = qrCache.get(slug);
    if (cached && now - cached.ts < QR_TTL_MS) return { ...cached, age: Math.round((now - cached.ts) / 1000) };
    if (qrLocks.has(slug)) {
        const waited = await qrLocks.get(slug);
        return waited;
    }
    const task = (async () => {
        let dataUrl = '';
        let stale = false;
        let err = '';
        try {
            const raw = await new Promise((resolve) => {
                const req = http.request(`${OPENWA_URL}/api/sessions/${encodeURIComponent(jid)}/qr`, {
                    method: 'GET', headers: { 'X-API-Key': OPENWA_API_KEY }
                }, (res) => { let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve({ status: res.statusCode, data: JSON.parse(b) }); } catch (e) { resolve({ status: res.statusCode, data: {} }); } }); });
                req.on('error', () => resolve({ status: 0, data: {} }));
                req.setTimeout(8000, () => { req.destroy(); resolve({ status: 0, data: {} }); });
                req.end();
            });
            if (raw.status === 200 && raw.data) {
                const du = raw.data.qrCode || raw.data.qr || '';
                if (du) {
                    dataUrl = du;
                    const b64 = String(du).replace(/^data:[^;]+;base64,/, '');
                    try {
                        fs.mkdirSync(path.join(DATA_DIR, 'session_qr'), { recursive: true });
                        fs.writeFileSync(path.join(DATA_DIR, 'session_qr', jid + '.png'), Buffer.from(b64, 'base64'));
                    } catch (e) {}
                }
            } else if (raw.status === 400) {
                const st = await new Promise((resolve) => {
                    const req = http.request(`${OPENWA_URL}/api/sessions/${encodeURIComponent(jid)}/start`, {
                        method: 'POST', headers: { 'X-API-Key': OPENWA_API_KEY }
                    }, (res) => { res.on('data', () => {}); res.on('end', () => resolve(res.statusCode)); });
                    req.on('error', () => resolve(0));
                    req.setTimeout(10000, () => { req.destroy(); resolve(0); });
                    req.end();
                });
                if (st >= 200 && st < 300) {
                    await new Promise(r => setTimeout(r, 2500));
                    const raw2 = await new Promise((resolve) => {
                        const req = http.request(`${OPENWA_URL}/api/sessions/${encodeURIComponent(jid)}/qr`, {
                            method: 'GET', headers: { 'X-API-Key': OPENWA_API_KEY }
                        }, (res) => { let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve({}); } }); });
                        req.on('error', () => resolve({}));
                        req.setTimeout(8000, () => { req.destroy(); resolve({}); });
                        req.end();
                    });
                    dataUrl = raw2.qrCode || raw2.qr || '';
                    if (dataUrl) {
                        const b64 = String(dataUrl).replace(/^data:[^;]+;base64,/, '');
                        try { fs.writeFileSync(path.join(DATA_DIR, 'session_qr', jid + '.png'), Buffer.from(b64, 'base64')); } catch (e) {}
                    }
                } else err = 'start_' + st;
            } else err = 'qr_' + raw.status;
        } catch (e) { err = String(e && e.message || e).slice(0, 120); }
        if (!dataUrl) {
            try {
                const f = path.join(DATA_DIR, 'session_qr', jid + '.png');
                if (fs.existsSync(f)) {
                    dataUrl = 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
                    stale = true;
                }
            } catch (e) {}
        }
        const result = dataUrl ? { ok: true, dataUrl, stale, err, ts: Date.now() } : { ok: false, error: err || 'qr_no_disponible', ts: Date.now() };
        if (dataUrl) qrCache.set(slug, result);
        return result;
    })();
    qrLocks.set(slug, task);
    try { return await task; } finally { qrLocks.delete(slug); }
}

// Crea una sesión nueva en Open-WA y devuelve su QR para escanear.
async function createOpenwaSession(label) {
    const name = String(label || ('Piston-' + Date.now())).slice(0, 60);
    const body = JSON.stringify({ name });
    const create = await new Promise((resolve) => {
        const req = http.request(`${OPENWA_URL}/api/sessions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-API-Key': OPENWA_API_KEY }
        }, (res) => {
            let b = ''; res.on('data', c => b += c);
            res.on('end', () => { try { resolve({ status: res.statusCode, data: JSON.parse(b) }); } catch (e) { resolve({ status: res.statusCode, data: null }); } });
        });
        req.on('error', () => resolve({ status: 0, data: null }));
        req.setTimeout(20000, () => { req.destroy(); resolve({ status: 0, data: null }); });
        req.write(body); req.end();
    });
    if (create.status < 200 || create.status >= 300 || !create.data || !create.data.id) {
        return { ok: false, error: 'create_failed_' + create.status };
    }
    const id = create.data.id;
    await new Promise(r => setTimeout(r, 2500));
    const start = await new Promise((resolve) => {
        const req = http.request(`${OPENWA_URL}/api/sessions/${encodeURIComponent(id)}/start`, {
            method: 'POST', headers: { 'X-API-Key': OPENWA_API_KEY }
        }, (res) => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve(res.statusCode)); });
        req.on('error', () => resolve(0));
        req.setTimeout(30000, () => { req.destroy(); resolve(0); });
        req.end();
    });
    await new Promise(r => setTimeout(r, 3500));
    const qr = await new Promise((resolve) => {
        const req = http.request(`${OPENWA_URL}/api/sessions/${encodeURIComponent(id)}/qr`, {
            method: 'GET', headers: { 'X-API-Key': OPENWA_API_KEY }
        }, (res) => { let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve({}); } }); });
        req.on('error', () => resolve({}));
        req.setTimeout(20000, () => { req.destroy(); resolve({}); });
        req.end();
    });
    const dataUrl = qr.qrCode || qr.qr || '';
    if (!dataUrl) return { ok: false, error: 'qr_unavailable', id };
    const b64 = String(dataUrl).replace(/^data:[^;]+;base64,/, '');
    const dir = path.join(DATA_DIR, 'session_qr');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    const file = path.join(dir, id + '.png');
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    return {
        ok: true, id, name, startStatus: start,
        publicUrl: 'https://pistonquarks.store/public/session-qr/' + encodeURIComponent(id),
        localUrl: 'http://127.0.0.1:' + PORT + '/public/session-qr/' + encodeURIComponent(id)
    };
}

async function alertSupervisor(sessionId, rec) {
    try {
        const key = String(rec.jid || '');
        const now = Date.now();
        if (now - (supervisorAlertAt.get(key) || 0) < 2 * 60 * 1000) return false;
        supervisorAlertAt.set(key, now);
        const msg = [
            'ALERTA DE PAGO — revisión humana.',
            'Cliente: ' + (rec.client || rec.jid || 'desconocido') + ' (' + rec.jid + ')',
            'Motivo declarado: ' + (rec.intentLabel || 'no indicado'),
            'Monto detectado: ' + (rec.amount != null ? 'S/ ' + Number(rec.amount).toFixed(2) : 'no detectado'),
            'Banco/app: ' + (rec.app || rec.method || 'no detectado'),
            'Remitente: ' + (rec.sender || 'no detectado'),
            'N° operación: ' + (rec.reference || 'no detectado'),
            'Motivo de la alerta: ' + (rec.reason || 'datos no concluyentes'),
            'Texto del cliente: ' + String(rec.text || '').slice(0, 250)
        ].join('\n');
        const result = await sendToWhatsApp(sessionId, SUPERVISOR_JID, msg);
        logEvent(isSendOk(result) ? 'info' : 'warn', 'supervisor_payment_alert', { sessionId, jid: rec.jid, ok: isSendOk(result), reason: rec.reason });
        return isSendOk(result);
    } catch (e) {
        logEvent('warn', 'supervisor_payment_alert_error', { error: String(e && e.message || e).slice(0, 200) });
        return false;
    }
}

// Aprueba o rechaza un pago recibido por WhatsApp y activa el plan automáticamente.
async function finalizeWhatsappPayment(sessionId, remoteJid, altIds, text, ocrResult, state) {
    const parsed = (ocrResult && ocrResult.parsed) || {};
    const consistency = (ocrResult && ocrResult.consistency) || { ok: false, reasons: ['sin datos OCR'] };
    const amount = parsed.amount;
    const intent = (state && state.intent) || null;
    const digits = String(remoteJid || '').replace(/\D/g, '');
    const userLabel = (state && state.client) || digits;

    const reasons = [];
    if (amount == null || !(amount > 0)) reasons.push('no pude detectar el monto en la captura');
    if (!parsed.app && !parsed.method) reasons.push('no detecté la app o el banco');
    if (!parsed.reference && !parsed.successMarkers) reasons.push('sin número de operación ni marcador de pago confirmado');
    for (const r of (consistency.reasons || [])) if (!reasons.includes(r)) reasons.push(r);

    let planId = intent && intent.planId;
    if (!planId && amount > 0) {
        const sug = pricing.suggestPlanByAmount(amount);
        if (sug && sug.exact) planId = sug.planId;
    }
    let expected = planId ? (pricing.PLANS[planId] || {}).price : null;
    if (planId && amount > 0 && expected != null && Math.abs(amount - expected) > 0.5) {
        reasons.push('el monto S/ ' + Number(amount).toFixed(2) + ' no coincide con ' + (pricing.PLANS[planId] || {}).label + ' (S/ ' + Number(expected).toFixed(2) + ')');
    }
    // Solo es pago hacia Piston si el destinatario coincide con nuestro Yape/WhatsApp.
    const myPayDigits = String(process.env.MY_YAPE_NUMBER || '51930640071').replace(/\D/g, '').slice(-9);
    const destText = String(parsed.receiver || parsed.phone || parsed.account || '').replace(/\D/g, '');
    const directedToMe = !!destText && destText.includes(myPayDigits);
    if (amount > 0 && !directedToMe) {
        reasons.push('el destinatario detectado no es nuestro Yape/WhatsApp (' + myPayDigits + ')');
    }
    // Regla dura: solo se aprueba si el monto detectado es EXACTAMENTE un precio de plan.
    const validPrices = Object.values(pricing.PLANS).map(p => p.price);
    if (amount > 0 && !validPrices.some(v => Math.abs(v - amount) < 0.01)) {
        reasons.push('el monto S/ ' + Number(amount).toFixed(2) + ' no corresponde a ningún plan ('
            + validPrices.map(v => 'S/' + v).join(', ') + ')');
    }
    if (!planId) reasons.push('no pude identificar a qué plan corresponde el pago');

    const approved = reasons.length === 0;
    const needsReview = !approved && (amount == null || amount <= 0 || !parsed.app || !parsed.reference || !planId);
    const reason = reasons.join('; ');

    let assigned = null;
    let orderId = null;
    if (approved) {
        try {
            let user = salesStore.findUserByPhone(digits) || salesStore.findUserByEmail(String(remoteJid || '').replace(/@.*$/, '') + '@wa.local');
            if (!user) {
                user = salesStore.upsertUser({
                    name: userLabel,
                    email: digits + '@wa.local',
                    phone: digits,
                    business: (state && state.business) || '',
                    source: 'whatsapp'
                });
            }
            const q = pricing.quote(planId, 0);
            const order = salesStore.createOrder({
                userId: user.id, name: user.name || userLabel, email: user.email, phone: digits,
                source: 'whatsapp', quote: q
            });
            orderId = order.id;
            salesStore.updateOrder(order.id, {
                status: 'aprobado',
                proof: ocrResult && ocrResult.record ? { localPath: ocrResult.record.imagePath, ocr: parsed, mode: 'whatsapp_ocr' } : null,
                reviewedBy: 'whatsapp_ocr',
                reviewedAt: new Date().toISOString(),
                reviewNotes: 'Auto-aprobado por OCR de WhatsApp. ' + (intent && intent.declared ? 'Motivo declarado por el cliente.' : 'Motivo inferido por monto.')
            });
            assigned = salesStore.assignPlan(user.id, {
                planId,
                planStatus: 'active',
                numbers: 1,
                planStartedAt: new Date().toISOString(),
                planExpiresAt: planExpiry(planId),
                assignedBy: 'whatsapp_ocr',
                notes: 'Plan activado por pago validado vía WhatsApp.'
            });
            try { clientLaunchers.createClientFolder({ ...assigned, phone: digits, name: assigned.name || userLabel }); } catch (e) {}
            auditAdmin('whatsapp_payment_approved', { jid: remoteJid, planId, amount, orderId, userId: user.id });
        } catch (e) {
            logEvent('error', 'whatsapp_payment_activate_error', { jid: remoteJid, error: String(e && e.message || e).slice(0, 200) });
        }
    }

    const isOtherDestination = !approved && amount > 0 && !validPrices.some(v => Math.abs(v - amount) < 0.01);
    const rec = {
        ts: new Date().toISOString(), jid: remoteJid, client: userLabel, text: String(text || '').slice(0, 600),
        intentLabel: (intent && intent.label) || null, planId, expected, amount,
        app: parsed.app || parsed.method || null, sender: parsed.sender || null, receiver: parsed.receiver || null,
        reference: parsed.reference || null, reasons,
        status: approved ? 'aprobado' : (isOtherDestination ? 'otro_destino' : (needsReview ? 'revision' : 'rechazado')),
        orderId, assignedUserId: assigned && assigned.id, imagePath: ocrResult && ocrResult.record && ocrResult.record.imagePath
    };
    try { fs.appendFileSync(WHATSAPP_PAYMENTS_FILE, JSON.stringify(rec) + '\n', 'utf8'); } catch (e) {}
    if (process.env.GSHEETS_SYNC === '1') {
        try {
            const gl = require('./gsheetsLogger');
            gl.ensureTabs()
                .then(() => gl.appendScanRow(rec))
                .then(() => approved ? gl.appendPaymentRow(rec) : null)
                .then(() => logEvent('info', 'payment_gsheets_ok', { sessionId, status: rec.status, amount }))
                .catch(e => logEvent('error', 'payment_gsheets_error', { sessionId, error: String((e && e.message) || e).slice(0, 300) }));
        } catch (e) { logEvent('error', 'payment_gsheets_error', { sessionId, error: String((e && e.message) || e).slice(0, 300) }); }
    }
    logEvent(approved ? 'info' : 'warn', 'whatsapp_payment_decision', { sessionId, from: remoteJid, status: rec.status, planId, amount, reasons });

    if (!approved && !isOtherDestination) {
        await alertSupervisor(sessionId, { ...rec, reason });
    }

    let reply;
    if (isOtherDestination) {
        const desc = ocrTrigger.buildLiteralDescription(parsed);
        try { ocrTrigger.saveDescription(remoteJid, desc); } catch (e) {}
        reply = 'Analicé la imagen: ' + desc.replace(/^Descripción literal del comprobante:\n/, '') + '\n\n¿Quieres que te la describa con detalle? Responde SÍ.';
    } else {
        reply = ocrTrigger.buildResultReply({ approved, planId, amount, reason, needsReview });
    }
    if (approved) {
        try {
            const slot = nextFreeSlot();
            if (slot) {
                const items = readSessionsRegistry();
                const target = items.find(x => x.slug === slot.slug);
                if (target) {
                    target.assignedTo = { userId: assigned && assigned.id, orderId, email: userLabel, jid: remoteJid, ts: new Date().toISOString() };
                    writeSessionsRegistry(items);
                    const link = 'https://pistonquarks.store/public/setup/' + encodeURIComponent(target.slug);
                    const uEmail = assigned && assigned.email;
                    const uCode = assigned && assigned.accessCode;
                    const planForTabs = (assigned && assigned.planId) || planId || orderId;
                    const firstTab = (tabsForPlan(planForTabs)[0] || {}).id || 'instalacion';
                    let panelLink = planPanelUrl(planForTabs, { email: uEmail, accessCode: uCode });
                    if (!uEmail || !uCode) panelLink = PUBLIC_BASE + '/mi-panel';
                    reply += '\n\nListo: tu plan quedo activo y tu puente ' + target.port + ' reservado.';
                    reply += '\n1) Abre tu panel segun tu pago: ' + panelLink;
                    reply += '\n2) Activa tu bot escribiendo ACTIVAR MI BOT.';
                    reply += '\n3) Escanea tu QR: ' + link;
                    logEvent('info', 'session_slot_assigned', { slug: target.slug, port: target.port, orderId });
                }
            }
        } catch (e) { logEvent('warn', 'session_slot_assign_error', { error: String(e && e.message || e).slice(0, 200) }); }
    }
    await sendToWhatsApp(sessionId, remoteJid, reply);
    if (isOtherDestination) {
        const cfg = readOtroDestinoConfig();
        if (cfg.enabled !== false && cfg.sendTwoMessages !== false && cfg.reply2) {
            try { await sendToWhatsApp(sessionId, remoteJid, cfg.reply2); } catch (e) {}
        }
    }
    return rec;
}

async function sendToWhatsApp(sessionId, chatId, message) {
    // Endpoint correcto de Open-WA: /api/sessions/{sessionId}/messages/send-text
    // Body requerido: { "chatId": "<numero>@c.us", "text": "..." }
    // El sessionId va en la RUTA (no en el body); el chatId es el remoteJid del remitente.
    const payload = JSON.stringify({
        chatId: chatId,
        text: message
    });

    const target = `${OPENWA_URL}/api/sessions/${encodeURIComponent(sessionId)}/messages/send-text`;

    return new Promise((resolve, reject) => {
        const bodyBuf = Buffer.from(payload, 'utf8');
        const req = http.request(target, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': bodyBuf.length,
                'X-API-Key': OPENWA_API_KEY
            }
        }, (res) => {
            let body = '';
            res.on('data', (chunk) => body += chunk);
            res.on('end', () => {
                const ok = res.statusCode >= 200 && res.statusCode < 300;
                if (ok) {
                    try { conversationGate.markBotReply(chatId, message); } catch (e) { /* no tumbar el envio */ }
                } else {
                    logEvent('warn', 'send_failed', { sessionId, chatId, status: res.statusCode, body: String(body || '').slice(0, 300) });
                }
                console.log('ðŸ“² Respuesta Open-WA (' + sessionId + ' -> ' + chatId + '): ' + body);
                resolve(body);
            });
        });
        req.on('error', (e) => {
            logEvent('warn', 'send_error', { sessionId, chatId, error: String(e && e.message || e) });
            resolve('{"error":"' + String(e && e.code || 'send_error') + '"}');
        });
        // Sin timeout, un Open-WA colgado dejaba el webhook esperando para siempre.
        req.setTimeout(20000, () => {
            logEvent('warn', 'send_timeout', { sessionId, chatId });
            try { req.destroy(); } catch (e) { /* ignore */ }
            resolve('{"error":"timeout"}');
        });
        req.write(bodyBuf);
        req.end();
    });
}

const server = http.createServer(async (req, res) => {
    // Cloudflare Tunnel puede reenviar en absolute-form ("POST https://host/webhook")
    // en lugar de origin-form ("POST /webhook"). Normalizamos el path siempre:
    let pathname = req.url || '/';
    if (pathname.startsWith('http://') || pathname.startsWith('https://')) {
        try { pathname = new URL(pathname).pathname; } catch (e) { /* conservar req.url crudo */ }
    } else if (pathname.includes('?')) {
        pathname = pathname.split('?')[0];
    }

    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Token',
            'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS'
        });
        res.end();
        return;
    }

    // Admin auth: si ADMIN_TOKEN está configurado, proteger APIs /admin/*
    const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/');
    const isAdminPublic = pathname === '/admin' || pathname === '/admin/manifest.webmanifest' || pathname === '/admin/sw.js' || pathname === '/admin/icon-192.png' || pathname === '/admin/icon-512.png' || pathname === '/admin/login';
    if (isAdminPath && ADMIN_TOKEN) {
        const q = new URL(req.url, 'http://localhost');
        const provided = String(req.headers['x-admin-token'] || q.searchParams.get('token') || '').trim();
        if (pathname === '/admin/login' && req.method === 'POST') {
            const chunks=[]; req.on('data',c=>chunks.push(c)); req.on('end',()=>{ let p={}; try{p=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}catch(e){}
                const ok = String(p.token||'').trim() === ADMIN_TOKEN;
                res.writeHead(ok?200:401,{'Content-Type':'application/json'}); res.end(JSON.stringify({ok}));
            }); return;
        }
        if (!isAdminPublic || (isAdminPublic && req.method !== 'GET' && pathname !== '/admin/login')) {
            // allow public GET assets/panel page, protect APIs
        }
        const needsAuth = !isAdminPublic || (pathname !== '/admin' && !pathname.endsWith('.png') && !pathname.endsWith('.webmanifest') && !pathname.endsWith('/sw.js') && pathname !== '/admin/login');
        if (needsAuth && provided !== ADMIN_TOKEN) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'unauthorized', hint: 'Set X-Admin-Token header or ADMIN_TOKEN' }));
            return;
        }
    }

    if (pathname === '/webhook' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
            try {
                // Responder de inmediato a Open-WA para evitar el timeout (Error 400 / Abortado)
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'success' }));

                const data = JSON.parse(body);
                console.log('\n' + '='.repeat(30));
                console.log('ðŸ“¥ Evento recibido de Open-WA');
                
                const payload = data.payload || data.data || data;
                let msgText = payload?.body || payload?.text || payload?.content || payload?.message || data.body || data.text || data.message || '';
                const sessionId = data.session || data.sessionId || payload?.session || payload?.sessionId || LAST_SESSION_ID || 'default';
                LAST_SESSION_ID = sessionId;
                const remoteJid = payload?.from || payload?.chatId || payload?.sender?.id || payload?.author || data.from || data.chatId || 'unknown';
                const fromMe = !!(payload?.fromMe || data.fromMe || payload?.isFromMe);
                const altIds = [remoteJid, payload?.from, payload?.chatId, payload?.sender?.id, payload?.author, payload?.participant, payload?._data?.from, payload?._data?.author, payload?._data?.participant, data.from, data.chatId];
                const contactInfo = extractContactInfo(payload, remoteJid);
                try { conversationGate.updateContact(remoteJid, contactInfo); } catch (e) { /* ignore */ }
                const aiReason = detectAiSuspected(msgText, fromMe);
                if (aiReason) { try { conversationGate.updateContact(remoteJid, { aiSuspected: true, aiSuspectedReason: aiReason }); } catch (e) { /* ignore */ } }

                console.log('SesiÃ³n:', sessionId);
                console.log('De:', remoteJid);
                console.log('Mensaje:', msgText);
                logEvent('info', 'webhook_received', { sessionId, from: remoteJid, text: msgText, fromMe, event: data.event || data.type || null, ids: altIds.filter(Boolean).slice(0, 8) });

                // Notas de voz: transcribir audio -> texto y procesar como mensaje normal.
                const pType = String((payload && (payload.type || (payload._data && payload._data.type))) || '').toLowerCase();
                const pMime = String((payload && (payload.mimetype || (payload.media && payload.media.mimetype) || (payload._data && payload._data.mimetype))) || '').toLowerCase();
                const isVoice = pType === 'ptt' || pType === 'audio' || pType === 'voice' || /audio|ogg|opus|mp4|m4a|wav/.test(pMime);
                if (isVoice) {
                    const vMsgId = String(payload?.id || payload?.messageId || payload?._data?.id || '').trim();
                    const vChatId = String(payload?.chatId || payload?.from || remoteJid || 'unknown');
                    let vBuffer = null;
                    const vMedia = (payload && payload.media) || (payload && payload._data && payload._data.media) || null;
                    if (vMedia && typeof vMedia.data === 'string' && vMedia.data.length) {
                        try { vBuffer = Buffer.from(vMedia.data, 'base64'); } catch (e) {}
                    }
                    if (!vBuffer && vMsgId) vBuffer = await downloadMediaBuffer(sessionId, vChatId, vMsgId);
                    if (!vBuffer) {
                        await sendToWhatsApp(sessionId, remoteJid, 'No pude descargar tu nota de voz. Intenta enviarla de nuevo.');
                        return;
                    }
                    const tr = await transcribeAudio(vBuffer, pMime);
                    if (!tr.ok) {
                        logEvent('warn', 'voice_transcribe_failed', { sessionId, from: remoteJid, error: tr.error });
                        await sendToWhatsApp(sessionId, remoteJid, 'No pude entender tu nota de voz. Escríbeme el mensaje en texto, por favor.');
                        return;
                    }
                    msgText = tr.text;
                    logEvent('info', 'voice_transcribed', { sessionId, from: remoteJid, text: String(msgText).slice(0, 300) });
                    console.log('[VOZ] Transcrito: ' + String(msgText).slice(0, 200));
                    // El texto transcrito continúa por el flujo normal (compuerta + IA).
                }

                // Activación diferida: el agente de WhatsApp pide abrir SOLO su puente.
                if (/^(activar\s+(mi\s+)?(puente|sesi[oó]n|bot)|iniciar\s+(mi\s+)?(puente|sesi[oó]n|bot)|conectar\s+(mi\s+)?whatsapp|abrir\s+(mi\s+)?sesi[oó]n)\b/i.test(msgText)) {
                    logEvent('info', 'lazy_session_requested', { sessionId, from: remoteJid });
                    await sendToWhatsApp(sessionId, remoteJid, 'Activando tu puente. Solo se abrirá tu sesión, no las demás.');
                    try {
                        const items = readSessionsRegistry();
                        let item = items.find(x => x.assignedTo && String((x.assignedTo.jid || x.assignedTo.email || '')).replace(/\D/g, '') === String(remoteJid).replace(/\D/g, ''));
                        if (!item) item = nextFreeSlot();
                        if (!item) {
                            await sendToWhatsApp(sessionId, remoteJid, 'No hay un puente asignado todavía. Confirma tu pago primero.');
                            return;
                        }
                        if (!item.assignedTo) {
                            item.assignedTo = { jid: remoteJid, ts: new Date().toISOString() };
                            writeSessionsRegistry(items);
                        }
                        const st = sessionRuntimeStatus(item);
                        if (!st.running) {
                            const projectRoot = path.join(__dirname, '..', '..');
                            const env = { ...process.env, PORT: String(item.port), SESSION_DATA_DIR: item.dataDir,
                                SESSION_NAME: item.name, SESSION_SLUG: item.slug,
                                OPENWA_URL: item.waUrl || process.env.OPENWA_URL || '',
                                OPENWA_SESSION: item.waSession || process.env.OPENWA_SESSION || '' };
                            const child = spawn(process.execPath, [path.join(projectRoot, 'src', 'services', 'bridgeTest.js')], { cwd: projectRoot, env, detached: true, stdio: 'ignore', windowsHide: true });
                            child.unref();
                            item.pid = child.pid; item.status = 'running'; item.startedAt = new Date().toISOString();
                            writeSessionsRegistry(items);
                            auditAdmin('lazy_session_start', { slug: item.slug, port: item.port, pid: item.pid, from: remoteJid });
                        }
                        const link = 'https://pistonquarks.store/public/setup/' + encodeURIComponent(item.slug);
                        await sendToWhatsApp(sessionId, remoteJid, 'Tu puente ' + item.port + ' está activo. Abre tu QR para escanear:\n' + link);
                        logEvent('info', 'lazy_session_ready', { slug: item.slug, port: item.port, from: remoteJid });
                    } catch (e) {
                        logEvent('error', 'lazy_session_error', { sessionId, from: remoteJid, error: String(e && e.message || e).slice(0, 200) });
                        await sendToWhatsApp(sessionId, remoteJid, 'No pude activar tu puente. Intenta de nuevo.');
                    }
                    return;
                }

                // Disparador OCR a demanda / pago: CAPTURA DE, PAGO DE, OCR A IMAGEN.
                // Aplica desde CUALQUIER número, incluido el propio (fromMe).
                const isImageNow = isImagePayload(payload);

                // Si el usuario respondió SÍ a la pregunta de descripción, enviarla.
                if (!isImageNow && ocrTrigger.isYes(msgText)) {
                    const desc = ocrTrigger.takeDescription(remoteJid);
                    if (desc) {
                        await sendToWhatsApp(sessionId, remoteJid, desc);
                        logEvent('info', 'ocr_description_sent', { sessionId, from: remoteJid });
                        return;
                    }
                }


                const ocrRequested = ocrTrigger.detect(msgText);
                const armedState = ocrTrigger.get(remoteJid);
                const textIntent = ocrTrigger.extractPlan(msgText);
                // Modo agente: toda imagen entrante se evalúa sola; si parece comprobante,
                // se corre OCR y se decide sin esperar que el usuario escriba ninguna clave.
                if (isImageNow && !isVoice && !String(remoteJid || '').endsWith('@g.us')) {
                    const imgId = String(payload?.id || payload?.messageId || payload?._data?.id || '').trim();
                    if (!imgId || !autoProcessedImageIds.has(imgId)) {
                        const looksReceipt = await looksLikeReceiptImage(payload, sessionId, remoteJid, altIds);
                        if (looksReceipt) {
                            if (imgId) autoProcessedImageIds.add(imgId);
                            const intent = ocrTrigger.extractPlan(msgText) || null;
                            await sendToWhatsApp(sessionId, remoteJid, ocrTrigger.buildProgressReply());
                            try {
                                const ocrResult = await handlePaymentImage(sessionId, remoteJid, altIds, payload || {}, { forceOcr: true, scanMode: true, decisionMode: true });
                                if (ocrResult) {
                                    await finalizeWhatsappPayment(sessionId, remoteJid, altIds, msgText, ocrResult, {
                                        intent,
                                        client: (contactInfo && (contactInfo.name || contactInfo.pushname)) || String(remoteJid || '').replace(/@.*$/, ''),
                                        business: ''
                                    });
                                }
                            } catch (e) {
                                logEvent('error', 'ocr_auto_process_error', { sessionId, from: remoteJid, error: String(e && e.message || e).slice(0, 200) });
                            }
                            return;
                        }
                        logEvent('info', 'ocr_auto_not_receipt', { sessionId, from: remoteJid, id: imgId });
                    }
                }


                if (isImageNow && !ocrRequested && !armedState) {
                    try { ocrTrigger.rememberImage(remoteJid, payload || {}); } catch (e) {}
                    logEvent('info', 'ocr_image_remembered', { sessionId, from: remoteJid });
                }

                if (isImageNow && (ocrRequested || armedState)) {
                    const state = ocrTrigger.consume(remoteJid) || {};
                    const intent = textIntent || state.intent || null;
                    await sendToWhatsApp(sessionId, remoteJid, ocrTrigger.buildProgressReply());
                    try {
                        const ocrResult = await handlePaymentImage(sessionId, remoteJid, altIds, payload || {}, {
                            forceOcr: true, scanMode: true, decisionMode: true
                        });
                        if (ocrResult) {
                            await finalizeWhatsappPayment(sessionId, remoteJid, altIds, msgText, ocrResult, {
                                intent,
                                client: (contactInfo && (contactInfo.name || contactInfo.pushname)) || String(remoteJid || '').replace(/@.*$/, ''),
                                business: ''
                            });
                        }
                    } catch (e) {
                        logEvent('error', 'ocr_trigger_handler_error', { sessionId, from: remoteJid, error: String(e && e.message || e).slice(0, 200) });
                    }
                    console.log('[PAGO/OCR] Captura procesada y decidida desde ' + remoteJid);
                    return;
                }

                if (ocrRequested && !isImageNow) {
                    const saved = ocrTrigger.takeLastImage(remoteJid);
                    if (saved && isImagePayload(saved)) {
                        const intent = textIntent || (armedState && armedState.intent) || null;
                        await sendToWhatsApp(sessionId, remoteJid, ocrTrigger.buildProgressReply());
                        try {
                            const ocrResult = await handlePaymentImage(sessionId, remoteJid, altIds, saved, { forceOcr: true, scanMode: true, decisionMode: true });
                            if (ocrResult) {
                                await finalizeWhatsappPayment(sessionId, remoteJid, altIds, msgText, ocrResult, {
                                    intent,
                                    client: (contactInfo && (contactInfo.name || contactInfo.pushname)) || String(remoteJid || '').replace(/@.*$/, ''),
                                    business: ''
                                });
                            }
                        } catch (e) {
                            logEvent('error', 'ocr_saved_image_error', { sessionId, from: remoteJid, error: String(e && e.message || e).slice(0, 200) });
                        }
                        return;
                    }
                }

                if (ocrRequested || armedState) {
                    // Texto sin imagen: registrar motivo o pedirlo.
                    const current = armedState || { intent: null };
                    const intent = textIntent || current.intent || null;
                    if (!intent) {
                        ocrTrigger.arm(remoteJid, null);
                        logEvent('info', 'payment_intent_asked', { sessionId, from: remoteJid, fromMe });
                        await sendToWhatsApp(sessionId, remoteJid, ocrTrigger.buildAskIntentReply());
                        return;
                    }
                    ocrTrigger.arm(remoteJid, intent);
                    logEvent('info', 'payment_intent_registered', { sessionId, from: remoteJid, planId: intent.planId, declared: !!intent.declared });
                    await sendToWhatsApp(sessionId, remoteJid, ocrTrigger.buildAskImageReply(intent));
                    return;
                }

                // Evitar bucles: ignorar mensajes enviados por el propio bot/sesion
                // Excepcion: imagenes de un operador de pagos autorizado (self-chat de prueba del OCR)
                // (solo imagenes; la respuesta del bot es texto y queda ignorada -> sin bucle)
                if (fromMe) {
                    const typoStr = String((payload && (payload.type || (payload._data && payload._data.type))) || '').toLowerCase();
                    const _mi = (payload && payload.media) || (payload && payload._data && payload._data.media) || null;
                    const mediaMime = String((_mi && _mi.mimetype) || (payload && (payload.mimetype || (payload._data && payload._data.mimetype))) || '').toLowerCase();
                    const isImg = typoStr === 'image' || /image/.test(typoStr) || /image/.test(mediaMime);
                    if (isImg && isPaymentOperator(remoteJid, ...altIds)) {
                        logEvent('info', 'from_me_image_authorized', { sessionId, from: remoteJid });
                    } else {
                        // Distinguir el eco del propio bot de una respuesta escrita a mano.
                        // Si es eco, NO se marca takeover humano (romperÃ­a el bot 6 h).
                        const botEcho = conversationGate.isBotEcho(remoteJid, msgText)
                            || conversationGate.isRecentBotText(remoteJid, msgText);
                        if (!botEcho) {
                            conversationGate.markHumanTakeover(remoteJid);
                            console.log('ðŸ‘¤ [GATE] Toma de control humano: el bot calla 6 h en este chat.');
                            logEvent('info', 'human_takeover', { sessionId, from: remoteJid, text: String(msgText || '').slice(0, 120) });
                        }
                        console.log('â© [FILTRO] Mensaje propio ignorado (fromMe' + (botEcho ? ', eco del bot' : ', humano') + ').');
                        logEvent('info', 'ignored_from_me', { sessionId, from: remoteJid, botEcho });
                        return;
                    }
                }

                // No responder en grupos (restringido)
                const jidStr = String(remoteJid || '');
                const isGroup = jidStr.endsWith('@g.us') || !!(payload && (payload.isGroup || payload.isGroupMsg || payload.chat?.isGroup));
                if (isGroup) {
                    console.log('â© [FILTRO] Mensaje de grupo ignorado (restringido): ' + jidStr);
                    logEvent('info', 'ignored_group', { sessionId, from: remoteJid });
                    return;
                }

                // Mensajes con imagen: OCR -> verificacion de pagos (Yape/PLIN/transferencia)
                // Nota: msgText puede venir vacio en mensajes solo-media; se procesan igual.
                {
                    const captionLower = String(msgText || '').toLowerCase();
                    const mediaInfo = (payload && (payload.media || (payload._data && payload._data.media))) || null;
                    const mediaMime = String((mediaInfo && mediaInfo.mimetype) || (payload && (payload.mimetype || (payload._data && payload._data.mimetype))) || '').toLowerCase();
                    const msgTypeStr = String((payload && (payload.type || (payload._data && payload._data.type))) || '').toLowerCase();
                    const isImageMsg = msgTypeStr === 'image' || msgTypeStr === 'photo' || /image/.test(msgTypeStr) || /image/.test(mediaMime) || (!!(payload && payload.hasMedia) && (/image|photo|media/.test(msgTypeStr) || /image/.test(mediaMime)));
                    if (isImageMsg) {
                        // Seguridad: SOLO numeros propios autorizados para OCR de pagos
                        const authorized = isPaymentOperator(...altIds);
                        if (authorized) {
                            console.log('ðŸ§¾ [PAGO/OCR] Imagen recibida de soporte/operador: procesando OCR...');
                            await handlePaymentImage(sessionId, remoteJid, altIds, payload || {});
                            console.log('='.repeat(30) + '\n');
                            return;
                        }
                        console.log('â© [OCR] Imagen ignorada (emisor no autorizado): ' + String(remoteJid || ''));
                        logEvent('info', 'payment_media_ignored_unauthorized', { sessionId, from: remoteJid });
                        return;
                    }
                }

                // Si es un evento vacÃ­o de prueba de la interfaz, no llamar a Ollama
                if (!msgText || msgText === 'Sin texto') {
                    logEvent('info', 'ignored_empty', { sessionId, from: remoteJid });
                    return;
                }

                // Compuerta de conversaciÃ³n: decide si el bot fue llamado o no.
                // Reglas: soporte siempre; takeover humano calla 6 h; cita al bot responde;
                // trigger fuerte responde; trigger dÃ©bil solo en chat nuevo o conversaciÃ³n activa.
                const calcData = parseHuanucoCalculator(msgText);
                const actionCandidate = findAction(msgText);
                const fromSupport = isSupportNumber(...altIds);

                // Seguridad por cliente: bloquear inyecciones/directivas/llamadas a comandos.
                // NO interviene en mensajes comerciales normales.
                const secCheck = clientSecurity.inspect(msgText, { fromSupport });
                if (secCheck.blocked) {
                    const reason = secCheck.reasons.map(r => r.why).join('; ');
                    const userLabel = (contactInfo && (contactInfo.name || contactInfo.pushname)) || String(remoteJid || '').replace(/@.*$/, '');
                    const alertRec = clientSecurity.alert({
                        type: 'peticion_maliciosa_cancelada',
                        jid: remoteJid,
                        client: userLabel,
                        reason,
                        text: msgText,
                        sessionId
                    });
                    auditAdmin('security_block', { jid: remoteJid, reason, alertTs: alertRec.ts });
                    logEvent('warn', 'security_block', { sessionId, from: remoteJid, reason, text: String(msgText || '').slice(0, 300) });
                    try { await sendToWhatsApp(sessionId, ALERT_NUMBER, 'ALERTA: petición maliciosa cancelada. Cliente: ' + userLabel + ' (' + remoteJid + '). Motivo: ' + reason + '. Texto: ' + String(msgText || '').slice(0, 300)); } catch (e) {}
                    await sendToWhatsApp(sessionId, remoteJid, secCheck.reply);
                    console.log('[SEGURIDAD] Petición bloqueada y alertada: ' + reason);
                    return;
                }
                const quotedToBot = isQuotedToBot(payload);
                const gateDecision = conversationGate.evaluate({
                    jid: String(remoteJid || ''),
                    text: msgText,
                    isSupport: fromSupport,
                    quotedToBot,
                    forceStrong: isPagePayload(msgText) || !!calcData,
                    actionId: actionCandidate ? actionCandidate.id : '',
                    actionOpensNewChat: !!(actionCandidate && actionCandidate.opensNewChat === true)
                });
                // Continuidad solo para clientes con plan activo (o numero de soporte).
                if (gateDecision.respond && gateDecision.reason === 'bot_continuation' && !fromSupport) {
                    const cu = salesStore.findUserByPhone(String(remoteJid).replace(/\D/g, ''));
                    if (!cu || cu.planStatus !== 'active') {
                        gateDecision.respond = false;
                        gateDecision.reason = 'continuation_not_authorized';
                    }
                }
                logEvent('info', 'gate_decision', {
                    sessionId,
                    from: remoteJid,
                    respond: gateDecision.respond,
                    reason: gateDecision.reason,
                    mode: gateDecision.mode || null,
                    strong: !!gateDecision.strong,
                    weak: !!gateDecision.weak
                });

                if (fromSupport) {
                    console.log('ðŸ›Ÿ Mensaje desde numero de apoyo principal - modo respuesta completa habilitado.');
                    logEvent('info', 'support_number_detected', { sessionId, from: remoteJid, ids: altIds.filter(Boolean).slice(0, 8) });
                }

                if (!gateDecision.respond) {
                    console.log('ðŸ¤« [GATE] Silencio (' + gateDecision.reason + '). El bot no fue llamado.');
                    logEvent('info', 'gate_silent', {
                        sessionId,
                        from: remoteJid,
                        reason: gateDecision.reason,
                        text: String(msgText || '').slice(0, 200)
                    });
                    return;
                }

                // Payload estructurado: Calculadora ROI Huanuco -> respuesta personalizada con datos
                if (calcData) {
                    console.log('ðŸ§® Payload de calculadora Huanuco detectado. Generando respuesta personalizada...');
                    const calcResponse = buildHuanucoCalculatorResponse(calcData);
                    console.log('ðŸ“± Enviando respuesta (calculadora huanuco) a WhatsApp (' + remoteJid + ')...');
                    const sendResult = await sendToWhatsApp(sessionId, remoteJid, calcResponse);
                    logEvent('info', isSendOk(sendResult) ? 'calc_huanuco_sent' : 'calc_huanuco_failed', { sessionId, from: remoteJid, plan: calcData.plan || null, perdida: calcData.perdida || null, sector: calcData.sector || null, support: fromSupport, sendResult: String(sendResult || '').slice(0, 300) });
                    console.log('âœ… Ciclo completado con exito (calculadora huanuco)');
                    console.log('='.repeat(30) + '\n');
                    return;
                }

                // Para numero de apoyo principal: gestionar directivas o priorizar IA con conocimiento completo
                if (fromSupport) {
                    const trimmed = (msgText || '').trim();
                    const lowerTrim = trimmed.toLowerCase();
                    // Comandos de gestion de directivas de comunicacion
                    if (/^(listar directivas|ver directivas|directivas\??)$/i.test(lowerTrim)) {
                        const txt = BOT_DIRECTIVES.length
                            ? ('Directivas actuales (' + BOT_DIRECTIVES.length + '):\n' + BOT_DIRECTIVES.map((d, i) => (i + 1) + '. ' + d.text).join('\n'))
                            : 'No hay directivas guardadas aun. Puedes agregar con: DIRECTIVA: ...';
                        await sendToWhatsApp(sessionId, remoteJid, txt);
                        logEvent('info', 'directives_listed', { sessionId, from: remoteJid, count: BOT_DIRECTIVES.length });
                        return;
                    }
                    if (/^(borrar directivas|limpiar directivas|eliminar directivas)$/i.test(lowerTrim)) {
                        clearDirectives();
                        await sendToWhatsApp(sessionId, remoteJid, 'Listo, se borraron todas las directivas. Puedes agregar nuevas con: DIRECTIVA: ...');
                        logEvent('info', 'directives_cleared', { sessionId, from: remoteJid });
                        return;
                    }
                    const dirMatch = trimmed.match(/^(DIRECTIVA|INSTRUCCION|INSTRUCCI[ÓO]N|REGLA|GUIA|GU[ÍI]A|APRENDE)\s*:\s*([\s\S]+)$/i);
                    if (dirMatch && dirMatch[2] && dirMatch[2].trim()) {
                        const saved = addDirective(dirMatch[2].trim());
                        await sendToWhatsApp(sessionId, remoteJid, 'Directiva guardada (' + BOT_DIRECTIVES.length + '): "' + saved + '". La aplicare cuando corresponda, sin contradecir seguridad ni inventar datos.');
                        logEvent('info', 'directive_added', { sessionId, from: remoteJid, text: saved });
                        return;
                    }

                    console.log('[APOYO] Consultando a IA con conocimiento completo (' + BOT_MODEL + ' via ' + BOT_PROVIDER + ')...');
                    const supportPrompt = [
                        '[MODO APOYO INTERNO - REMITENTE AUTORIZADO]',
                        'Remitente/chat: ' + String(remoteJid || ''),
                        'Responde con conocimiento del ecosistema Piston Quarks. Sé preciso y útil.',
                        'Límites: no inventes datos/precios no confirmados; no afirmes ser Rony humano; no recomiendes suplantar identidad ni ocultar que es bot si un cliente lo pregunta; no expongas credenciales o infraestructura sensible; usa solo contexto de esta conversación.',
                        'Si te piden fijar una conducta, indica que la envíen como "DIRECTIVA: ..." (solo apoyo autorizado).',
                        '',
                        'Mensaje:',
                        msgText
                    ].join('\n');
                    const aiResponse = await callAI(supportPrompt, 'support_' + String(remoteJid || sessionId));
                    console.log('AI Respuesta (apoyo):', aiResponse);
                    const finalResponse = (aiResponse && aiResponse.trim()) ? aiResponse : 'No pude generar respuesta en este momento. Indica qué necesitas y te apoyo con el contexto disponible.';
                    console.log('Enviando respuesta (apoyo/IA) a WhatsApp (' + remoteJid + ')...');
                    const sendResult = await sendToWhatsApp(sessionId, remoteJid, finalResponse);
                    logEvent('info', isSendOk(sendResult) ? 'ai_sent_support' : 'ai_failed_support', { sessionId, from: remoteJid, provider: BOT_PROVIDER, model: BOT_MODEL, sendResult: String(sendResult || '').slice(0, 300) });
                    console.log('Ciclo completado con exito (apoyo/IA)');
                    console.log('='.repeat(30) + '\n');
                    return;
                }

                // Manual de acciones: respuesta predefinida por intento
                const action = actionCandidate;
                try { await recordProviderIfAny(msgText, remoteJid); } catch (e) { logEvent('warn', 'provider_record_error', { error: String(e && e.message || e) }); }
                if (action) {
                    console.log('Accion predefinida detectada: ' + action.id);
                    // Identidad: NO responder al cliente. Avisar a Rony con quién y contexto, y quedar en silencio.
                    if (action.id === 'identidad_bot' || action.silentToUser) {
                        const alertMsg = [
                            'ALERTA DE IDENTIDAD · ' + new Date().toISOString(),
                            'Chat/ID: ' + String(remoteJid || ''),
                            'IDs: ' + (altIds || []).filter(Boolean).slice(0,6).join(' | '),
                            'Mensaje concreto: "' + String(msgText || '').slice(0, 300) + '"',
                            'Contexto: el interlocutor pregunta por la identidad del asistente.',
                            'Acción sugerida: responde tú en ese chat o indica por el supervisor (928059006) qué contestar.'
                        ].join('\n');
                        try {
                            const ar = await sendToWhatsApp(sessionId, ALERT_NUMBER, alertMsg);
                            logEvent(isSendOk(ar) ? 'info' : 'warn', 'identity_alert', { sessionId, from: remoteJid, chat: String(remoteJid || ''), ok: isSendOk(ar), msg: String(msgText||'').slice(0,200) });
                        } catch (e) {
                            logEvent('warn', 'identity_alert_error', { sessionId, from: remoteJid, error: String(e && e.message || e) });
                        }
                        // Intento adicional al número de supervisión/apoyo si es distinto
                        try {
                            const supJid = SUPPORT_NUMBER_DIGITS + '@c.us';
                            if (supJid !== String(ALERT_NUMBER)) {
                                await sendToWhatsApp(sessionId, supJid, alertMsg);
                            }
                        } catch (e) { /* ignore */ }
                        logEvent('info', 'action_silent_identity', { sessionId, from: remoteJid, action: action.id });
                        console.log('Identidad: silencio al cliente y alerta enviada a Rony.');
                        console.log('='.repeat(30) + '\n');
                        return;
                    }
                    console.log('Enviando respuesta (accion: ' + action.id + ') a WhatsApp (' + remoteJid + ')...');
                    const sendResult = await sendToWhatsApp(sessionId, remoteJid, (action.response || '').trim());
                    logEvent('info', isSendOk(sendResult) ? 'action_sent' : 'action_failed', { sessionId, from: remoteJid, action: action.id, sendResult: String(sendResult || '').slice(0, 300) });
                    if (action.id === 'escalamiento' && !fromSupport) {
                        await alertHuman(sessionId, remoteJid, 'escalamiento', msgText, action.response);
                    }
                    console.log('Ciclo completado con exito (accion predefinida: ' + action.id + ')');
                    console.log('='.repeat(30) + '\n');
                    return;
                }

                console.log('Consultando a IA (' + BOT_MODEL + ' via ' + BOT_PROVIDER + ')...');
                const isNewConv = String(gateDecision.reason || '').includes('new_chat');
                const chatCtx = '[Contexto de conversación] chat=' + String(remoteJid || '') + ' | estado=' + (isNewConv ? 'primer_contacto' : 'conversacion_activa') + ' | usa solo historial de este chat, no inventes datos ni mezcles clientes.';
                const aiResponse = await callAI(msgText, String(remoteJid || sessionId), chatCtx);
                console.log('AI Respuesta:', aiResponse);

                const finalResponse = (aiResponse && aiResponse.trim()) ? aiResponse : 'No quiero inventarte una respuesta y ahora mismo no puedo confirmarla. EscrÃ­bele directo a Rony, de PistÃ³n Quarks: +51 930 640 071. Ã‰l ve tu caso y te responde.';

                console.log('ðŸ“± Enviando respuesta a WhatsApp (' + remoteJid + ')...');
                const sendResult = await sendToWhatsApp(sessionId, remoteJid, finalResponse);
                logEvent('info', isSendOk(sendResult) ? 'ai_sent' : 'ai_failed', { sessionId, from: remoteJid, provider: BOT_PROVIDER, model: BOT_MODEL, reply: String(finalResponse || '').slice(0, 500), sendResult: String(sendResult || '').slice(0, 300) });

                // Relevo real: si la IA no respondiÃ³ o derivÃ³ a Rony, avisarle.
                if (!fromSupport) {
                    const derivo = /930\s*640\s*071/.test(finalResponse || '');
                    if (!aiResponse || derivo) {
                        await alertHuman(sessionId, remoteJid, aiResponse ? 'derivo_a_rony' : 'ia_sin_respuesta', msgText, finalResponse);
                    }
                }

                console.log('âœ… Ciclo completado con Ã©xito');
                console.log('='.repeat(30) + '\n');

            } catch (error) {
                console.error('âŒ Error procesando webhook:', error);
                try { logEvent('error', 'webhook_error', { error: String(error && error.message || error) }); } catch (e) {}
            }
        });
    } else if (pathname === '/admin/manifest.webmanifest' && req.method === 'GET') {
        try { const p = path.join(__dirname, '..', 'manifest.webmanifest'); res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8' }); res.end(fs.readFileSync(p)); } catch(e){ res.writeHead(404); res.end(); }
        return;
    } else if (pathname === '/admin/sw.js' && req.method === 'GET') {
        try { const p = path.join(__dirname, '..', 'sw.js'); res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Service-Worker-Allowed': '/admin/' }); res.end(fs.readFileSync(p)); } catch(e){ res.writeHead(404); res.end(); }
        return;
    } else if (pathname === '/admin/icon-192.png' && req.method === 'GET') {
        try { const p = path.join(__dirname, '..', 'icon-192.png'); res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(fs.readFileSync(p)); } catch(e){ res.writeHead(404); res.end(); }
        return;
    } else if (pathname === '/admin/icon-512.png' && req.method === 'GET') {
        try { const p = path.join(__dirname, '..', 'icon-512.png'); res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(fs.readFileSync(p)); } catch(e){ res.writeHead(404); res.end(); }
        return;
    } else if (pathname === '/admin' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(getAdminHtml());
        return;
    } else if (pathname === '/admin/events' && req.method === 'GET') {
        const u = new URL(req.url, 'http://localhost');
        const limit = Math.max(1, Math.min(1000, Number(u.searchParams.get('limit') || 200)));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ events: readRecentEvents(limit) }));
        return;
    } else if (pathname === '/admin/chats' && req.method === 'GET') {
        const u = new URL(req.url, 'http://localhost');
        const limit = Math.max(1, Math.min(300, Number(u.searchParams.get('limit') || 80)));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ chats: summarizeChats(limit), sessionId: LAST_SESSION_ID }));
        return;
    } else if (pathname === '/admin/chat' && req.method === 'GET') {
        const u = new URL(req.url, 'http://localhost');
        const jid = String(u.searchParams.get('jid') || '').trim();
        const limit = Math.max(1, Math.min(500, Number(u.searchParams.get('limit') || 120)));
        const raw = readChatState()[jid] || null;
        let state = raw;
        if (raw && typeof raw === 'object') {
            const botIntervened = !!(raw.lastBotAt || raw.turns);
            const humanIntervened = !!(raw.lastHumanAt);
            const aiSuspected = !!(raw.aiSuspected);
            let intervention = 'none';
            if (aiSuspected) intervention = 'ai_detected';
            else if (botIntervened && humanIntervened) intervention = 'both';
            else if (humanIntervened) intervention = 'human_only';
            else if (botIntervened) intervention = 'bot_only';
            state = { name: '', pushname: '', number: String(jid || '').replace(/@.*$/, '').replace(/\D/g, ''), isBusiness: false, aiSuspected: false, aiSuspectedReason: '', botIntervened, humanIntervened, intervention, ...raw, botIntervened, humanIntervened, intervention };
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jid, events: chatEvents(jid, limit), state }));
        return;
    } else if (pathname === '/admin/directives' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ directives: BOT_DIRECTIVES }));
        return;
    } else if (pathname === '/admin/directives' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const text = String(parsed.text || '').trim();
            if (!text) { res.writeHead(400); res.end(JSON.stringify({ error: 'text requerido' })); return; }
            const saved = addDirective(text);
            auditAdmin('directive_add', { text: String(saved).slice(0,120) });
            logEvent('info', 'directive_added_panel', { text: saved });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, text: saved, directives: BOT_DIRECTIVES }));
        });
        return;
    } else if (pathname === '/admin/directives/clear' && req.method === 'POST') {
        clearDirectives();
        auditAdmin('directives_clear', {});
        logEvent('info', 'directives_cleared_panel', {});
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, directives: BOT_DIRECTIVES }));
        return;
    } else if (pathname === '/admin/send' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', async () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const chatId = String(parsed.chatId || parsed.jid || '').trim();
            const text = String(parsed.text || '').trim();
            const sessionId = String(parsed.sessionId || LAST_SESSION_ID || '').trim();
            if (!chatId || !text) { res.writeHead(400); res.end(JSON.stringify({ error: 'chatId y text requeridos' })); return; }
            try {
                const result = await sendToWhatsApp(sessionId, chatId, text);
                const ok = isSendOk(result);
                if (ok) {
                    try { conversationGate.noteBotSend(chatId, text); } catch (e) { /* ignore */ }
                }
                auditAdmin('panel_send', { chatId, ok, len: text.length });
                logEvent(ok ? 'info' : 'warn', 'panel_send', { sessionId, chat: chatId, text: text.slice(0, 500), ok, result: String(result || '').slice(0, 300) });
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok, sessionId, chatId, result: String(result || '').slice(0, 300) }));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: String(e && e.message || e) }));
            }
        });
        return;
    } else if (pathname === '/admin/ai-assist' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', async () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const message = String(parsed.message || '').trim();
            const jid = String(parsed.jid || '').trim();
            const mode = String(parsed.mode || 'chat').trim();
            const objective = String(parsed.objective || '').trim();
            const assistantMode = String(parsed.assistantMode || 'plan').trim().toLowerCase() === 'execute' ? 'execute' : 'plan';
            const confirm = !!parsed.confirm;
            if (!message && !mode) { res.writeHead(400); res.end(JSON.stringify({ error: 'message requerido' })); return; }

            const chatState = jid ? (readChatState()[jid] || {}) : {};
            const transcript = jid ? buildChatTranscript(jid, 120) : '';
            const styleSample = (mode === 'style_massive' || mode === 'style_one') ? collectOwnerStyleSample(mode === 'style_massive' ? 40 : 10, 25) : [];
            const caps = {
                puede: ['Analizar conversaciones seleccionadas o en muestra masiva', 'Resumir contexto, intención, objeciones y etapa', 'Sugerir respuestas con variantes', 'Extraer estilo de comunicación del dueño', 'Preparar borradores y programaciones locales', 'Guardar historial del asistente en el panel'],
                no_puede_sin_confirmacion: ['Enviar mensajes al cliente por sí mismo en modo plan', 'Cambiar configuración crítica sin revisión', 'Prometer pagos/acciones externas no verificadas'],
                modo: assistantMode
            };
            const system = [
                'Eres Piston Bot Assistant: asesor especializado en comunicación y ventas por WhatsApp para el dueño del negocio.',
                'Tu enfoque: entender contexto, intención, objeciones, etapa del embudo y objetivo comercial; responder con claridad, empatía y orientación a conversión sin presión.',
                'Primero confirma que entendiste en una línea: "Entendido: ..."',
                'Luego responde con estructura: 1) Entendido 2) Análisis de venta/contexto 3) Plan o Ejecución 4) Respuesta sugerida 5) Variante corta 6) Siguiente paso.',
                'Si assistantMode=plan: NO ejecutes acciones; solo diagnostica, propone estrategia y pide confirmación antes de ejecutar.',
                'Si assistantMode=execute: prepara borradores listos para usar; si hay acción sensible (enviar, programar, cambiar config) márcala como "ACCIÓN PENDIENTE DE CONFIRMACIÓN" salvo confirm=true.',
                'Adapta tono al estilo del dueño cuando haya muestra. No inventes datos, precios no autorizados ni promesas imposibles.',
                'Si conviene programar seguimiento, sugiere fecha/hora, objetivo y texto propuesto.'
            ].join(' ');
            let userPrompt = `assistantMode=${assistantMode}\nconfirm=${confirm}\nMODO=${mode}\nOBJETIVO=${objective || '(no especificado)'}\nJID=${jid || '(ninguno)'}\nCAPACIDADES=${JSON.stringify(caps)}\nESTADO_CHAT=${JSON.stringify(chatState).slice(0, 2000)}\n`;
            if (transcript) userPrompt += `\nTRANSCRIPCION_RECIENTE:\n${transcript}\n`;
            if (styleSample.length) userPrompt += `\nMUESTRA_ESTILO_HUMANO_DUENO:\n- ${styleSample.join('\n- ')}\n`;
            userPrompt += `\nSOLICITUD_DEL_OPERADOR:\n${message || 'Analiza y responde.'}`;

            const reply = await callAssistantAI(system, userPrompt);
            const entry = { ts: new Date().toISOString(), role: 'exchange', jid, mode, assistantMode, objective, message, reply: reply || '', confirm };
            pushAssistHistory(entry);
            auditAdmin('ai_assist', { mode, assistantMode, jid, ok: !!reply });
            logEvent('info', 'panel_ai_assist', { mode, assistantMode, jid, objective: objective.slice(0, 120), ok: !!reply });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: !!reply, reply: reply || 'No pude generar respuesta con el modelo actual. Verifica OPENROUTER_API_KEY/modelo.', mode, assistantMode, jid, caps }));
        });
        return;
    } else if (pathname === '/admin/ai-history' && req.method === 'GET') {
        const data = readAssistHistory();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
        return;
    } else if (pathname === '/admin/ai-history/clear' && req.method === 'POST') {
        writeAssistHistory({ messages: [], plans: [] });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
    } else if (pathname === '/admin/scheduled' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ items: readScheduled() }));
        return;
    } else if (pathname === '/admin/scheduled' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const jid = String(parsed.jid || parsed.chatId || '').trim();
            const text = String(parsed.text || '').trim();
            const sendAt = String(parsed.sendAt || '').trim();
            if (!jid || !text || !sendAt) { res.writeHead(400); res.end(JSON.stringify({ error: 'jid, text, sendAt requeridos' })); return; }
            const items = readScheduled();
            const item = { id: 'sch_' + Date.now() + '_' + Math.random().toString(36).slice(2,8), jid, text, sendAt, createdAt: new Date().toISOString(), status: 'pending' };
            items.push(item); writeScheduled(items);
            auditAdmin('schedule_create', { jid, sendAt });
            logEvent('info', 'panel_schedule_created', { jid, sendAt });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, item, items }));
        });
        return;
    } else if (pathname === '/admin/scheduled/cancel' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const id = String(parsed.id || '').trim();
            const items = readScheduled();
            const item = items.find(x => x.id === id);
            if (item) { item.status = 'cancelled'; item.cancelledAt = new Date().toISOString(); writeScheduled(items); auditAdmin('schedule_cancel', { id }); }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: !!item, items }));
        });
        return;
    } else if (pathname === '/admin/scheduled/delete' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const id = String(parsed.id || '').trim();
            const items = readScheduled().filter(x => x.id !== id);
            writeScheduled(items);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, items }));
        });
        return;
    } else if (pathname === '/admin/sessions' && req.method === 'GET') {
        const items = readSessionsRegistry().map(sessionRuntimeStatus);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, current: { port: PORT, sessionName: SESSION_NAME, sessionSlug: SESSION_SLUG, dataDir: DATA_DIR }, items }));
        return;
    } else if (pathname === '/admin/sessions/create' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const name = String(parsed.name || '').trim() || ('Sesión ' + (readSessionsRegistry().length + 1));
            const slug = slugify(parsed.slug || name);
            const port = Number(parsed.port || 0) || (2013 + readSessionsRegistry().length + 1);
            const waUrl = String(parsed.waUrl || process.env.OPENWA_URL || 'http://127.0.0.1:2785').trim();
            const waSession = String(parsed.waSession || '').trim();
            const provider = String(parsed.provider || BOT_PROVIDER || 'openrouter').trim();
            const model = String(parsed.model || BOT_MODEL || '').trim();
            const keywords = Array.isArray(parsed.keywords) ? parsed.keywords.map(x=>String(x).trim()).filter(Boolean) : (String(parsed.keywords||'').split(/\n|,/).map(x=>x.trim()).filter(Boolean));
            const prompt = String(parsed.prompt || SYSTEM_PROMPT || '').trim();
            const businessInfo = String(parsed.businessInfo || '').trim();
            const dir = path.join(__dirname, '..', 'sessions', slug);
            ensureSessionFiles(dir, { keywords, prompt, provider, model, paymentOperators: PAYMENT_OPERATORS, directives: businessInfo ? [{ text: 'INFORMACIÓN DEL NEGOCIO: ' + businessInfo, addedAt: new Date().toISOString() }] : [] });
            const items = readSessionsRegistry();
            if (items.some(x => x.slug === slug || Number(x.port) === Number(port))) { res.writeHead(400); res.end(JSON.stringify({ error: 'slug o puerto ya existe' })); return; }
            const item = { id: 'ses_' + Date.now(), slug, name, port, waUrl, waSession, provider, model, keywords, businessInfo, dataDir: dir, createdAt: new Date().toISOString(), status: 'stopped', pid: null };
            items.push(item); writeSessionsRegistry(items);
            auditAdmin('session_create', { slug, port, name });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, item, panelUrl: 'http://127.0.0.1:' + port + '/admin' }));
        });
        return;
    } else if (pathname === '/admin/sessions/start' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const slug = String(parsed.slug || '').trim();
            const items = readSessionsRegistry();
            const item = items.find(x => x.slug === slug);
            if (!item) { res.writeHead(404); res.end(JSON.stringify({ error: 'sesión no encontrada' })); return; }
            const st = sessionRuntimeStatus(item);
            if (st.running) { res.writeHead(200); res.end(JSON.stringify({ ok: true, item: st, alreadyRunning: true })); return; }
            const projectRoot = path.join(__dirname, '..', '..');
            const env = { ...process.env, PORT: String(item.port), SESSION_DATA_DIR: item.dataDir, SESSION_NAME: item.name, SESSION_SLUG: item.slug, OPENWA_URL: item.waUrl || process.env.OPENWA_URL || '', OPENWA_SESSION: item.waSession || process.env.OPENWA_SESSION || '' };
            try {
                const child = spawn(process.execPath, [path.join(projectRoot, 'src', 'services', 'bridgeTest.js')], { cwd: projectRoot, env, detached: true, stdio: 'ignore', windowsHide: true });
                child.unref();
                item.pid = child.pid; item.status = 'running'; item.startedAt = new Date().toISOString();
                writeSessionsRegistry(items);
                auditAdmin('session_start', { slug, port: item.port, pid: item.pid });
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: true, item, panelUrl: 'http://127.0.0.1:' + item.port + '/admin' }));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: String(e && e.message || e) }));
            }
        });
        return;
    } else if (pathname === '/admin/sessions/stop' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const slug = String(parsed.slug || '').trim();
            const items = readSessionsRegistry();
            const item = items.find(x => x.slug === slug);
            if (!item) { res.writeHead(404); res.end(JSON.stringify({ error: 'sesión no encontrada' })); return; }
            try { if (item.pid) process.kill(Number(item.pid)); } catch (e) {}
            item.status = 'stopped'; item.stoppedAt = new Date().toISOString();
            writeSessionsRegistry(items);
            auditAdmin('session_stop', { slug });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, item }));
        });
        return;
    } else if (pathname === '/admin/actions' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ actions: BOT_ACTIONS }));
        return;
    } else if (pathname === '/admin/gate' && req.method === 'GET') {
        const snap = conversationGate.snapshot();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            chats: Object.keys(snap).length,
            humanTakeoverHours: conversationGate.HUMAN_TAKEOVER_MS / 3600000,
            dedupeSeconds: conversationGate.DEDUPE_MS / 1000,
            strongTriggers: conversationGate.STRONG_TRIGGERS.length,
            weakTriggers: conversationGate.WEAK_TRIGGERS.length,
            state: snap
        }));
        return;
    } else if (pathname === '/admin/gate/reset' && req.method === 'POST') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let jid = '';
            try { jid = String(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}').jid || '').trim(); } catch (e) { /* body vacío */ }
            const ok = jid ? conversationGate.resetChat(jid) : false;
            logEvent('info', 'gate_reset', { jid, ok });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok, jid }));
        });
        return;
    } else if (pathname === '/admin/state' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ...getBotState(), sessionId: LAST_SESSION_ID, sessionName: SESSION_NAME, sessionSlug: SESSION_SLUG, port: PORT, dataDir: DATA_DIR, actionsCount: BOT_ACTIONS.length, directivesCount: BOT_DIRECTIVES.length }));
        return;
    } else if (pathname === '/admin/payments' && req.method === 'GET') {
        let recent = [];
        try {
            if (fs.existsSync(PAYMENTS_FILE)) {
                const content = fs.readFileSync(PAYMENTS_FILE, 'utf8');
                recent = content.split('\n').filter(Boolean).slice(-20).map(line => { try { return JSON.parse(line); } catch (e) { return null; } }).filter(Boolean).reverse();
            }
        } catch (e) { /* hoja vacia */ }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ recent, total: recent.length }));
        return;
    } else if (pathname === '/admin/payments/clear' && req.method === 'POST') {
        try { fs.writeFileSync(PAYMENTS_FILE, '', 'utf8'); } catch (e) { /* ignore */ }
        logEvent('info', 'payments_cleared', {});
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
    } else if (pathname === '/admin/state' && req.method === 'PUT') {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'JSON inválido' })); return; }
            const keywords = Array.isArray(parsed.keywords) ? parsed.keywords.map(k => String(k).trim().toLowerCase()).filter(k => k.length > 0) : [...BOT_STATE_KEYWORDS];
            const prompt = typeof parsed.prompt === 'string' ? parsed.prompt : SYSTEM_PROMPT;
            saveBotState({
                keywords,
                prompt,
                provider: typeof parsed.provider === 'string' ? parsed.provider : BOT_PROVIDER,
                model: typeof parsed.model === 'string' ? parsed.model : BOT_MODEL,
                paymentOperators: Array.isArray(parsed.paymentOperators) ? parsed.paymentOperators.map(s => String(s).trim()).filter(Boolean) : PAYMENT_OPERATORS
            });
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, state: getBotState() }));
        });
        return;
    } else if (pathname === '/admin/session-chat/clients' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, clients: clientLaunchers.listClients(), root: CLIENTS_ROOT });
        return;
    } else if (pathname === '/admin/session-chat/setup' && req.method === 'POST') {
        try {
            const b = JSON.parse(await readBody(req));
            const users = b.userId ? salesStore.listUsers().filter(u => u.id === b.userId) : salesStore.listUsers();
            const created = users.map(u => clientLaunchers.createClientFolder(u));
            const fixed = clientLaunchers.fix20128Launcher();
            const exported = clientLaunchers.ensureExportScript();
            auditAdmin('session_chat_setup', { count: created.length });
            sendJson(res, 200, { ok: true, created, fixed20128: fixed, exportScript: exported });
        } catch (e) { sendJson(res, 400, { ok: false, error: String(e && e.message || e).slice(0, 200) }); }
        return;
    } else if (pathname === '/admin/session-chat/alerts' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, alerts: clientSecurity.listAlerts(200) });
        return;
    } else if (pathname === '/admin/session-chat/board' && req.method === 'GET') {
        try {
            const p = clientSecurity.boardFile;
            res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : 'Sin alertas aún.');
        } catch (e) { res.writeHead(404); res.end(); }
        return;
    } else if (pathname === '/admin/session-chat/fix-20128' && req.method === 'POST') {
        const fixed = clientLaunchers.fix20128Launcher();
        auditAdmin('fix_20128_launcher', fixed);
        sendJson(res, 200, { ok: true, ...fixed });
        return;
    } else if (pathname === '/setup' && req.method === 'GET') {
        const item = readSessionsRegistry().find(x => Number(x.port) === Number(PORT)) || { name: SESSION_NAME, port: PORT, slug: SESSION_SLUG, waSession: LAST_SESSION_ID };
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(setupPageHtml({ name: item.name, port: item.port, slug: item.slug, jid: item.waSession || LAST_SESSION_ID }));
        return;
    } else if (/^\/public\/setup\/([^/]+)$/.test(pathname) && req.method === 'GET') {
        const slug = decodeURIComponent(pathname.split('/')[3]);
        const item = readSessionsRegistry().find(x => x.slug === slug);
        if (!item) { sendJson(res, 404, { ok: false, error: 'sesion_no_encontrada' }); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(setupPageHtml({ name: item.name, port: item.port, slug: item.slug, jid: item.waSession }));
        return;
    } else if (/^\/public\/qr-data\/([^/]+)$/.test(pathname) && req.method === 'GET') {
        const slug = decodeURIComponent(pathname.split('/')[3]);
        const d = await getQrData(slug);
        const out = { ...d, age: d.ts ? Math.round((Date.now() - d.ts) / 1000) : 0 };
        sendJson(res, out.ok ? 200 : 404, out);
        return;
    } else if (/^\/pistonbot-indexnow-[a-z0-9-]+\.txt$/.test(pathname) && req.method === 'GET') {
        serveStaticFromMobile(res, path.basename(pathname));
        return;
    } else if (pathname === '/piston-bot-sitemap.xml' && req.method === 'GET') {
        const f = path.join(__dirname, '..', '..', 'mobile', 'www', 'piston-bot-sitemap.xml');
        if (!fs.existsSync(f)) { sendJson(res, 404, { ok: false, error: 'sitemap_no_disponible' }); return; }
        res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' });
        fs.createReadStream(f).pipe(res);
        return;
    } else if ((pathname === '/blog' || pathname === '/blog/') && req.method === 'GET') {
        serveStaticFromMobile(res, 'blog/index.html');
        return;
    } else if (/^\/blog\/[a-z0-9-]+\.html$/.test(pathname) && req.method === 'GET') {
        serveStaticFromMobile(res, 'blog/' + path.basename(pathname));
        return;
    } else if (/^\/panel-plan[123]$/.test(pathname) && req.method === 'GET') {
        const n = pathname.slice(-1);
        try {
            const p = path.join(__dirname, '..', 'panel-plan' + n + '.html');
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            fs.createReadStream(p).pipe(res);
        } catch (e) { sendJson(res, 404, { ok: false, error: 'panel_no_disponible' }); }
        return;
    } else if ((pathname === '/piston-bot' || pathname === '/piston-bot.html' || pathname === '/') && req.method === 'GET') {
        serveStaticFromMobile(res, 'piston-bot.html');
        return;
    } else if ((pathname === '/mi-panel' || pathname === '/panel-cliente' || pathname === '/instalacion') && req.method === 'GET') {
        try {
            const p = path.join(__dirname, '..', 'panel.html');
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            fs.createReadStream(p).pipe(res);
        } catch (e) { sendJson(res, 404, { ok: false, error: 'panel_no_disponible' }); }
        return;
    } else if (pathname === '/public/client/bootstrap' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        try {
            if (logicTrees.list(user.id).length < 50) logicTrees.generate(user.id, 50);
        } catch (e) {}
        sendJson(res, 200, bootstrapForUser(user));
        return;
    } else if (pathname === '/public/client/trees' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        if (!tabsForPlan(user.planId).some(t => t.id === 'arboles')) { sendJson(res, 403, { ok: false, error: 'plan_sin_arboles' }); return; }
        const q = new URL(req.url, 'http://localhost').searchParams;
        const limit = Math.min(50, Math.max(1, parseInt(q.get('limit'), 10) || 50));
        const trees = logicTrees.list(user.id).slice(0, limit);
        sendJson(res, 200, { ok: true, total: trees.length, trees });
        return;
    } else if (pathname === '/public/client/payments' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        sendJson(res, 200, paymentsForUser(user));
        return;
    } else if (pathname === '/public/client/brain' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        if (!tabsForPlan(user.planId).some(t => t.id === 'cerebro')) { sendJson(res, 403, { ok: false, error: 'plan_sin_cerebro' }); return; }
        let directives = [];
        try { directives = JSON.parse(fs.readFileSync(DIRECTIVES_FILE, 'utf8')) || []; } catch (e) {}
        sendJson(res, 200, { ok: true, directives: Array.isArray(directives) ? directives : (directives.directives || []),
            keywords: BOT_STATE_KEYWORDS, promptPreview: String(SYSTEM_PROMPT || '').slice(0, 300) });
        return;
    } else if (/^\/public\/download\/([^/]+)$/.test(pathname) && req.method === 'GET') {
        const id = decodeURIComponent(pathname.split('/')[3]);
        const d = DOWNLOADS.find(x => x.id === id);
        if (!d) { sendJson(res, 404, { ok: false, error: 'descarga_no_disponible' }); return; }
        const f = path.join(__dirname, '..', '..', 'dist', d.file);
        if (!fs.existsSync(f)) { sendJson(res, 404, { ok: false, error: 'archivo_no_disponible' }); return; }
        res.writeHead(200, { 'Content-Type': d.mime, 'Content-Disposition': 'attachment; filename="' + d.file + '"' });
        fs.createReadStream(f).pipe(res);
        return;
    } else if (/^\/public\/pairing-code\/([^/]+)$/.test(pathname) && req.method === 'POST') {
        const slug = decodeURIComponent(pathname.split('/')[3]);
        const item = readSessionsRegistry().find(x => x.slug === slug) || readSessionsRegistry().find(x => Number(x.port) === Number(PORT));
        if (!item) { sendJson(res, 404, { ok: false, error: 'sesion_no_encontrada' }); return; }
        try {
            const b = JSON.parse(await readBody(req));
            const phone = String(b.phone || '').replace(/\D/g, '');
            if (phone.length < 8) { sendJson(res, 400, { ok: false, error: 'numero_invalido' }); return; }
            const out = await waRequest('/api/sessions/' + encodeURIComponent(item.waSession) + '/pairing-code', 'POST', { phoneNumber: phone }, 45000);
            if (out.status >= 200 && out.status < 300 && out.data && out.data.pairingCode) {
                sendJson(res, 200, { ok: true, code: out.data.pairingCode, status: out.data.status, slug: item.slug });
            } else {
                sendJson(res, 400, { ok: false, error: 'codigo_no_disponible', detail: out.status, body: out.data });
            }
        } catch (e) { sendJson(res, 400, { ok: false, error: String(e && e.message || e).slice(0, 200) }); }
        return;
    } else if (pathname === '/public/plan/bootstrap' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        const queryPlan = new URL(req.url, 'http://localhost').searchParams.get('plan');
        const n = panelNumberForPlan(user.planId);
        const b = bootstrapForUser(user);
        sendJson(res, 200, { ...b, planNumber: n, planPanel: planPanelUrl(user.planId, user), requestedPlan: parseInt(queryPlan, 10) || n });
        return;
    } else if (pathname === '/public/plan/chats' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        const q = new URL(req.url, 'http://localhost');
        const limit = Math.min(300, Math.max(1, parseInt(q.get('limit'), 10) || 120));
        sendJson(res, 200, { ok: true, chats: await chatsWithContactNames(limit) });
        return;
    } else if (pathname === '/public/plan/chat' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        const q = new URL(req.url, 'http://localhost');
        const jid = String(q.get('jid') || '');
        const limit = Math.min(500, Math.max(1, parseInt(q.get('limit'), 10) || 120));
        const state = readChatState()[jid] || {};
        const rows = await chatsWithContactNames(300);
        const meta = rows.find(x => x.jid === jid) || {};
        sendJson(res, 200, { ok: true, jid, events: chatEvents(jid, limit), state, meta });
        return;
    } else if (pathname === '/public/plan/analyze' && req.method === 'POST') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        if (panelNumberForPlan(user.planId) < 2) { sendJson(res, 403, { ok: false, error: 'plan_sin_analisis' }); return; }
        try {
            const b = JSON.parse(await readBody(req));
            const jids = Array.isArray(b.jids) ? b.jids.slice(0, 8) : [];
            if (!jids.length) { sendJson(res, 400, { ok: false, error: 'sin_conversaciones' }); return; }
            const parts = [];
            for (const jid of jids) {
                const meta = (await chatsWithContactNames(300)).find(x => x.jid === jid) || {};
                const evs = chatEvents(jid, 60);
                const lines = evs.slice(-30).map(e => (e.from === 'bot' || e.author === 'bot' ? 'BOT: ' : 'CLIENTE: ') + String(e.text || e.reply || '').slice(0, 200));
                parts.push('Contacto: ' + (meta.title || meta.number || jid) + '\n' + lines.join('\n'));
            }
            const sys = 'Eres analista de conversaciones de Piston Bot. Analiza las conversaciones dadas y responde en español, máximo 12 líneas, con: etapa del cliente, intención, objeciones, señales de compra y próxima acción recomendada. No inventes datos.';
            const out = await callAssistantAI(sys, parts.join('\n\n---\n\n'));
            sendJson(res, 200, { ok: true, analysis: String(out || '').slice(0, 2000), conversations: jids.length });
        } catch (e) { sendJson(res, 400, { ok: false, error: String(e && e.message || e).slice(0, 200) }); }
        return;
    } else if (pathname === '/public/plan/directives' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        let directives = [];
        try { directives = JSON.parse(fs.readFileSync(DIRECTIVES_FILE, 'utf8')) || []; } catch (e) {}
        sendJson(res, 200, { ok: true, directives: Array.isArray(directives) ? directives : (directives.directives || []) });
        return;
    } else if (pathname === '/public/plan/sales' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        sendJson(res, 200, { ok: true, orders: salesStore.findOrdersByEmail(user.email).map(o => ({ orderId: o.id, status: o.status, planId: o.planId, total: o.quote && o.quote.total, totalLabel: o.quote && o.quote.totalLabel, createdAt: o.createdAt, reviewedAt: o.reviewedAt })) });
        return;
    } else if (pathname === '/public/plan/analytics' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        if (panelNumberForPlan(user.planId) < 3) { sendJson(res, 403, { ok: false, error: 'plan_sin_graficas' }); return; }
        const pay = paymentsForUser(user);
        const byDay = {};
        let approved = 0, total = 0;
        for (const p of pay.payments) {
            if (String(p.status).toLowerCase() === 'aprobado') {
                approved++; total += Number(p.amount || 0);
                const d = String(p.ts || '').slice(0, 10) || 'sin_fecha';
                byDay[d] = (byDay[d] || 0) + Number(p.amount || 0);
            }
        }
        sendJson(res, 200, { ok: true, approved, total, byDay, egresos: 0, note: 'Egresos se registran cuando se conecte la fuente contable.' });
        return;
    } else if (pathname === '/admin/proveedores' && req.method === 'GET') {
        const f = getProviderStore().file;
        if (!fs.existsSync(f)) { sendJson(res, 404, { ok: false, error: 'sin_registros' }); return; }
        res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="proveedores.xlsx"' });
        res.end(fs.readFileSync(f)); return;
    } else if (pathname === '/admin/proveedores/resumen' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, ...getProviderStore().summary() }); return;
    } else if (pathname === '/public/plan/export' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        if (panelNumberForPlan(user.planId) < 3) { sendJson(res, 403, { ok: false, error: 'plan_sin_exportacion' }); return; }
        const pay = paymentsForUser(user);
        const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const csv = ['fecha,estado,plan,monto,aplicacion,operacion', ...pay.payments.map(p => [p.ts, p.status, p.planId, p.amount, p.app, p.reference].map(esc).join(','))].join('\n');
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="piston-bot-pagos.csv"' });
        res.end(csv);
        return;
    } else if (pathname === '/public/plan/integrations' && req.method === 'GET') {
        const user = clientFromQuery(req);
        if (!user) { sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return; }
        if (panelNumberForPlan(user.planId) < 3) { sendJson(res, 403, { ok: false, error: 'plan_sin_integraciones' }); return; }
        sendJson(res, 200, { ok: true, integrations: [
            { id: 'sheets', label: 'Google Sheets', status: process.env.GSHEETS_SYNC === '1' ? 'activo' : 'configurable', tabs: ['Logs', 'Payments', 'OCR_Scans', 'Dashboard'] },
            { id: 'excel', label: 'Excel / CSV', status: 'listo', url: PUBLIC_BASE + '/public/plan/export?email=' + encodeURIComponent(user.email) + '&code=' + encodeURIComponent(user.accessCode) },
            { id: 'crm50', label: 'CRM con gráficas (S/50 mes)', status: 'disponible', wa: 'https://wa.me/51930640071?text=' + encodeURIComponent('Quiero añadir CRM con gráficas (S/50) a mi plan Piston Bot') },
            { id: 'crm70', label: 'CRM avanzado (S/70 mes)', status: 'disponible', wa: 'https://wa.me/51930640071?text=' + encodeURIComponent('Quiero añadir CRM avanzado (S/70) a mi plan Piston Bot') }
        ] });
        return;
    } else if (/^\/public\/session-qr\/[^/]+$/.test(pathname) && req.method === 'GET') {
        const id = decodeURIComponent(pathname.split('/')[3]);
        const file = path.join(DATA_DIR, 'session_qr', path.basename(id) + '.png');
        if (!fs.existsSync(file)) { sendJson(res, 404, { ok: false, error: 'qr_no_disponible' }); return; }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
        fs.createReadStream(file).pipe(res);
        return;
    } else if (pathname === '/public/session-new' && req.method === 'POST') {
        try {
            const b = JSON.parse(await readBody(req));
            const out = await createOpenwaSession(b.name || ('Piston-' + Date.now()));
            sendJson(res, out.ok ? 200 : 400, { ok: out.ok, ...out });
        } catch (e) { sendJson(res, 400, { ok: false, error: String(e && e.message || e).slice(0, 200) }); }
        return;
    } else if (pathname === '/public/plans' && req.method === 'GET') {
        sendJson(res, 200, {
            ok: true,
            plans: pricing.catalog(),
            driveFolderId: proofStore.driveFolderId,
            paymentInstructions: process.env.PAYMENT_INSTRUCTIONS || 'Paga por Yape/Plin al +51 930 640 071 y sube tu captura. El sistema verificará tu pago.'
        });
        return;
    } else if (pathname === '/public/quote' && req.method === 'POST') {
        try {
            const b = JSON.parse(await readBody(req));
            const q = pricing.quote(b.planId, b.extraNumbers, b.addons);
            if (!q) { sendJson(res, 400, { ok: false, error: 'plan_invalido' }); return; }
            sendJson(res, 200, { ok: true, quote: q });
        } catch (e) { sendJson(res, 400, { ok: false, error: 'json_invalido' }); }
        return;
    } else if (pathname === '/public/orders' && req.method === 'POST') {
        try {
            const b = JSON.parse(await readBody(req));
            const name = String(b.name || '').trim();
            const email = String(b.email || '').trim();
            const phone = String(b.phone || '').replace(/\D/g, '');
            if (!name || !email.includes('@') || phone.length < 9) {
                sendJson(res, 400, { ok: false, error: 'datos_incompletos', detail: 'Nombre, correo válido y celular son obligatorios.' });
                return;
            }
            const q = pricing.quote(b.planId, b.extraNumbers, b.addons);
            if (!q) { sendJson(res, 400, { ok: false, error: 'plan_invalido' }); return; }
            const user = salesStore.upsertUser({ name, email, phone, business: b.business, source: b.source || 'web' });
            const order = salesStore.createOrder({ userId: user.id, name, email, phone, source: b.source || 'web', quote: q });
            try { clientLaunchers.createClientFolder({ ...user, planId: q.planId, phone, name, business: b.business || user.business }); } catch (e) {}
            auditAdmin('order_create', { orderId: order.id, planId: q.planId, total: q.total });
            logEvent('info', 'sales_order_created', { orderId: order.id, email, planId: q.planId, total: q.total });
            sendJson(res, 201, {
                ok: true,
                orderId: order.id,
                accessCode: user.accessCode,
                quote: q,
                paymentInstructions: process.env.PAYMENT_INSTRUCTIONS || 'Paga por Yape/Plin al +51 930 640 071 y sube tu captura.'
            });
        } catch (e) { sendJson(res, 400, { ok: false, error: 'json_invalido' }); }
        return;
    } else if (/^\/public\/orders\/[^/]+\/proof$/.test(pathname) && req.method === 'POST') {
        const id = decodeURIComponent(pathname.split('/')[3]);
        const order = salesStore.getOrder(id);
        if (!order) { sendJson(res, 404, { ok: false, error: 'pedido_no_encontrado' }); return; }
        try {
            const b = JSON.parse(await readBody(req));
            const proof = await proofStore.save({ orderId: id, fileName: b.fileName, mime: b.mime, dataBase64: b.dataBase64 });
            salesStore.updateOrder(id, { proof, status: 'en_revision' });
            const ocr = await proofStore.analyze(proof, order.planId);
            salesStore.updateOrder(id, { ocr, suggestion: ocr.suggestion });
            // Auto-activación solo si está habilitada y el OCR coincide exactamente.
            let autoAssigned = null;
            if (String(process.env.AUTO_APPROVE_PAYMENTS || 'false').toLowerCase() === 'true'
                && ocr.consistency && ocr.consistency.ok
                && ocr.suggestion && ocr.suggestion.exact) {
                const planId = ocr.suggestion.planId;
                autoAssigned = salesStore.assignPlan(order.userId, {
                    planId,
                    planStatus: 'active',
                    numbers: 1,
                    planStartedAt: new Date().toISOString(),
                    planExpiresAt: planExpiry(planId),
                    assignedBy: 'system_ocr',
                    notes: 'Auto-activado por OCR (monto exacto).'
                });
                salesStore.updateOrder(id, { status: 'aprobado', reviewedBy: 'system_ocr', reviewedAt: new Date().toISOString(), reviewNotes: 'Auto-aprobado por OCR.' });
                auditAdmin('order_auto_approve', { orderId: id, planId });
            }
            logEvent('info', 'sales_proof_uploaded', { orderId: id, driveStatus: proof.driveStatus, ocrError: ocr.error || null });
            sendJson(res, 200, { ok: true, status: autoAssigned ? 'aprobado' : 'en_revision', proof: { driveStatus: proof.driveStatus, driveLink: proof.driveLink, sha256: proof.sha256 }, ocr, autoAssigned: !!autoAssigned });
        } catch (e) {
            sendJson(res, 400, { ok: false, error: String(e && e.message || e).slice(0, 200) });
        }
        return;
    } else if (/^\/public\/orders\/[^/]+\/status$/.test(pathname) && req.method === 'GET') {
        const id = decodeURIComponent(pathname.split('/')[3]);
        const u = new URL(req.url, 'http://localhost');
        const order = salesStore.getOrder(id);
        if (!order) { sendJson(res, 404, { ok: false, error: 'pedido_no_encontrado' }); return; }
        if (normEmail(u.searchParams.get('email')) !== normEmail(order.email)) {
            sendJson(res, 403, { ok: false, error: 'no_autorizado' }); return;
        }
        sendJson(res, 200, {
            ok: true,
            orderId: order.id,
            status: order.status,
            planId: order.planId,
            totalLabel: order.quote && order.quote.totalLabel,
            createdAt: order.createdAt,
            reviewedAt: order.reviewedAt,
            hasProof: !!order.proof,
            message: order.status === 'aprobado' ? 'Tu plan está activo. Revisa Mi Cuenta.'
                : order.status === 'rechazado' ? 'Revisa el comprobante y vuelve a subirlo.' : 'Tu comprobante está en verificación.'
        });
        return;
    } else if (pathname === '/public/account' && req.method === 'GET') {
        const u = new URL(req.url, 'http://localhost');
        const user = salesStore.findUserByEmail(u.searchParams.get('email'));
        if (!user || String(u.searchParams.get('code') || '').toUpperCase() !== user.accessCode) {
            sendJson(res, 403, { ok: false, error: 'credenciales_invalidas' }); return;
        }
        const orders = salesStore.findOrdersByEmail(user.email).map(o => ({
            id: o.id, status: o.status, planId: o.planId, totalLabel: o.quote && o.quote.totalLabel,
            createdAt: o.createdAt, reviewedAt: o.reviewedAt, reviewNotes: o.reviewNotes
        }));
        const usage = salesStore.getUsage(user.id);
        sendJson(res, 200, {
            ok: true,
            user: { name: user.name, email: user.email, phone: user.phone, business: user.business, planId: user.planId, planStatus: user.planStatus, numbers: user.numbers, planExpiresAt: user.planExpiresAt },
            orders,
            usage: { tokens: usage.tokens, messages: usage.messages, conversations: usage.conversations, period: usage.period },
            plans: pricing.catalog()
        });
        return;
    } else if (pathname === '/mi-cuenta' && req.method === 'GET') {
        try {
            const p = path.join(__dirname, '..', 'user-panel.html');
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(fs.readFileSync(p, 'utf8'));
        } catch (e) { res.writeHead(404); res.end('No disponible'); }
        return;
    } else if (pathname === '/admin/logic-trees/generate' && req.method === 'POST') {
        try {
            const b = JSON.parse(await readBody(req));
            const clientId = String(b.clientId || 'sin_cliente');
            const count = Math.min(50, parseInt(b.count, 10) || 50);
            const gen = logicTrees.generate(clientId, count);
            auditAdmin('logic_trees_generated', { clientId, ...gen });
            sendJson(res, 200, { ok: true, ...gen, trees: logicTrees.list(clientId).slice(0, 3) });
        } catch (e) { sendJson(res, 400, { ok: false, error: String(e && e.message || e).slice(0, 200) }); }
        return;
    } else if (pathname === '/admin/logic-trees' && req.method === 'GET') {
        const u = new URL(req.url, 'http://localhost');
        const clientId = String(u.searchParams.get('clientId') || 'sin_cliente');
        const trees = logicTrees.list(clientId);
        sendJson(res, 200, { ok: true, total: trees.length, trees });
        return;
    } else if (pathname === '/admin/dashboard-responses' && req.method === 'GET') {
        const u = new URL(req.url, 'http://localhost');
        const range = String(u.searchParams.get('range') || '24h');
        const now = Date.now();
        const windows = { '1h': 3600000, '24h': 86400000, '7d': 604800000, '30d': 2592000000 };
        const span = windows[range] || windows['24h'];
        let events = [];
        try {
            events = fs.readFileSync(LOG_FILE, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
        } catch (e) {}
        const replies = events.filter(e => (e.msg === 'ai_sent' || e.msg === 'action_sent' || e.msg === 'panel_send') && (e.reply || e.text) && Date.parse(e.ts) >= now - span);
        const byProduct = {};
        const byMinute = {}, byHour = {}, byDay = {}, byWeek = {};
        for (const r of replies) {
            const text = String(r.reply || r.text || '');
            const prod = logicTrees.classifyStage(text);
            byProduct[prod] = (byProduct[prod] || 0) + 1;
            const d = new Date(r.ts);
            const mk = d.toISOString().slice(0, 16);
            const hk = d.toISOString().slice(0, 13);
            const dk = d.toISOString().slice(0, 10);
            const wk = dk;
            byMinute[mk] = (byMinute[mk] || 0) + 1;
            byHour[hk] = (byHour[hk] || 0) + 1;
            byDay[dk] = (byDay[dk] || 0) + 1;
            byWeek[wk] = (byWeek[wk] || 0) + 1;
        }
        const peak = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1])[0] || null;
        sendJson(res, 200, {
            ok: true,
            range,
            total: replies.length,
            tokens: salesStore.listUsage().reduce((s, u) => s + (u.tokens || 0), 0),
            byProduct,
            byMinute, byHour, byDay, byWeek,
            peaks: { minute: peak(byMinute), hour: peak(byHour), day: peak(byDay), week: peak(byWeek) },
            replies: replies.slice(-40).reverse().map(r => ({ ts: r.ts, type: r.msg, text: String(r.reply || r.text || '').slice(0, 300) }))
        });
        return;
    } else if (pathname === '/admin/analytics' && req.method === 'GET') {
        let rows = [];
        try {
            if (fs.existsSync(WHATSAPP_PAYMENTS_FILE)) {
                rows = fs.readFileSync(WHATSAPP_PAYMENTS_FILE, 'utf8').split('\n').filter(Boolean)
                    .map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
            }
        } catch (e) {}
        const approved = rows.filter(r => r.status === 'aprobado');
        const other = rows.filter(r => r.status === 'otro_destino');
        const byPlan = {};
        for (const r of approved) { const k = r.planId || 'sin_plan'; byPlan[k] = (byPlan[k] || 0) + (Number(r.amount) || 0); }
        sendJson(res, 200, {
            ok: true,
            totals: {
                scans: rows.length,
                approved: approved.length,
                otherDestination: other.length,
                revenue: approved.reduce((s, r) => s + (Number(r.amount) || 0), 0)
            },
            byPlan,
            rows: rows.slice(-30).reverse()
        });
        return;
    } else if (pathname === '/admin/sales/overview' && req.method === 'GET') {
        const users = salesStore.listUsers();
        const orders = salesStore.listOrders();
        const revenue = orders.filter(o => o.status === 'aprobado').reduce((s, o) => s + (o.quote && o.quote.total || 0), 0);
        sendJson(res, 200, {
            ok: true,
            users: users.length,
            orders: orders.length,
            pending: orders.filter(o => o.status === 'pendiente_verificacion' || o.status === 'en_revision').length,
            approved: orders.filter(o => o.status === 'aprobado').length,
            rejected: orders.filter(o => o.status === 'rechazado').length,
            revenue,
            revenueLabel: pricing.money(revenue),
            usage: salesStore.listUsage()
        });
        return;
    } else if (pathname === '/admin/sales/users' && req.method === 'GET') {
        const usage = {};
        salesStore.listUsage().forEach(u => { usage[u.tenantId] = u; });
        const rows = salesStore.listUsers().map(u => ({
            ...u,
            usage: usage[u.id] || { tokens: 0, messages: 0, conversations: 0, period: null }
        }));
        sendJson(res, 200, { ok: true, users: rows });
        return;
    } else if (pathname === '/admin/sales/orders' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, orders: salesStore.listOrders() });
        return;
    } else if (/^\/admin\/sales\/orders\/[^/]+$/.test(pathname) && req.method === 'GET') {
        const id = decodeURIComponent(pathname.split('/')[4]);
        const o = salesStore.getOrder(id);
        if (!o) { sendJson(res, 404, { ok: false, error: 'pedido_no_encontrado' }); return; }
        sendJson(res, 200, { ok: true, order: o });
        return;
    } else if (/^\/admin\/sales\/orders\/[^/]+\/ocr$/.test(pathname) && req.method === 'POST') {
        const id = decodeURIComponent(pathname.split('/')[4]);
        const o = salesStore.getOrder(id);
        if (!o || !o.proof) { sendJson(res, 404, { ok: false, error: 'sin_comprobante' }); return; }
        const ocr = await proofStore.analyze(o.proof, o.planId);
        salesStore.updateOrder(id, { ocr, suggestion: ocr.suggestion });
        auditAdmin('order_ocr_rerun', { orderId: id });
        sendJson(res, 200, { ok: true, ocr });
        return;
    } else if (/^\/admin\/sales\/orders\/[^/]+\/review$/.test(pathname) && req.method === 'POST') {
        const id = decodeURIComponent(pathname.split('/')[4]);
        const o = salesStore.getOrder(id);
        if (!o) { sendJson(res, 404, { ok: false, error: 'pedido_no_encontrado' }); return; }
        try {
            const b = JSON.parse(await readBody(req));
            const action = String(b.action || '').toLowerCase();
            if (action !== 'approve' && action !== 'reject') { sendJson(res, 400, { ok: false, error: 'accion_invalida' }); return; }
            let assigned = null;
            if (action === 'approve') {
                const planId = b.planId || (o.suggestion && o.suggestion.planId) || o.planId;
                assigned = salesStore.assignPlan(o.userId, {
                    planId,
                    planStatus: 'active',
                    numbers: Math.max(1, parseInt(b.numbers, 10) || 1),
                    planStartedAt: new Date().toISOString(),
                    planExpiresAt: b.planExpiresAt || planExpiry(planId),
                    assignedBy: 'admin',
                    notes: b.notes || ('Aprobado desde captura. Plan original: ' + o.planId)
                });
            }
            if (action === 'approve' && assigned) {
                try { clientLaunchers.createClientFolder({ ...assigned, phone: assigned.phone || o.phone, name: assigned.name || o.name, business: assigned.business || '' }); } catch (e) {}
            }
            salesStore.updateOrder(id, {
                status: action === 'approve' ? 'aprobado' : 'rechazado',
                reviewedBy: 'admin',
                reviewedAt: new Date().toISOString(),
                reviewNotes: String(b.notes || '').slice(0, 1000)
            });
            auditAdmin('order_review', { orderId: id, action, planId: assigned && assigned.planId });
            logEvent('info', 'sales_order_reviewed', { orderId: id, action });
            sendJson(res, 200, { ok: true, order: salesStore.getOrder(id), assigned });
        } catch (e) { sendJson(res, 400, { ok: false, error: 'json_invalido' }); }
        return;
    } else if (/^\/admin\/sales\/users\/[^/]+\/plan$/.test(pathname) && req.method === 'POST') {
        const id = decodeURIComponent(pathname.split('/')[4]);
        try {
            const b = JSON.parse(await readBody(req));
            const patch = { assignedBy: 'admin_panel' };
            ['planId', 'planStatus', 'numbers', 'planStartedAt', 'planExpiresAt', 'notes'].forEach(k => { if (b[k] !== undefined) patch[k] = b[k]; });
            const u = salesStore.assignPlan(id, patch);
            if (!u) { sendJson(res, 404, { ok: false, error: 'usuario_no_encontrado' }); return; }
            try { clientLaunchers.createClientFolder(u); } catch (e) {}
            auditAdmin('user_plan_change', { userId: id, planId: patch.planId, status: patch.planStatus });
            sendJson(res, 200, { ok: true, user: u });
        } catch (e) { sendJson(res, 400, { ok: false, error: 'json_invalido' }); }
        return;
    } else if (/^\/admin\/sales\/proof\/[^/]+$/.test(pathname) && req.method === 'GET') {
        const id = decodeURIComponent(pathname.split('/')[4]);
        const o = salesStore.getOrder(id);
        const p = o && o.proof && proofStore.getPath(o.proof);
        if (!p) { res.writeHead(404); res.end(); return; }
        const mime = (o.proof && o.proof.mime) || 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
        fs.createReadStream(p).pipe(res);
        return;
    } else if (pathname === '/admin/sales/usage' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, usage: salesStore.listUsage() });
        return;
    } else {
        res.writeHead(404);
        res.end();
    }
});

async function tickScheduledMessages() {
    const items = readScheduled();
    const now = Date.now();
    let changed = false;
    for (const item of items) {
        if (!item || item.status !== 'pending') continue;
        const due = Date.parse(item.sendAt);
        if (!due || due > now) continue;
        try {
            const result = await sendToWhatsApp(LAST_SESSION_ID, item.jid, item.text);
            const ok = isSendOk(result);
            item.status = ok ? 'sent' : 'error';
            item.sentAt = new Date().toISOString();
            item.result = String(result || '').slice(0, 300);
            changed = true;
            logEvent(ok ? 'info' : 'warn', 'scheduled_send', { id: item.id, jid: item.jid, ok });
        } catch (e) {
            item.status = 'error';
            item.error = String(e && e.message || e).slice(0, 300);
            changed = true;
        }
    }
    if (changed) writeScheduled(items);
}

// Sondeo de imágenes entrantes: Open-WA no siempre reenvía imágenes por webhook.
// Consultamos la API y procesamos capturas nuevas que tengan el disparador armado.
async function pollIncomingImages() {
    try {
        const url = `${OPENWA_URL}/api/sessions/${encodeURIComponent(LAST_SESSION_ID)}/messages?limit=30`;
        const body = await new Promise((resolve) => {
            http.get(url, { headers: { 'X-API-Key': OPENWA_API_KEY } }, (res) => {
                let b = '';
                res.on('data', (c) => b += c);
                res.on('end', () => resolve(b));
            }).on('error', () => resolve(''));
        });
        if (!body) return;
        const data = JSON.parse(body);
        const msgs = (data.messages || data || []);
        const images = msgs.filter(m => {
            const t = String(m.type || '').toLowerCase();
            const mime = String(m.mediaMimetype || '').toLowerCase();
            return (t === 'image' || /image/.test(mime)) && String(m.direction || '') === 'incoming';
        });
        for (const m of images.slice(0, 5)) {
            const id = String(m.id || m.waMessageId || '');
            if (!id || polledImageIds.has(id)) continue;
            polledImageIds.add(id);
            const jid = String(m.from || m.chatId || '');
            if (!jid || jid.endsWith('@g.us')) continue;
            const state = ocrTrigger.get(jid);
            if (!state) continue; // solo si hay disparador armado
            logEvent('info', 'poll_image_found', { from: jid, id, intent: state.intent && state.intent.planId });
            const payload = {
                id: m.waMessageId || id,
                type: 'image',
                mimetype: m.mediaMimetype || 'image/jpeg',
                from: jid,
                chatId: m.chatId || jid,
                body: ''
            };
            // Descargar media por API (el webhook no trae datos embebidos)
            const msgId = String(m.waMessageId || m.id || '');
            const mediaBuf = msgId ? await downloadMediaBuffer(LAST_SESSION_ID, m.chatId || jid, msgId) : null;
            if (mediaBuf) payload.media = { mimetype: m.mediaMimetype || 'image/jpeg', data: mediaBuf.toString('base64') };
            const consumed = ocrTrigger.consume(jid) || {};
            await sendToWhatsApp(LAST_SESSION_ID, jid, ocrTrigger.buildProgressReply());
            try {
                const ocrResult = await handlePaymentImage(LAST_SESSION_ID, jid, [jid], payload, { forceOcr: true, scanMode: true, decisionMode: true });
                if (ocrResult) {
                    await finalizeWhatsappPayment(LAST_SESSION_ID, jid, [jid], '', ocrResult, {
                        intent: consumed.intent || null,
                        client: jid.replace(/@.*$/, ''),
                        business: ''
                    });
                }
            } catch (e) {
                logEvent('error', 'poll_image_process_error', { from: jid, error: String(e && e.message || e).slice(0, 200) });
            }
        }
        if (polledImageIds.size > 200) {
            const arr = Array.from(polledImageIds);
            arr.slice(0, 100).forEach(x => polledImageIds.delete(x));
        }
    } catch (e) { /* el sondeo nunca debe tumbar el bridge */ }
}

setInterval(() => { pollIncomingImages().catch(() => {}); }, POLL_IMAGES_MS);

server.listen(PORT, ADMIN_BIND, () => {
    console.log('ðŸš€ Puente Piston Quarks activo en puerto ' + PORT);
    console.log('ðŸŒ Esperando webhooks en http://localhost:' + PORT + '/webhook');
    console.log('ðŸšª Compuerta de conversaciÃ³n activa: takeover humano 6 h Â· dedupe 8 s Â· silencio si no lo llaman');
    console.log('ðŸ”‘ Keywords de referencia: ' + BOT_STATE_KEYWORDS.length);
    console.log('ðŸ¤– IA configurada: ' + BOT_PROVIDER + ' / ' + BOT_MODEL);
    console.log('ðŸŽ¯ Acciones predefinidas cargadas: ' + BOT_ACTIONS.length);
    console.log('ðŸ”‘ OPENROUTER_API_KEY configurada: ' + (process.env.OPENROUTER_API_KEY ? 'SI' : 'NO'));
    setInterval(() => { tickScheduledMessages().catch(() => {}); }, 30000);
});