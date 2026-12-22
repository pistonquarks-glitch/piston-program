// Piston Bot en el dominio raiz: paginas estaticas 24/7, proxy al puente local
// solo para面板/paneles dinamicos, y simulador con IA real sin depender de la PC.
const ORIGIN_FALLBACK = 'https://wa.pistonquarks.store';
const STATIC_EXACT = ['/piston-bot-sitemap.xml', '/sitemap.xml', '/robots.txt', '/importaciones.html', '/energia.html'];
const REMOTE_PREFIXES = [
  '/panel-plan', '/panel-cliente', '/instalacion', '/setup', '/public/', '/admin', '/public/setup'
];

function secHeaders(headers) {
  headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'microphone=(self), camera=(self), unload=(self)');
  return headers;
}

function withSecHeaders(resp) {
  const h = {};
  resp.headers.forEach((v, k) => { h[k] = v; });
  h['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains';
  h['X-Frame-Options'] = 'SAMEORIGIN';
  h['X-Content-Type-Options'] = 'nosniff';
  h['Referrer-Policy'] = 'strict-origin-when-cross-origin';
  h['Permissions-Policy'] = 'microphone=(self), camera=(self), unload=(self)';
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
}

const RL_MAP = new Map();
function rateLimited(key, limit, windowMs) {
  const now = Date.now();
  const arr = (RL_MAP.get(key) || []).filter(ts => now - ts < windowMs);
  if (arr.length >= limit) { RL_MAP.set(key, arr); return true; }
  arr.push(now);
  RL_MAP.set(key, arr);
  if (RL_MAP.size > 5000) RL_MAP.clear();
  return false;
}

async function rateLimitedKv(env, key, limit, windowMs) {
  if (!env.PISTON_SIM) return false;
  const k = 'RL:' + key;
  const now = Date.now();
  try {
    const raw = await env.PISTON_SIM.get(k);
    const rec = raw ? JSON.parse(raw) : null;
    if (!rec || now - rec.resetAt > windowMs) {
      await env.PISTON_SIM.put(k, JSON.stringify({ count: 1, resetAt: now + windowMs }), { expirationTtl: Math.ceil(windowMs / 1000) + 60 });
      return false;
    }
    if (rec.count >= limit) return true;
    rec.count++;
    await env.PISTON_SIM.put(k, JSON.stringify(rec), { expirationTtl: Math.ceil(windowMs / 1000) + 60 });
    return false;
  } catch (e) { return false; }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: secHeaders(new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }))
  });
}

const BF_BAR = '';

async function asset(env, request, pathname) {
  const u = new URL(request.url);
  const bust = String(pathname).match(/[^?]+\.([a-z0-9]+)$/i);
  u.pathname = pathname;
  if (!bust) u.searchParams.set('v', '20261214');
  const res = await env.ASSETS.fetch(new Request(u.toString(), request));
  const ct = String(res.headers.get('content-type') || '');
  if (ct.includes('text/html')) {
    let html = await res.text();
    if (html.includes('<body')) html = html.replace(/<body([^>]*)>/i, `<body$1>${BF_BAR}`);
    const out = new Response(html, res);
    out.headers.set('Content-Type', 'text/html; charset=utf-8');
    out.headers.set('Cache-Control', 'no-store');
    return withSecHeaders(out);
  }
  const out = new Response(res.body, res);
  if (!bust) out.headers.set('Cache-Control', 'no-store');
  return withSecHeaders(out);
}

async function proxy(env, request) {
  const url = new URL(request.url);
  const origin = env.ORIGIN || ORIGIN_FALLBACK;
  const target = new URL(url.pathname + url.search, origin);
  const headers = new Headers(request.headers);
  headers.set('Host', new URL(origin).host);
  const init = { method: request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(request.method.toUpperCase())) init.body = request.body;
  const res = await fetch(target, init);
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', 'no-store');
  return withSecHeaders(out);
}

function systemPrompt(cfg) {
  return [
    'Eres el bot de prueba de Piston Bot, un asistente de WhatsApp para una empresa real.',
    'Responde siempre en español, máximo 3 frases, estilo WhatsApp, sin listas ni markdown.',
    'Nunca digas que eres una IA de prueba ni menciones este simulador; actúa como el bot real del negocio.',
    'Usa SOLO los datos del negocio que te dieron. Si no sabes algo, pregunta o di que lo confirmarán.',
    'No inventes precios, horarios ni promociones fuera de los datos proporcionados.',
    '',
    'Nombre del negocio: ' + (cfg.business || 'Sin nombre'),
    'Rubro: ' + (cfg.rubro || 'General'),
    'Tono: ' + (cfg.tone || 'Amigable'),
    'Descripción: ' + (cfg.description || 'Sin descripción adicional'),
    'Catálogo / productos y precios: ' + (cfg.catalog ? (Array.isArray(cfg.catalog) ? cfg.catalog.join(' · ') : cfg.catalog) : 'Sin catálogo cargado') + '.',
    'Árboles de decisión entrenados: ' + (((cfg.decisionTrees || []).map(t => typeof t === 'string' ? t : JSON.stringify(t)).join(' | ')) || 'Ninguno') + '.',
    'Reglas aprendidas (aplicarlas siempre): ' + ((cfg.rules || []).join(' | ') || 'Ninguna')
  ].join('\n');
}

async function callAI(env, cfg, messages, memory) {
  const key = env.OPENROUTER_API_KEY;
  if (!key) return 'Lo siento, el simulador no está disponible en este momento. Intenta más tarde.';
  const sys = [{ role: 'system', content: systemPrompt(cfg) }];
  if (memory && memory.length) {
    sys.push({ role: 'system', content: 'Memoria de conversaciones anteriores con este mismo cliente (úsala para no repetir preguntas y mantener el contexto): ' + memory.map(m => (m.role === 'user' ? 'Cliente: ' : 'Bot: ') + String(m.content || '').slice(0, 300)).join(' | ') });
  }
  const msgs = sys.concat(
    (messages || []).slice(-12).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content || '').slice(0, 1200) }))
  );
  const primary = env.MODEL || 'z-ai/glm-5.3';
  const models = [primary, '~z-ai/glm-latest:free', 'liquid/lfm-3-1.7b:free', 'nvidia/nemotron-3.5-super-vl:free']
    .filter((m, i, arr) => m && arr.indexOf(m) === i);
  for (const model of models) {
    try {
      const ctrl = (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) ? AbortSignal.timeout(25000) : undefined;
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: msgs, max_tokens: 400, temperature: 0.7 }),
        signal: ctrl
      });
      if (!r.ok) continue;
      const d = await r.json();
      const out = String((d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '').trim();
      if (out) return out;
    } catch {}
  }
  return 'No pude responder ahora. Vuelve a intentarlo en unos segundos.';
}

async function callRuleAI(env, cfg, text) {
  const key = env.OPENROUTER_API_KEY;
  if (!key) return 'No pude crear la regla ahora. Escríbela tú y la guardamos igual.';
  const sys = [
    'Eres el entrenador de Piston Bot. Conviertes la instrucción del dueño en UNA regla clara, corta y ejecutable para el bot.',
    'La regla debe empezar con "Regla: " y no superar 2 líneas. Sin markdown. Si la instrucción pide datos no confirmados, di que lo confirme con el dueño.',
    'Negocio: ' + (cfg.business || '') + ' | Rubro: ' + (cfg.rubro || '') + ' | Descripción: ' + (cfg.description || ''),
    'Reglas ya guardadas: ' + ((cfg.rules || []).join(' | ') || 'Ninguna')
  ].join('\n');
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: env.MODEL || 'baidu/ernie-5.5-flash-preview:free',
      messages: [{ role: 'system', content: sys }, { role: 'user', content: String(text || '').slice(0, 1500) }],
      max_tokens: 180, temperature: 0.3 })
  });
  if (!r.ok) return 'No pude crear la regla ahora. Intenta de nuevo.';
  const d = await r.json();
  return String((d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '').trim() || 'Regla: responde siempre con la información confirmada del negocio.';
}

function configKey(email, code) {
  return String(email || '').trim().toLowerCase() + '|' + String(code || '').trim().toUpperCase();
}

// Memoria por cliente (base de conversaciones). Guarda en KV los ultimos mensajes
// de cada cliente y recupera los mas relevantes por coincidencia de palabras.
// Cuando se cree un indice Vectorize se puede cambiar memoryRelevant por busqueda semantica.
async function memoryLoad(env, clientId) {
  if (!env.PISTON_SIM || !clientId) return [];
  try {
    const raw = await env.PISTON_SIM.get('MEM:' + clientId);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
async function memorySave(env, clientId, mem) {
  if (!env.PISTON_SIM || !clientId) return;
  try { await env.PISTON_SIM.put('MEM:' + clientId, JSON.stringify(mem.slice(-60)), { expirationTtl: 2592000 }); } catch {}
}
function memoryRelevant(mem, text) {
  if (!mem || !mem.length) return [];
  const words = String(text || '').toLowerCase().match(/[a-záéíóúñü]{4,}/g) || [];
  if (!words.length) return mem.slice(-6);
  const scored = mem.map((m, i) => {
    const t = String(m.content || '').toLowerCase();
    let score = 0;
    for (const w of words) if (t.includes(w)) score++;
    return { m, i, score };
  });
  const hits = scored.filter(x => x.score > 0).sort((a, b) => b.score - a.score || b.i - a.i).slice(0, 6);
  return hits.length ? hits.map(x => x.m) : mem.slice(-6);
}

export class LicenseDO {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(request) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (p === '/create' && request.method === 'POST') {
      const b = await request.json().catch(() => ({}));
      const key = String(b.key || '').trim().toUpperCase();
      if (!key) return json({ ok:false, error:'falta_key' }, 400);
      const existing = await this.state.storage.get('key:' + key);
      if (existing) return json({ ok:false, error:'ya_existe' }, 409);
      const rec = { key, kind: String(b.kind||'install'), plan: String(b.plan||'Plan 2'), planId: String(b.planId||'annual'), period: String(b.period||'MES'), days: parseInt(b.days||30,10)||30, status: 'new', createdAt: new Date().toISOString(), createdBy: String(b.by||'panel'), note: String(b.note||''), phone: String(b.phone||''), email: String(b.email||'') };
      await this.state.storage.put('key:' + key, rec);
      return json({ ok:true, key: rec });
    }
    if (p === '/claim' && request.method === 'POST') {
      const b = await request.json().catch(() => ({}));
      const key = String(b.key || '').trim().toUpperCase();
      const deviceHash = String(b.deviceHash || '').trim();
      if (!key || !deviceHash) return json({ ok:false, error:'faltan_datos' }, 400);
      const rec = await this.state.storage.get('key:' + key);
      if (!rec) return json({ ok:false, error:'clave_no_existe' }, 404);
      if (rec.status === 'used') {
        if (rec.deviceHash === deviceHash) return json({ ok:true, reused:true, key: rec });
        return json({ ok:false, error:'clave_ya_usada', usedAt: rec.usedAt }, 409);
      }
      rec.status = 'used'; rec.deviceHash = deviceHash; rec.usedAt = new Date().toISOString(); rec.phone = rec.phone || String(b.phone||''); rec.email = rec.email || String(b.email||'');
      await this.state.storage.put('key:' + key, rec);
      return json({ ok:true, reused:false, key: rec });
    }
    if (p === '/status' && request.method === 'GET') {
      const key = String(url.searchParams.get('key') || '').trim().toUpperCase();
      const rec = await this.state.storage.get('key:' + key);
      return json({ ok:true, key: rec || null });
    }
    return json({ ok:false, error:'not_found' }, 404);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    try {
      // --- Demo por plan: registro/login y entrenamiento en KV (24/7, sin depender del puente) ---
      if (p.startsWith('/api/demo/')) {
        const rest = p.slice('/api/demo/'.length);
        if (!['register', 'me', 'training'].includes(rest)) return json({ ok: false, error: 'ruta_no_encontrada' }, 404);
        if (!env.PISTON_SIM) return json({ ok: false, error: 'sin_almacen' }, 503);
        const demoKey = (id) => 'DEMO:' + String(id || '').trim().toLowerCase().slice(0, 160);
        const trainKey = (id) => 'DEMOTRAIN:' + String(id || '').trim().toLowerCase().slice(0, 160);
        const demoFind = async (id) => {
          const raw = await env.PISTON_SIM.get(demoKey(id));
          return raw ? JSON.parse(raw) : null;
        };
        if (rest === 'register' && request.method === 'POST') {
          if (await rateLimitedKv(env, 'demo:' + (request.headers.get('cf-connecting-ip') || 'unknown'), 5, 60000)) return json({ ok: false, error: 'rate_limited' }, 429);
          const b = await request.json().catch(() => ({}));
          const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
          if (!email) return json({ ok: false, error: 'falta_email' }, 400);
          const prev = await demoFind(email);
          const code = (prev && prev.accessCode) || Math.random().toString(36).slice(2, 8).toUpperCase();
          const user = {
            name: String(b.name || (prev && prev.name) || '').slice(0, 120),
            email,
            phone: String(b.phone || (prev && prev.phone) || '').slice(0, 40),
            business: String(b.business || (prev && prev.business) || '').slice(0, 160),
            plan: String(b.plan || (prev && prev.plan) || '').slice(0, 20),
            accessCode: code,
            createdAt: (prev && prev.createdAt) || new Date().toISOString()
          };
          await env.PISTON_SIM.put(demoKey(email), JSON.stringify(user), { expirationTtl: 31536000 });
          if (user.phone) await env.PISTON_SIM.put(demoKey(user.phone), JSON.stringify(user), { expirationTtl: 31536000 });
          return json({ ok: true, user });
        }
        if (rest === 'me' && request.method === 'GET') {
          const identifier = url.searchParams.get('identifier') || '';
          const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
          const user = await demoFind(identifier);
          if (!user) return json({ ok: false, error: 'no_existe' });
          if (code && String(user.accessCode || '').toUpperCase() !== code) return json({ ok: false, error: 'codigo_invalido' });
          return json({ ok: true, user });
        }
        if (rest === 'training' && request.method === 'GET') {
          const identifier = url.searchParams.get('identifier') || '';
          const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
          const user = await demoFind(identifier);
          if (!user) return json({ ok: false, error: 'no_existe' });
          if (code && String(user.accessCode || '').toUpperCase() !== code) return json({ ok: false, error: 'codigo_invalido' });
          const raw = await env.PISTON_SIM.get(trainKey(user.email));
          return json(raw ? { ok: true, training: JSON.parse(raw) } : { ok: false, error: 'sin_entrenamiento' });
        }
        if (rest === 'training' && request.method === 'POST') {
          const b = await request.json().catch(() => ({}));
          const email = String(b.email || '').trim().toLowerCase();
          if (!email || !b.config) return json({ ok: false, error: 'faltan_datos' }, 400);
          const str = JSON.stringify(b.config);
          if (str.length > 200000) return json({ ok: false, error: 'muy_grande' }, 413);
          await env.PISTON_SIM.put(trainKey(email), str, { expirationTtl: 31536000 });
          return json({ ok: true });
        }
        return json({ ok: false, error: 'metodo_no_permitido' }, 405);
      }
      if (p === '/demo-plan1' || p === '/demo-plan2' || p === '/demo-plan3') {
        const n = p.slice(-1);
        return Response.redirect(new URL('/piston-bot-simulator?plan=' + n, url.origin).toString(), 302);
      }

      // --- Simulador con IA ---
      if (p === '/api/simulator/chat' && request.method === 'POST') {
        if (rateLimited('sim:' + (request.headers.get('cf-connecting-ip') || 'unknown'), 30, 60000)) return json({ ok: false, error: 'rate_limited' }, 429);
        const b = await request.json().catch(() => ({}));
        if (b.mode === 'rules') {
          const reply = await callRuleAI(env, b.config || {}, b.text || '');
          return json({ ok: true, reply });
        }
        if (b.trialKey && !b.registered) {
          const tk = 'trial:' + String(b.trialKey).slice(0, 160);
          const cur = parseInt((await env.PISTON_SIM.get(tk)) || '0', 10) || 0;
          if (cur >= 10) return json({ ok: false, error: 'trial_limite' }, 429);
          await env.PISTON_SIM.put(tk, String(cur + 1), { expirationTtl: 172800 });
        }
        const clientId = String(b.clientId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
        const mem = await memoryLoad(env, clientId);
        const lastText = (b.messages && b.messages.length) ? String(b.messages[b.messages.length - 1].content || '') : '';
        const relevant = memoryRelevant(mem, lastText);
        const reply = await callAI(env, b.config || {}, b.messages || [], relevant);
        if (clientId && lastText) {
          mem.push({ role: 'user', content: lastText.slice(0, 800) });
          mem.push({ role: 'assistant', content: String(reply || '').slice(0, 1200) });
          await memorySave(env, clientId, mem);
        }
        return json({ ok: true, reply });
      }
      if (p === '/api/simulator/save' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const email = String(b.email || '').trim(), code = String(b.code || '').trim();
        if (!email || !code) return json({ ok: false, error: 'faltan_credenciales' }, 400);
        const rec = {
          business: b.business || '', rubro: b.rubro || '', tone: b.tone || '',
          description: b.description || '', rules: (b.rules || []).slice(-40), transcript: (b.transcript || []).slice(-20),
          updatedAt: new Date().toISOString()
        };
        await env.PISTON_SIM.put(configKey(email, code), JSON.stringify(rec));
        return json({ ok: true });
      }
      if (p === '/api/simulator/config' && request.method === 'GET') {
        const email = url.searchParams.get('email') || '', code = url.searchParams.get('code') || '';
        const raw = await env.PISTON_SIM.get(configKey(email, code));
        return json(raw ? { ok: true, config: JSON.parse(raw) } : { ok: false, error: 'sin_config' });
      }

      // --- Alianzas / registro ---
      if (p === '/alianzas-piston-bot') return asset(env, request, '/alianzas-piston-bot.html');
      if (p === '/registro-piston-bot') return asset(env, request, '/registro-piston-bot.html');
      if ((p === '/api/registro/cliente' || p === '/api/registro/promotor' || p === '/api/registro/cita') && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const tipo = p.endsWith('/promotor') ? 'promotor' : (p.endsWith('/cita') ? 'cita' : 'cliente');
        // Rate-limit por IP: máx 10 registros/min (anti-spam/flood al KV)
        const ipReg = request.headers.get('CF-Connecting-IP') || 'unknown';
        const rlKey = 'RLREG:' + ipReg + ':' + Math.floor(Date.now() / 60000);
        let rlCount = parseInt(await env.PISTON_SIM.get(rlKey).catch(() => null) || '0', 10);
        if (rlCount >= 10) return json({ ok: false, error: 'rate_limited' }, 429);
        await env.PISTON_SIM.put(rlKey, String(rlCount + 1), { expirationTtl: 120 }).catch(() => {});
        // Allowlist + limpieza: solo campos conocidos, sin tags HTML, recortados (anti XSS almacenado/spam)
        const ALLOWED = ['nombre','correo','email','telefono','whatsapp','negocio','rubro','sector','plan','servicio','canal','notas','mensaje','origen','dia','hora'];
        const clean = {};
        for (const k of ALLOWED) {
          if (b[k] === undefined || b[k] === null) continue;
          const v = String(b[k]).replace(/[<>"']/g, '').trim().slice(0, k === 'mensaje' || k === 'notas' ? 1000 : 300);
          if (v) clean[k] = v;
        }
        const rec = { ...clean, tipo, ts: new Date().toISOString() };
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2,8);
        await env.PISTON_SIM.put('REG:' + tipo + ':' + id, JSON.stringify(rec));
        return json({ ok: true, id });
      }
      if (p === '/api/registro/list' && request.method === 'GET') {
        const code = url.searchParams.get('code') || '';
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const tipo = url.searchParams.get('tipo') || '';
        const prefix = tipo ? 'REG:' + tipo + ':' : 'REG:';
        const list = await env.PISTON_SIM.list({ prefix, limit: 500 });
        const items = [];
        for (const k of list.keys) {
          const raw = await env.PISTON_SIM.get(k.name);
          if (raw) try { items.push({ id: k.name, ...JSON.parse(raw) }); } catch(e) {}
        }
        items.sort((a,b)=>String(b.ts||'').localeCompare(String(a.ts||'')));
        return json({ ok:true, items });
      }
      if (p === '/panel-registro') return asset(env, request, '/panel-registro.html');

      // --- Claves de instalación/activación (un solo uso, DO) ---
      if (p === '/api/license/create' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const code = String(b.code || url.searchParams.get('code') || '');
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const id = env.LICENSE_DO.idFromName('piston-keys');
        const stub = env.LICENSE_DO.get(id);
        return stub.fetch(new Request('https://do/create', { method:'POST', body: JSON.stringify(b) }));
      }
      if (p === '/api/license/claim' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const id = env.LICENSE_DO.idFromName('piston-keys');
        const stub = env.LICENSE_DO.get(id);
        return stub.fetch(new Request('https://do/claim', { method:'POST', body: JSON.stringify(b) }));
      }
      if (p === '/api/license/status' && request.method === 'GET') {
        const key = url.searchParams.get('key') || '';
        const id = env.LICENSE_DO.idFromName('piston-keys');
        const stub = env.LICENSE_DO.get(id);
        return stub.fetch(new Request('https://do/status?key=' + encodeURIComponent(key)));
      }

      // --- Registro de motores instalados (huella + uso) ---
      if (p === '/api/motor/register' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const deviceHash = String(b.deviceHash || '').trim().slice(0, 128);
        if (!deviceHash) return json({ ok: false, error: 'falta_device_hash' }, 400);
        const key = 'MOTOR:' + deviceHash;
        const prevRaw = await env.PISTON_SIM.get(key);
        const prev = prevRaw ? JSON.parse(prevRaw) : {};
        // Serial oficial incremental: se asigna una sola vez por instancia y no cambia.
        // Solo cuenta un serial oficial previo (PB-000000); el serial local del equipo no se reutiliza.
        let serial = String(prev.officialSerial || '').trim();
        if (!/^PB-\d{6,}$/.test(serial)) {
          const seqRaw = await env.PISTON_SIM.get('MOTORSEQ');
          const next = (parseInt(seqRaw, 10) || 0) + 1;
          await env.PISTON_SIM.put('MOTORSEQ', String(next));
          serial = 'PB-' + String(next).padStart(6, '0');
        }
        const rec = {
          ...prev,
          deviceHash,
          serial,
          officialSerial: serial,
          email: String(b.email || prev.email || '').trim().toLowerCase(),
          phone: String(b.phone || prev.phone || '').trim(),
          name: String(b.name || prev.name || '').trim(),
          plan: String(b.plan || prev.plan || '').trim(),
          planId: String(b.planId || prev.planId || '').trim(),
          keyHint: String(b.keyHint || prev.keyHint || '').trim(),
          pubkey: String(b.pubkey || prev.pubkey || '').trim().slice(0, 300),
          active: b.active !== false,
          paid: b.paid === true ? true : !!prev.paid,
          appVersion: String(b.appVersion || prev.appVersion || '').trim(),
          hostname: String(b.hostname || prev.hostname || '').trim(),
          platform: String(b.platform || prev.platform || '').trim(),
          expiresAt: String(b.expiresAt || prev.expiresAt || '').trim(),
          tokens: b.tokens !== undefined ? Math.max(0, parseInt(b.tokens, 10) || 0) : (prev.tokens || 0),
          messages: b.messages !== undefined ? Math.max(0, parseInt(b.messages, 10) || 0) : (prev.messages || 0),
          conversations: b.conversations !== undefined ? Math.max(0, parseInt(b.conversations, 10) || 0) : (prev.conversations || 0),
          usage: prev.usage || { total: 0, text: 0, image: 0, audio: 0, video: 0, document: 0, other: 0 },
          createdAt: prev.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString()
        };
        await env.PISTON_SIM.put(key, JSON.stringify(rec));
        return json({ ok: true, id: deviceHash, plan: rec.plan, serial });
      }
      if (p === '/api/motor/usage' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const deviceHash = String(b.deviceHash || '').trim().slice(0, 128);
        if (!deviceHash) return json({ ok: false, error: 'falta_device_hash' }, 400);
        const key = 'MOTOR:' + deviceHash;
        const prevRaw = await env.PISTON_SIM.get(key);
        const prev = prevRaw ? JSON.parse(prevRaw) : { deviceHash, createdAt: new Date().toISOString(), usage: { total: 0, text: 0, image: 0, audio: 0, video: 0, document: 0, other: 0 } };
        const u = prev.usage || { total: 0, text: 0, image: 0, audio: 0, video: 0, document: 0, other: 0 };
        // El motor envia TOTALES absolutos del periodo cada minuto: se REEMPLAZA, no se suma.
        // (Sumar inflaba los conteos en cada sondeo.)
        const setAbs = (k, n) => { if (n !== undefined && n !== null && n !== '') u[k] = Math.max(0, parseInt(n,10)||0); };
        setAbs('total', b.total);
        setAbs('text', b.text);
        setAbs('image', b.image);
        setAbs('audio', b.audio);
        setAbs('video', b.video);
        setAbs('document', b.document);
        setAbs('other', b.other);
        prev.usage = u;
        if (b.tokens !== undefined) prev.tokens = Math.max(0, parseInt(b.tokens,10)||0);
        if (b.messages !== undefined) prev.messages = Math.max(0, parseInt(b.messages,10)||0);
        if (b.conversations !== undefined) prev.conversations = Math.max(0, parseInt(b.conversations,10)||0);
        if (b.expiresAt) prev.expiresAt = String(b.expiresAt).trim();
        prev.lastSeenAt = new Date().toISOString();
        prev.updatedAt = new Date().toISOString();
        if (b.email) prev.email = String(b.email).trim().toLowerCase();
        if (b.phone) prev.phone = String(b.phone).trim();
        if (b.plan) prev.plan = String(b.plan).trim();
        if (b.pubkey) prev.pubkey = String(b.pubkey).trim().slice(0, 300);
        await env.PISTON_SIM.put(key, JSON.stringify(prev));
        return json({ ok: true, usage: u });
      }
      // --- Sobres sellados por motor: el servidor guarda SOLO cifrado del cliente ---
      // El motor sube blobs sellados con su llave pública (la privada nunca sale de su PC).
      // El dueño lista metadatos y puede descargar el sobre para entregarlo al cliente;
      // sin la llave privada del cliente el contenido es ilegible tambien en este servidor.
      if (p === '/api/motor/sealed' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const deviceHash = String(b.deviceHash || '').trim().slice(0, 128);
        if (!deviceHash) return json({ ok: false, error: 'falta_device_hash' }, 400);
        const motorRaw = await env.PISTON_SIM.get('MOTOR:' + deviceHash);
        if (!motorRaw) return json({ ok: false, error: 'motor_no_registrado' }, 404);
        const blobStr = JSON.stringify(b.blob || null);
        if (!b.blob || blobStr.length < 20) return json({ ok: false, error: 'sobre_vacio' }, 400);
        if (blobStr.length > 900000) return json({ ok: false, error: 'sobre_muy_grande' }, 413);
        const ts = Date.now();
        const id = 'SEALED:' + deviceHash + ':' + ts;
        const rec = { deviceHash, kind: String(b.kind || 'snapshot').trim().slice(0, 60), ts, blob: b.blob };
        await env.PISTON_SIM.put(id, JSON.stringify(rec));
        const idxRaw = await env.PISTON_SIM.get('SEALEDIDX:' + deviceHash);
        const idx = idxRaw ? JSON.parse(idxRaw) : { count: 0 };
        idx.count = (idx.count || 0) + 1; idx.lastTs = ts; idx.lastId = id;
        await env.PISTON_SIM.put('SEALEDIDX:' + deviceHash, JSON.stringify(idx));
        return json({ ok: true, id, ts });
      }
      if (p === '/api/motor/sealed/list' && request.method === 'GET') {
        const code = url.searchParams.get('code') || '';
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const deviceHash = String(url.searchParams.get('deviceHash') || '').trim().slice(0, 128);
        if (!deviceHash) return json({ ok: false, error: 'falta_device_hash' }, 400);
        const list = await env.PISTON_SIM.list({ prefix: 'SEALED:' + deviceHash + ':', limit: 100 });
        const items = [];
        for (const k of list.keys) {
          const raw = await env.PISTON_SIM.get(k.name);
          if (!raw) continue;
          try { const r = JSON.parse(raw); items.push({ id: k.name, kind: r.kind, ts: r.ts, bytes: raw.length }); } catch(e) {}
        }
        items.sort((a,b) => (b.ts || 0) - (a.ts || 0));
        return json({ ok: true, items });
      }
      if (p === '/api/motor/sealed/get' && request.method === 'GET') {
        const code = url.searchParams.get('code') || '';
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const id = String(url.searchParams.get('id') || '').trim();
        if (!id.startsWith('SEALED:')) return json({ ok: false, error: 'id_invalido' }, 400);
        const raw = await env.PISTON_SIM.get(id);
        if (!raw) return json({ ok: false, error: 'no_encontrado' }, 404);
        return json({ ok: true, sealed: JSON.parse(raw) });
      }
      // --- Canal de mantenimiento remoto (la PC del cliente llama hacia afuera; sin puertos abiertos) ---
      // El agente local se registra con su token, sondea ordenes y devuelve resultados.
      // El dueno encola ordenes con su codigo y lee resultados. Acciones permitidas en el agente.
      const maintHash = async (s) => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s))); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); };
      if (p === '/api/maint/register' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const deviceId = String(b.deviceId || '').trim().slice(0, 80);
        const token = String(b.token || '').trim();
        if (!deviceId || token.length < 16) return json({ ok: false, error: 'registro_invalido' }, 400);
        const prevRaw = await env.PISTON_SIM.get('MAINTDEV:' + deviceId);
        const prev = prevRaw ? JSON.parse(prevRaw) : {};
        const rec = { deviceId, tokenHash: await maintHash(token), hostname: String(b.hostname || prev.hostname || '').slice(0, 120), version: String(b.version || '').slice(0, 40), firstSeenAt: prev.firstSeenAt || new Date().toISOString(), lastSeenAt: new Date().toISOString() };
        await env.PISTON_SIM.put('MAINTDEV:' + deviceId, JSON.stringify(rec));
        return json({ ok: true, deviceId });
      }
      if (p === '/api/maint/poll' && request.method === 'GET') {
        const deviceId = String(url.searchParams.get('deviceId') || '').trim().slice(0, 80);
        const token = String(url.searchParams.get('token') || '').trim();
        const raw = deviceId ? await env.PISTON_SIM.get('MAINTDEV:' + deviceId) : null;
        if (!raw) return json({ ok: false, error: 'no_registrado' }, 404);
        const dev = JSON.parse(raw);
        if (!token || (await maintHash(token)) !== dev.tokenHash) return json({ ok: false, error: 'token_invalido' }, 401);
        dev.lastSeenAt = new Date().toISOString();
        const v = String(url.searchParams.get('v') || '').slice(0, 40);
        if (v) dev.version = v;
        await env.PISTON_SIM.put('MAINTDEV:' + deviceId, JSON.stringify(dev));
        const cmdRaw = await env.PISTON_SIM.get('MAINT:' + deviceId + ':cmd');
        return json({ ok: true, command: cmdRaw ? JSON.parse(cmdRaw) : null });
      }
      if (p === '/api/maint/result' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const deviceId = String(b.deviceId || '').trim().slice(0, 80);
        const raw = deviceId ? await env.PISTON_SIM.get('MAINTDEV:' + deviceId) : null;
        if (!raw) return json({ ok: false, error: 'no_registrado' }, 404);
        const dev = JSON.parse(raw);
        if (!b.token || (await maintHash(String(b.token))) !== dev.tokenHash) return json({ ok: false, error: 'token_invalido' }, 401);
        const ts = Date.now();
        const rec = { deviceId, jobId: String(b.jobId || '').slice(0, 80), ok: b.ok === true, data: b.data ?? null, ts, at: new Date(ts).toISOString() };
        const stored = JSON.stringify(rec);
        if (stored.length > 220000) return json({ ok: false, error: 'resultado_muy_grande' }, 413);
        await env.PISTON_SIM.put('MAINTRES:' + deviceId + ':' + ts, stored);
        dev.lastSeenAt = new Date().toISOString();
        await env.PISTON_SIM.put('MAINTDEV:' + deviceId, JSON.stringify(dev));
        return json({ ok: true, ts });
      }
      if (p === '/api/maint/command' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const code = String(b.code || '');
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const deviceId = String(b.deviceId || '').trim().slice(0, 80);
        const action = String(b.action || '').trim().slice(0, 60);
        if (!deviceId || !action) return json({ ok: false, error: 'falta_device_o_action' }, 400);
        const cmd = { id: String(Date.now()), deviceId, action, params: (b.params && typeof b.params === 'object') ? b.params : {}, by: String(b.by || 'panel'), at: new Date().toISOString() };
        await env.PISTON_SIM.put('MAINT:' + deviceId + ':cmd', JSON.stringify(cmd));
        return json({ ok: true, command: cmd });
      }
      if (p === '/api/maint/list' && request.method === 'GET') {
        const code = url.searchParams.get('code') || '';
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const list = await env.PISTON_SIM.list({ prefix: 'MAINTDEV:', limit: 100 });
        const items = [];
        for (const k of list.keys) {
          const raw = await env.PISTON_SIM.get(k.name);
          if (!raw) continue;
          try { const d = JSON.parse(raw); items.push({ deviceId: d.deviceId, hostname: d.hostname, version: d.version, firstSeenAt: d.firstSeenAt, lastSeenAt: d.lastSeenAt }); } catch(e) {}
        }
        items.sort((a,b)=>String(b.lastSeenAt||'').localeCompare(String(a.lastSeenAt||'')));
        return json({ ok: true, items });
      }
      if (p === '/api/maint/results' && request.method === 'GET') {
        const code = url.searchParams.get('code') || '';
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const deviceId = String(url.searchParams.get('deviceId') || '').trim().slice(0, 80);
        if (!deviceId) return json({ ok: false, error: 'falta_device' }, 400);
        const list = await env.PISTON_SIM.list({ prefix: 'MAINTRES:' + deviceId + ':', limit: 20 });
        const items = [];
        for (const k of list.keys) {
          const raw = await env.PISTON_SIM.get(k.name);
          if (raw) try { items.push(JSON.parse(raw)); } catch(e) {}
        }
        items.sort((a,b) => (b.ts || 0) - (a.ts || 0));
        return json({ ok: true, items: items.slice(0, 20) });
      }
      if (p === '/api/motor/list' && request.method === 'GET') {
        const code = url.searchParams.get('code') || '';
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const list = await env.PISTON_SIM.list({ prefix: 'MOTOR:', limit: 500 });
        const items = [];
        for (const k of list.keys) {
          const raw = await env.PISTON_SIM.get(k.name);
          if (raw) try { items.push(JSON.parse(raw)); } catch(e) {}
        }
        items.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
        if (url.searchParams.get('format') === 'csv') {
          const cols = ['updatedAt','name','email','phone','plan','planId','active','paid','expiresAt','tokens','messages','conversations','deviceHash','total','text','image','audio','video','document','other','lastSeenAt'];
          const esc = v => '"' + String(v ?? '').replace(/"/g,'""') + '"';
          const rows = [cols.join(',')].concat(items.map(m => cols.map(c => {
            if (['total','text','image','audio','video','document','other'].includes(c)) return esc((m.usage||{})[c]||0);
            return esc(m[c]);
          }).join(',')));
          return new Response(rows.join('\n'), { headers: { 'Content-Type':'text/csv; charset=utf-8', 'Content-Disposition':'attachment; filename="motores_pistonbot.csv"', 'Cache-Control':'no-store' } });
        }
        return json({ ok:true, items });
      }
      // Busqueda de motores por correo y/o numero (control del dueño, un solo WhatsApp por numero)
      if (p === '/api/motor/lookup' && request.method === 'GET') {
        const code = url.searchParams.get('code') || '';
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const wantEmail = String(url.searchParams.get('email') || '').trim().toLowerCase();
        const wantPhone = String(url.searchParams.get('phone') || '').replace(/\D/g, '');
        if (!wantEmail && !wantPhone) return json({ ok: false, error: 'falta_email_o_phone' }, 400);
        const list = await env.PISTON_SIM.list({ prefix: 'MOTOR:', limit: 500 });
        const items = [];
        for (const k of list.keys) {
          const raw = await env.PISTON_SIM.get(k.name);
          if (!raw) continue;
          try {
            const m = JSON.parse(raw);
            const phoneDigits = String(m.phone || '').replace(/\D/g, '');
            if ((wantEmail && String(m.email || '').toLowerCase() === wantEmail) || (wantPhone && phoneDigits === wantPhone)) items.push(m);
          } catch(e) {}
        }
        items.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
        return json({ ok: true, items });
      }
      if (p === '/api/motor/update' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const code = String(b.code || url.searchParams.get('code') || '');
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const deviceHash = String(b.deviceHash || '').trim();
        if (!deviceHash) return json({ ok:false, error:'falta_device_hash' }, 400);
        const key = 'MOTOR:' + deviceHash;
        const prevRaw = await env.PISTON_SIM.get(key);
        const prev = prevRaw ? JSON.parse(prevRaw) : { deviceHash, createdAt: new Date().toISOString() };
        if (b.name !== undefined) prev.name = String(b.name || '').trim();
        if (b.email !== undefined) prev.email = String(b.email || '').trim().toLowerCase();
        if (b.phone !== undefined) prev.phone = String(b.phone || '').trim();
        if (b.plan !== undefined) prev.plan = String(b.plan || '').trim();
        if (b.planId !== undefined) prev.planId = String(b.planId || '').trim();
        if (b.status !== undefined) prev.status = String(b.status || '').trim();
        if (b.active !== undefined) prev.active = !!b.active;
        prev.updatedAt = new Date().toISOString();
        await env.PISTON_SIM.put(key, JSON.stringify(prev));
        return json({ ok:true, motor: prev });
      }
      if (p === '/api/motor/status' && request.method === 'GET') {
        const deviceHash = String(url.searchParams.get('deviceHash') || '').trim();
        if (!deviceHash) return json({ ok:false, error:'falta_device_hash' }, 400);
        const raw = await env.PISTON_SIM.get('MOTOR:' + deviceHash);
        const motor = raw ? JSON.parse(raw) : null;
        const orderRaw = await env.PISTON_SIM.get('MOTORCMD:' + deviceHash);
        const command = orderRaw ? JSON.parse(orderRaw) : null;
        return json({ ok:true, motor, command });
      }
      if (p === '/api/motor/command' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const code = String(b.code || url.searchParams.get('code') || '');
        if (!env.REGISTRO_CODE || code !== env.REGISTRO_CODE) return json({ ok:false, error:'unauthorized' }, 401);
        const deviceHash = String(b.deviceHash || '').trim();
        if (!deviceHash) return json({ ok:false, error:'falta_device_hash' }, 400);
        const cmd = { deviceHash, action: String(b.action || 'activate'), plan: String(b.plan||'Plan 2'), planId: String(b.planId||'annual'), period: String(b.period||'MES'), days: b.days || null, licenseToken: String(b.licenseToken||''), by: String(b.by||'panel'), at: new Date().toISOString() };
        const prevRaw = await env.PISTON_SIM.get('MOTOR:' + deviceHash);
        const prev = prevRaw ? JSON.parse(prevRaw) : { deviceHash, createdAt: new Date().toISOString() };
        if (cmd.action === 'extend_plan') {
          const months = [0, 1, 3, 6, 12].includes(parseInt(b.months, 10)) ? parseInt(b.months, 10) : 1;
          let expiresAt;
          if (months === 0) {
            expiresAt = '9999-12-31T23:59:59.000Z';
          } else {
            const base = Math.max(Date.now(), Date.parse(prev.expiresAt || '') || 0);
            const d = new Date(base);
            d.setUTCMonth(d.getUTCMonth() + months);
            expiresAt = d.toISOString();
          }
          cmd.months = months;
          cmd.expiresAt = expiresAt;
          cmd.period = months === 0 ? 'PERMANENTE' : (months + 'M');
          prev.expiresAt = expiresAt;
          prev.active = true;
        }
        await env.PISTON_SIM.put('MOTORCMD:' + deviceHash, JSON.stringify(cmd));
        prev.pendingCommand = cmd;
        prev.updatedAt = new Date().toISOString();
        await env.PISTON_SIM.put('MOTOR:' + deviceHash, JSON.stringify(prev));
        return json({ ok:true, command: cmd });
      }

      // --- Mi panel: enruta al panel del plan pagado ---
      if (p === '/mi-panel' || p === '/panel-cliente') {
        const email = url.searchParams.get('email') || '';
        const code = url.searchParams.get('code') || '';
        if (!email || !code) return asset(env, request, '/mi-panel-login.html');
        const bootUrl = new URL('/public/plan/bootstrap?email=' + encodeURIComponent(email) + '&code=' + encodeURIComponent(code), env.ORIGIN || ORIGIN_FALLBACK);
        const bootRes = await fetch(bootUrl, { headers: { 'Accept': 'application/json' } });
        const boot = await bootRes.json().catch(() => ({}));
        if (!boot.ok) return asset(env, request, '/mi-panel-login.html');
        const dest = new URL('/panel-plan' + (boot.planNumber || 1), url.origin);
        dest.searchParams.set('email', email);
        dest.searchParams.set('code', code);
        return Response.redirect(dest.toString(), 302);
      }

      // --- Descarga de instaladores por plan (prueba gratis 7 dias, servido por el puente) ---
      const DL = { '/descargar-plan1': 'PistonBot-Plan1-Setup.exe', '/descargar-plan2': 'PistonBot-Plan2-Setup.exe', '/descargar-plan3': 'PistonBot-Plan3-Setup.exe' };
      if (DL[p]) {
        const dest = new URL('/descargas/' + DL[p] + '?v=190', env.ORIGIN || ORIGIN_FALLBACK);
        try { return await proxy(env, new Request(dest, request)); }
        catch (e) { return json({ ok: false, error: 'instalador_no_disponible' }, 503); }
      }

      // --- Alias sin guion: /pistonbot -> landing canonica /piston-bot (301) ---
      const lowerP = p.toLowerCase();
      if (lowerP === '/pistonbot' || lowerP === '/pistonbot/' || lowerP === '/pistonbot.html') {
        return Response.redirect(new URL('/piston-bot', url.origin).toString(), 301);
      }

      // --- Paginas estaticas (no dependen de la laptop) ---
      // Links tipo https://pistonquarks.store/piston-bot/<usuario> abren panel propio vía Cloudflare; no exponen IP local.
      if (p === '/piston-bot' || p === '/piston-bot/') return asset(env, request, '/piston-bot.html');
      if (p === '/piston-bot-planes' || p === '/piston-bot-planes/') return asset(env, request, '/piston-bot-planes.html');
    if (p === '/piston-bot-politicas' || p === '/piston-bot-politicas/') return asset(env, request, '/piston-bot-politicas.html');
      if (p.startsWith('/piston-bot/panel') || (p.startsWith('/piston-bot/') && !p.slice('/piston-bot/'.length).includes('.') && !p.slice('/piston-bot/'.length).includes('/piston-bot-simulator'))) {
        const raw = p.startsWith('/piston-bot/panel') ? p.slice('/piston-bot/panel'.length) : p.slice('/piston-bot/'.length);
        const user = String(raw || '').replace(/^\/+/, '').split('/')[0];
        if (user && !/^[a-z0-9._@+-]{1,64}$/i.test(decodeURIComponent(user))) return json({ ok: false, error: 'usuario_invalido' }, 400);
        const dest = new URL('/admin/public', url.origin);
        if (user) dest.searchParams.set('panelUser', decodeURIComponent(user));
        const search = new URL(request.url).searchParams;
        for (const [k, v] of search.entries()) if (k !== 'panelUser') dest.searchParams.set(k, v);
        try { return await proxy(env, new Request(dest, request)); }
        catch (e) { return json({ ok: false, error: 'puente_apagado' }, 503); }
      }
      // /importaciones* la sirve la propia pistonquarks.store (no se sombrea aqui)
      if (p === '/energia/') return asset(env, request, '/energia.html');
      if (p === '/piston-bot-simulator') return asset(env, request, '/piston-bot-simulator.html');
      if (p === '/flyers-carrusel') return asset(env, request, '/flyers-carrusel.html');
      if (p === '/assets/contratos' || p === '/assets/contratos/') return asset(env, request, '/assets/contratos/index.html');
      // Blog Piston Bot: rutas limpias sin .html
      if (p === '/blogPISTONBOT' || p === '/blogPISTONBOT/') return asset(env, request, '/blogPISTONBOT/index.html');
      if (p.startsWith('/blogPISTONBOT/')) {
        const rest = p.slice('/blogPISTONBOT/'.length);
        if (rest && !rest.includes('.') && !rest.includes('/')) {
          return asset(env, request, '/blogPISTONBOT/' + rest + '.html');
        }
        return asset(env, request, p);
      }
      // URLs antiguas redirigen 301 para no perder posicionamiento
      if (p === '/blog/digitalizar-negocio/' || p === '/blog/digitalizar-negocio') {
        return Response.redirect(new URL('/blogPISTONBOT/automatizar-whatsapp-con-ia-negocio', url).toString(), 301);
      }
      if (p === '/blog/control-total/' || p === '/blog/control-total') {
        return Response.redirect(new URL('/blogPISTONBOT/', url).toString(), 301);
      }
      if (p === '/blog' || p === '/blog/') return Response.redirect(new URL('/blogPISTONBOT/', url).toString(), 301);
      if (p.startsWith('/blog/')) {
        const clean = p.slice(6).replace(/\.html$/, '');
        return Response.redirect(new URL('/blogPISTONBOT/' + clean, url).toString(), 301);
      }
      if (STATIC_EXACT.includes(p) || p.startsWith('/pistonbot-indexnow-')) {
        return asset(env, request, p);
      }

      // --- Partes dinamicas: si la PC esta apagada, aviso claro ---
      if (REMOTE_PREFIXES.some(x => p === x || p.startsWith(x))) {
        try { return await proxy(env, request); }
        catch (e) {
          if (p.startsWith('/public/setup') || p.startsWith('/setup')) {
            return new Response('El puente WhatsApp está apagado. Enciende la PC y vuelve a abrir este enlace.', {
              status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
          }
          return json({ ok: false, error: 'puente_apagado' }, 503);
        }
      }

      return asset(env, request, p);
    } catch (e) {
      return json({ ok: false, error: String(e && e.message || e).slice(0, 200) }, 502);
    }
  }
};
