// Piston Bot en el dominio raiz: paginas estaticas 24/7, proxy al puente local
// solo para面板/paneles dinamicos, y simulador con IA real sin depender de la PC.
const ORIGIN_FALLBACK = 'https://wa.pistonquarks.store';
const STATIC_EXACT = ['/piston-bot-sitemap.xml', '/sitemap.xml', '/robots.txt', '/importaciones.html', '/energia.html'];
const REMOTE_PREFIXES = [
  '/panel-plan', '/panel-cliente', '/instalacion', '/setup', '/public/', '/admin', '/public/setup'
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

async function asset(env, request, pathname) {
  const u = new URL(request.url);
  const bust = String(pathname).match(/[^?]+\.([a-z0-9]+)$/i);
  u.pathname = pathname;
  if (!bust) u.searchParams.set('v', '20261201');
  const res = await env.ASSETS.fetch(new Request(u.toString(), request));
  const out = new Response(res.body, res);
  if (!bust) out.headers.set('Cache-Control', 'no-store');
  return out;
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
  return out;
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
    'Reglas aprendidas (aplicarlas siempre): ' + ((cfg.rules || []).join(' | ') || 'Ninguna')
  ].join('\n');
}

async function callAI(env, cfg, messages) {
  const key = env.OPENROUTER_API_KEY;
  if (!key) return 'Lo siento, el simulador no está disponible en este momento. Intenta más tarde.';
  const body = {
    model: env.MODEL || 'baidu/ernie-5.5-flash-preview:free',
    messages: [{ role: 'system', content: systemPrompt(cfg) }].concat(
      (messages || []).slice(-12).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content || '').slice(0, 1200) }))
    ),
    max_tokens: 400,
    temperature: 0.7
  };
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) return 'No pude responder ahora. Vuelve a intentarlo en unos segundos.';
  const d = await r.json();
  return String((d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '').trim()
    || 'Cuéntame un poco más y te ayudo con gusto.';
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    try {
      // --- Simulador con IA ---
      if (p === '/api/simulator/chat' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        if (b.mode === 'rules') {
          const reply = await callRuleAI(env, b.config || {}, b.text || '');
          return json({ ok: true, reply });
        }
        const reply = await callAI(env, b.config || {}, b.messages || []);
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

      // --- Paginas estaticas (no dependen de la laptop) ---
      if (p === '/piston-bot') return asset(env, request, '/piston-bot.html');
      if (p === '/importaciones/') return asset(env, request, '/importaciones.html');
      if (p === '/energia/') return asset(env, request, '/energia.html');
      if (p === '/piston-bot-simulator') return asset(env, request, '/piston-bot-simulator.html');
      if (p === '/flyers-carrusel') return asset(env, request, '/flyers-carrusel.html');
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
