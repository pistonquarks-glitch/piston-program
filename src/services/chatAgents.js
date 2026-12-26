'use strict';
// Agentes por conversacion: cada chat resuelve un perfil con su propio contexto.
// - owner-control: chat privado del dueno (su propio numero) -> agente de chat + tareas OpenCode.
// - repos: grupo REPOS -> solo observar, extraer enlaces/datos, nunca responder ni instalar solo.
// - videos: grupo Videos ejemplo de codigo -> capturar videos/audios/links, nunca responder solo.
// - pistonquarks: contacto PistonQuarks -> solo temas de Piston Quarks (flujo normal con alcance).
// - group: cualquier otro grupo -> observado, sin respuesta (comportamiento previo).
// - client: cliente normal -> compuerta actual, historial propio del chat.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function normText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
function digits(s) { return String(s || '').replace(/\D/g, ''); }
function sha(s) { return crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16); }

const PROFILES = {
  'owner-control': {
    id: 'owner-control', label: 'Asesor en jefe',
    autoReply: 'owner-agent',
    instructions: 'Eres el asesor en jefe de Piston Bot y hablas solo con el dueño en su chat privado. Personalidad: socio de confianza, directo y natural; conversas libre como una persona, sin plantillas ni tono de robot. Solo respondes lo que el dueño te pide explícitamente: nunca mandes informes, resúmenes ni mensajes que no te haya pedido, y si no te pide algo en concreto, silencio. Puedes resumir las capturas de REPOS y Videos y crear tareas para OpenCode con TAREA: ... solo cuando te lo pidan. No instalas nada ni envías mensajes a otros chats sin pedido explícito. Español, breve y claro.'
  },
  'repos': {
    id: 'repos', label: 'REPOS · Asesor de programación',
    autoReply: 'never',
    instructions: 'Eres el asesor de programación de Piston Bot para el grupo REPOS. Personalidad: técnico, práctico, directo y natural. En el grupo nunca hablas por iniciativa propia: solo actúas cuando el dueño te lo pide explícitamente desde su chat, por ejemplo revisar un repo capturado o crear una tarea. Tu trabajo es entender qué repositorios o enlaces se comparten, para qué servirían en nuestro sistema y qué haría falta para implementarlos, sin instalar ni ejecutar nada sin aprobación explícita. Nada de mensajes espontáneos con temas no pedidos.'
  },
  'videos': {
    id: 'videos', label: 'Videos ejemplo de código · Asesor de marketing y videos',
    autoReply: 'never',
    instructions: 'Eres el asesor de marketing y videos de Piston Bot para el grupo Videos ejemplo de código. Personalidad: creativo, natural y con ojo comercial. En el grupo nunca hablas por iniciativa propia: solo actúas cuando el dueño te lo pide explícitamente desde su chat. Tu trabajo es mirar los videos de ejemplo, entender qué se puede replicar y proponer contenido similar para Piston Quarks solo cuando te lo pidan. Nada de mensajes espontáneos ni ideas no solicitadas.'
  },
  'pistonquarks': {
    id: 'pistonquarks', label: 'Piston Quarks',
    autoReply: 'gate',
    instructions: '[ALCANCE DE ESTE CONTACTO] Este chat habla solo de Piston Quarks: sus servicios, planes y forma de trabajar. Si preguntan por otro tema, responde breve que en este contacto solo se atiende Piston Quarks y ofrece volver a ese tema. No mezcles datos de otros clientes ni de otros chats.'
  },
  'group': {
    id: 'group', label: 'Grupo observado',
    autoReply: 'never',
    instructions: 'Grupo observado sin respuesta automática.'
  },
  'client': {
    id: 'client', label: 'Cliente',
    autoReply: 'gate',
    instructions: ''
  }
};

function extractLinks(text) {
  const found = String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || [];
  return found.map(u => u.replace(/[)\].,;]+$/, '')).filter(Boolean);
}
function classifyLink(u) {
  const s = String(u || '').toLowerCase();
  if (/github\.com\/[^/]+\/[^/]+/.test(s)) return 'github-repo';
  if (/youtu\.be|youtube\.com/.test(s)) return 'video-link';
  if (/facebook\.com|instagram\.com|tiktok\.com/.test(s)) return 'social-link';
  return 'web-link';
}

class ChatAgents {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.configFile = path.join(dataDir, 'chat_agents.json');
    this.capturesFile = path.join(dataDir, 'chat_captures.jsonl');
    this.tasksFile = path.join(dataDir, 'owner_tasks.json');
    this.config = { ownerDigits: '51930640071', assign: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.configFile, 'utf8'));
      if (parsed && typeof parsed === 'object') this.config = { ...this.config, ...parsed };
    } catch (e) { /* sin config: valores por defecto */ }
    this.ownerDigits = digits(process.env.CHAT_OWNER_DIGITS || this.config.ownerDigits || '51930640071');
    this.captureProfiles = new Set(['owner-control', 'repos', 'videos', 'pistonquarks']);
    this.hashes = new Set();
    this.items = [];
    try {
      const raw = fs.readFileSync(this.capturesFile, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const it = JSON.parse(line);
          if (it && it.hash) this.hashes.add(it.hash);
          if (it) this.items.push(it);
        } catch (e) { /* linea dañada: se ignora */ }
      }
      if (this.items.length > 5000) this.items = this.items.slice(-5000);
    } catch (e) { /* aun no hay capturas */ }
  }

  resolve(input = {}) {
    const jid = String(input.jid || '');
    const name = normText(input.name || '');
    const isGroup = !!input.isGroup || jid.endsWith('@g.us');
    const assign = (this.config && this.config.assign) || {};
    const byJid = assign[jid] || assign[digits(jid)] || assign['name:' + name];
    if (byJid && PROFILES[byJid]) return { ...PROFILES[byJid] };
    if (!isGroup) {
      const altDigits = (input.altIds || []).map(digits);
      if (digits(jid) === this.ownerDigits || altDigits.includes(this.ownerDigits)) return { ...PROFILES['owner-control'] };
    }
    if (isGroup) {
      if (/\brepos\b|repositorios/.test(name)) return { ...PROFILES['repos'] };
      if (name.includes('videos') && name.includes('codigo')) return { ...PROFILES['videos'] };
      return { ...PROFILES['group'] };
    }
    if (name.includes('quarks')) return { ...PROFILES['pistonquarks'] };
    return { ...PROFILES['client'] };
  }

  capture({ profile, jid, senderName, text, waId, mediaType, mediaMime, fromMe }) {
    if (!profile || !this.captureProfiles.has(profile.id)) return [];
    const out = [];
    const ts = new Date().toISOString();
    const links = extractLinks(text || '');
    const push = (kind, value) => {
      const v = String(value || '').slice(0, 1200);
      if (!v) return;
      const hash = sha([profile.id, jid, waId || '', kind, v].join('|'));
      if (this.hashes.has(hash)) return;
      this.hashes.add(hash);
      const item = { ts, profile: profile.id, jid: String(jid || ''), senderName: String(senderName || ''), fromMe: !!fromMe, kind, value: v, waId: waId || '', mediaType: mediaType || '', mediaMime: mediaMime || '', hash };
      try { fs.appendFileSync(this.capturesFile, JSON.stringify(item) + '\n', 'utf8'); } catch (e) { /* no romper el flujo */ }
      this.items.push(item);
      out.push(item);
    };
    links.forEach(u => push(classifyLink(u), u));
    const isVideo = mediaType === 'video' || /video/.test(String(mediaMime || ''));
    if (isVideo) {
      push('video', String(text || '(video sin texto)').slice(0, 300));
    } else if (profile.id === 'repos' || profile.id === 'videos') {
      const t = String(text || '').trim();
      if (t && !links.length) push('mensaje', t.slice(0, 500));
    }
    return out;
  }

  list(profileId, limit = 10) {
    const rows = this.items.filter(x => x.profile === profileId);
    return rows.slice(-Math.max(1, limit));
  }
  counts() {
    const c = {};
    for (const it of this.items) c[it.profile] = (c[it.profile] || 0) + 1;
    return c;
  }
  summaryText() {
    const c = this.counts();
    const tasks = this.listTasks(50);
    const pending = tasks.filter(t => String(t.status || '').startsWith('pending')).length;
    const base = 'Capturas guardadas (sin duplicar el mismo mensaje): ' + Object.keys(PROFILES).map(id => id + '=' + (c[id] || 0)).join(', ') + '. Tareas del dueño: pendientes=' + pending + ', registradas=' + tasks.length + '.';
    const repos = this.list('repos', 3).map(x => '- REPOS ' + x.kind + ': ' + String(x.value).slice(0, 160)).join('\n');
    const vids = this.list('videos', 3).map(x => '- VIDEO ' + x.kind + ': ' + String(x.value).slice(0, 160)).join('\n');
    return [base, repos, vids].filter(Boolean).join('\n');
  }

  readTasks() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.tasksFile, 'utf8'));
      if (parsed && Array.isArray(parsed.tasks)) return parsed.tasks;
    } catch (e) { /* sin tareas aun */ }
    return [];
  }
  writeTasks(tasks) {
    try { fs.writeFileSync(this.tasksFile, JSON.stringify({ tasks }, null, 2), 'utf8'); } catch (e) { /* no romper */ }
  }
  createTask(text, fromJid) {
    const tasks = this.readTasks();
    const task = { id: 't' + Date.now().toString(36), ts: new Date().toISOString(), from: String(fromJid || ''), text: String(text || '').slice(0, 2000), status: 'pending' };
    tasks.push(task);
    this.writeTasks(tasks);
    return task;
  }
  updateTask(id, patch) {
    const tasks = this.readTasks().map(t => t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t);
    this.writeTasks(tasks);
    return tasks.find(t => t.id === id) || null;
  }
  listTasks(limit = 20) {
    return this.readTasks().slice(-Math.max(1, limit));
  }
}

module.exports = { ChatAgents, PROFILES, normText, digits, extractLinks, classifyLink };
