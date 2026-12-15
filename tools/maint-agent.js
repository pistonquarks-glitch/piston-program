// Agente de mantenimiento remoto de Piston Bot (corre en la PC del cliente).
// Solo llama HACIA AFUERA cada 20 s a https://pistonquarks.store/api/maint/*:
// no abre puertos entrantes. Ejecuta acciones permitidas (status, logs, diag,
// restart_motor, update_motor, scan_status) y devuelve resultados sin textos
// de mensajes (los logs se reducen a ts/msg/nivel/estado).
// Uso en la otra PC:  node maint-agent.js   (dejarlo corriendo; Ctrl+C para parar)
// Token: se genera solo la primera vez en maint-token.txt junto a este archivo.
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const WORKER = 'https://pistonquarks.store';
const VERSION = '1.0.0';
const DEVICE_ID = String(process.env.MAINT_DEVICE_ID || ('pc-' + os.hostname().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))).slice(0, 80);
const TOKEN_FILE = path.join(__dirname, 'maint-token.txt');
const APP_DIR = path.join(process.env.LOCALAPPDATA || '', 'PistonBot', 'app');

function getToken() {
  try {
    const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (t.length >= 16) return t;
  } catch (e) {}
  const t = crypto.randomBytes(24).toString('hex');
  try { fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 }); } catch (e) {}
  return t;
}
const TOKEN = getToken();

function request(method, urlStr, body) {
  return new Promise((resolve) => {
    try {
      const u = new URL(urlStr);
      const data = body ? Buffer.from(JSON.stringify(body)) : null;
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request({
        method, hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname + u.search,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length, 'User-Agent': 'PistonBot-MaintAgent/' + VERSION } : { 'User-Agent': 'PistonBot-MaintAgent/' + VERSION }
      }, (res) => {
        let b = '';
        res.on('data', (c) => { b += c; });
        res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(b || 'null') }); } catch (e) { resolve({ status: res.statusCode, json: null, raw: b.slice(0, 200) }); } });
      });
      req.on('error', () => resolve({ status: 0, json: null }));
      req.setTimeout(20000, () => { try { req.destroy(); } catch (e) {} resolve({ status: 0, json: null }); });
      if (data) req.write(data);
      req.end();
    } catch (e) { resolve({ status: 0, json: null }); }
  });
}

function execFileP(file, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs || 20000, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '').slice(0, 4000), err: String(stderr || '').slice(0, 500) });
    });
  });
}

function sha256File(p) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch (e) { return ''; }
}

function portListening(port) {
  return new Promise((resolve) => {
    const s = require('net').connect({ host: '127.0.0.1', port, timeout: 1500 });
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}

async function localGet(pathname) {
  const r = await request('GET', 'http://127.0.0.1:2016' + pathname);
  return { status: r.status, json: r.json };
}

function readLicenseSummary() {
  try {
    const raw = fs.readFileSync(path.join(APP_DIR, 'src', 'license.json'), 'utf8').replace(/^﻿/, '');
    const d = JSON.parse(raw);
    const na = d.localActivation || {};
    return { exp: na.exp || d.expiresAt || d.exp || null, plan: d.plan || na.plan || null, status: d.status || na.status || null };
  } catch (e) { return { error: 'sin_licencia_legible' }; }
}

async function actStatus() {
  const ports = {};
  for (const p of [2016, 2013, 2785, 11434]) ports[p] = await portListening(p);
  const docker = await execFileP('docker', ['ps', '--format', '{{.Names}}|{{.Status}}'], 20000);
  const health = await request('GET', 'http://127.0.0.1:2785/api/health');
  return {
    deviceId: DEVICE_ID, hostname: os.hostname(), version: VERSION, node: process.version, platform: process.platform,
    ports, appDirExists: fs.existsSync(APP_DIR),
    motorBridgeSha16: sha256File(path.join(APP_DIR, 'src', 'services', 'bridgeTest.js')).slice(0, 16),
    license: readLicenseSummary(),
    dockerOk: docker.ok, dockerPs: docker.ok ? docker.out.trim() : ('error: ' + (docker.err || docker.out).slice(0, 200)),
    openwaHealth: health.json ? health.json.status : null
  };
}

async function actLogs() {
  const logFile = path.join(APP_DIR, 'src', 'bot_events.log');
  let lines = [];
  try { lines = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).slice(-160); } catch (e) { return { error: 'sin_log', path: logFile }; }
  const events = [];
  for (const ln of lines) {
    try {
      const e = JSON.parse(ln);
      events.push({ ts: e.ts, level: e.level, msg: e.msg, status: e.status || null, event: e.event || null, action: e.action || null, error: e.error ? String(e.error).slice(0, 120) : null });
    } catch (err) {}
  }
  return { events: events.slice(-80) };
}

async function actDiag() {
  const st = await actStatus();
  const panel = await localGet('/mi-panel');
  const lic = await localGet('/admin/license/status');
  const wa = await localGet('/admin/account/whatsapp');
  return {
    status: st,
    panel2016: { http: panel.status },
    licenseReason: lic.json && lic.json.status ? lic.json.status.reason : null,
    brain: lic.json ? lic.json.brain : null,
    whatsapp: wa.json ? { connected: wa.json.connected, status: wa.json.status, pending: wa.json.pending } : null
  };
}

async function actScanStatus() {
  const wa = await localGet('/admin/account/whatsapp');
  if (!wa.json) return { error: 'sin_respuesta_puente_2016', http: wa.status };
  return { connected: wa.json.connected, status: wa.json.status, pending: wa.json.pending, phone: wa.json.phone, engineLoaded: wa.json.engineLoaded };
}

function portPid(port) {
  return execFileP('netstat', ['-ano', '-p', 'tcp'], 20000).then((r) => {
    for (const line of r.out.split(/\r?\n/)) {
      if (line.includes(':' + port + ' ') && /LISTENING/i.test(line)) {
        const parts = line.trim().split(/\s+/);
        const pid = parseInt(parts[parts.length - 1], 10);
        if (pid) return pid;
      }
    }
    return 0;
  });
}

async function restartMotor() {
  const pid = await portPid(2016);
  if (pid) await execFileP('taskkill', ['/PID', String(pid), '/F'], 20000);
  await new Promise((r) => setTimeout(r, 1500));
  const env = { ...process.env, PORT: '2016' };
  const child = spawn('node', ['src\\services\\bridgeTest.js'], { cwd: APP_DIR, env, detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  await new Promise((r) => setTimeout(r, 6000));
  const panel = await localGet('/mi-panel');
  return { killedPid: pid || null, newPid: child.pid || null, panelHttp: panel.status };
}

async function actUpdateMotor(params) {
  const expected = String((params && params.sha256) || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) return { error: 'falta_sha256_valido' };
  const url = 'https://pistonquarks.store/downloads/motor-conversacional.zip';
  const tmpZip = path.join(os.tmpdir(), 'pistonbot-motor-' + Date.now() + '.zip');
  await new Promise((resolve, reject) => {
    const file = fs.createWriteStream(tmpZip);
    https.get(url, (res) => {
      if (res.statusCode !== 200) { file.close(); reject(new Error('descarga_http_' + res.statusCode)); return; }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
    }).on('error', reject);
  });
  const got = sha256File(tmpZip);
  if (got !== expected) { try { fs.unlinkSync(tmpZip); } catch (e) {} return { error: 'sha_no_coincide', esperado: expected.slice(0, 16), recibido: got.slice(0, 16) }; }
  const bakDir = path.join(os.tmpdir(), 'pistonbot-maint-bak-' + Date.now());
  fs.mkdirSync(bakDir, { recursive: true });
  const PRESERVE = ['src\\license.json', '.env', 'src\\device_keys.json', 'src\\bot_directives.json', 'src\\bot_state.json', 'src\\companyFacts.json', 'data\\skills_config.json', 'data\\training_versions.json', 'data\\sim_conversations.json', 'data\\entrena_activa.json'];
  for (const rel of PRESERVE) {
    const src = path.join(APP_DIR, rel);
    if (fs.existsSync(src)) { try { const dst = path.join(bakDir, rel); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); } catch (e) {} }
  }
  try { const sk = path.join(APP_DIR, 'data', 'skills'); if (fs.existsSync(sk)) fs.cpSync(sk, path.join(bakDir, 'data', 'skills'), { recursive: true }); } catch (e) {}
  try { const en = path.join(APP_DIR, 'data', 'entrena'); if (fs.existsSync(en)) fs.cpSync(en, path.join(bakDir, 'data', 'entrena'), { recursive: true }); } catch (e) {}
  const ps = await execFileP('powershell.exe', ['-NoProfile', '-Command', "Expand-Archive -LiteralPath '" + tmpZip.replace(/'/g, "''") + "' -DestinationPath '" + APP_DIR.replace(/'/g, "''") + "' -Force"], 300000);
  for (const rel of PRESERVE) {
    const bak = path.join(bakDir, rel);
    if (fs.existsSync(bak)) { try { const dst = path.join(APP_DIR, rel); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(bak, dst); } catch (e) {} }
  }
  try { const bakSk = path.join(bakDir, 'data', 'skills'); if (fs.existsSync(bakSk)) fs.cpSync(bakSk, path.join(APP_DIR, 'data', 'skills'), { recursive: true }); } catch (e) {}
  try { const bakEn = path.join(bakDir, 'data', 'entrena'); if (fs.existsSync(bakEn)) fs.cpSync(bakEn, path.join(APP_DIR, 'data', 'entrena'), { recursive: true }); } catch (e) {}
  try { fs.unlinkSync(tmpZip); } catch (e) {}
  const restarted = await restartMotor();
  return { sha256: got, expandOk: ps.ok, expandErr: ps.ok ? null : (ps.err || ps.out).slice(0, 300), restart: restarted };
}

async function execute(action, params) {
  switch (action) {
    case 'status': return actStatus();
    case 'logs': return actLogs();
    case 'diag': return actDiag();
    case 'scan_status': return actScanStatus();
    case 'restart_motor': return restartMotor();
    case 'update_motor': return actUpdateMotor(params || {});
    default: return { error: 'accion_no_permitida: ' + action };
  }
}

let lastCmdId = '';
async function tick() {
  const poll = await request('GET', WORKER + '/api/maint/poll?deviceId=' + encodeURIComponent(DEVICE_ID) + '&token=' + encodeURIComponent(TOKEN) + '&v=' + encodeURIComponent(VERSION));
  if (!poll.json || !poll.json.ok) {
    if (poll.status === 404) {
      await request('POST', WORKER + '/api/maint/register', { deviceId: DEVICE_ID, token: TOKEN, hostname: os.hostname(), version: VERSION });
      console.log('[maint] registrado como ' + DEVICE_ID);
    }
    return;
  }
  const cmd = poll.json.command;
  if (!cmd || !cmd.id || cmd.id === lastCmdId) return;
  lastCmdId = cmd.id;
  console.log('[maint] orden ' + cmd.id + ': ' + cmd.action);
  let ok = true, data = null;
  try { data = await execute(cmd.action, cmd.params || {}); if (data && data.error) ok = false; }
  catch (e) { ok = false; data = { error: String(e && e.message || e).slice(0, 300) }; }
  await request('POST', WORKER + '/api/maint/result', { deviceId: DEVICE_ID, token: TOKEN, jobId: cmd.id, ok, data });
  console.log('[maint] resultado ' + cmd.id + ' ok=' + ok);
}

console.log('[maint] agente ' + DEVICE_ID + ' escuchando ordenes cada 20 s (saliente, sin puertos abiertos)');
tick().catch(() => {});
setInterval(() => { tick().catch(() => {}); }, 20000);
