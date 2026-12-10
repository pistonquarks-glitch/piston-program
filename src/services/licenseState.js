const fs = require('fs');
const path = require('path');
const licenseService = require('./licenseService');

function stateFile(dataDir) { return path.join(dataDir, 'license.json'); }
function readState(dataDir) {
  try { return JSON.parse(fs.readFileSync(stateFile(dataDir), 'utf8')); } catch { return null; }
}
function writeState(dataDir, state) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(stateFile(dataDir), JSON.stringify(state, null, 2), 'utf8');
  return state;
}
function getStatus(dataDir) {
  const state = readState(dataDir);
  if (!state) return { enforced: false, active: true, reason: 'SIN_LICENCIA_LOCAL', daysLeft: null };
  if (state.disabled) return { enforced: true, active: false, reason: state.disabledReason || 'DESACTIVADO', daysLeft: 0, plan: state.plan || (state.localActivation && state.localActivation.plan) || null, exp: (state.localActivation && state.localActivation.exp) || state.expiresAt || null };
  if (state.license && state.license.token) {
    const st = licenseService.statusFromState(state);
    return { enforced: true, ...st, tokenHint: state.license.token ? String(state.license.token).slice(0, 12) + '...' : null };
  }
  if (state.localActivation && state.localActivation.exp) {
    const exp = Date.parse(state.localActivation.exp);
    const now = Date.now();
    const active = Number.isFinite(exp) ? exp > now : !!state.localActivation.active;
    const daysLeft = Number.isFinite(exp) ? Math.max(0, Math.ceil((exp - now) / (24 * 60 * 60 * 1000))) : null;
    return { enforced: true, active, reason: active ? 'ACTIVA_LOCAL' : 'VENCIDA', daysLeft, plan: state.localActivation.plan || state.plan, exp: state.localActivation.exp, period: state.localActivation.period, subject: state.localActivation.subject };
  }
  return { enforced: false, active: true, reason: 'SIN_LICENCIA_LOCAL', daysLeft: null };
}
function applyToken(dataDir, token) {
  const v = licenseService.verifyLicense(token);
  if (!v.ok) return { ok: false, error: v.error };
  const state = { license: { token, payload: v.payload, appliedAt: new Date().toISOString() }, plan: v.payload.plan, planId: v.payload.planId };
  writeState(dataDir, state);
  return { ok: true, status: getStatus(dataDir), payload: v.payload };
}
function applyLocalActivation(dataDir, { plan='Plan 2', planId='annual', period='MES', days=30, subject='', deviceHash='' } = {}) {
  const now = Date.now();
  const exp = new Date(now + Math.max(1, parseInt(days,10)||30) * 24*60*60*1000).toISOString();
  const state = { plan, planId, localActivation: { active:true, plan, planId, period, days: Math.max(1, parseInt(days,10)||30), subject, deviceHash, iat: new Date(now).toISOString(), exp, appliedAt: new Date().toISOString() } };
  writeState(dataDir, state);
  return { ok:true, status: getStatus(dataDir) };
}
function deactivate(dataDir, reason = 'DESACTIVADO') {
  const prev = readState(dataDir) || {};
  prev.disabled = true;
  prev.disabledReason = reason;
  prev.disabledAt = new Date().toISOString();
  writeState(dataDir, prev);
  return getStatus(dataDir);
}
module.exports = { readState, writeState, getStatus, applyToken, applyLocalActivation, deactivate };