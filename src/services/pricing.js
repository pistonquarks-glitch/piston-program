// Catalogo Piston Quarks - Plan 1/2/3 vigente 2026-12-10
// Suscripcion S/300/700/1300 mensual. Licencia permanente S/4000/12000/15000.
// Plan 1: 500 respuestas pregrabadas/mes (catalogo hasta 50 productos).
// Plan 2: 1000 mensajes pensados/mes + 1,000,000 tokens/mes.
// Plan 3: 3000 mensajes pensados/mes + 3,000,000 tokens/mes + OCR inteligente.
// Permanente: mensajes/OCR sin limite propio; tokens incluidos segun plan (no acumulables).
const PROMO = {
  active: false,
  name: 'Precio vigente',
  date: '2026-12-07',
  seatsTotal: 0,
  seatsUsed: 0,
  logicTreesFreePerClient: 50,
  note: 'Plan 1 S/300/mes o S/4000 permanente; Plan 2 S/700/mes o S/12000 permanente; Plan 3 S/1300/mes o S/15000 permanente. Plan 1: 500 respuestas/mes. Plan 2: 1000 mensajes pensados + 1M tokens/mes. Plan 3: 3000 mensajes pensados + 3M tokens/mes + OCR. Permanente: sin limite propio de mensajes/OCR; tokens incluidos por plan, no acumulables.'
};

const PLANS = {
  automatizadas: {
    id: 'automatizadas',
    label: 'Plan 1 · Arranque',
    kind: 'subscription',
    price: 300,
    regularPrice: 300,
    localPrice: 4000,
    discountPercent: 0,
    promo: false,
    durationMonths: 1,
    promoMinimumMonths: 1,
    tokensPerMonth: 0,
    messagesPerMonth: 500,
    localMessagesPerMonth: null,
    catalogProductsMonthly: 50,
    permanentTokensPerMonth: 0,
    permanentTokenMonths: 0,
    includedNumbers: 1,
    extraNumberDiscount: 0.10,
    features: [
      '500 respuestas pregrabadas/mes desde tu catálogo (hasta 50 productos)',
      'Flujo de respuestas por gatillos y catálogo',
      'Panel propio + directivas',
      '1 número WhatsApp',
      'Permanente: productos ampliados y respuestas sin límite propio, solo Meta'
    ]
  },
  cerebro_sin_ocr: {
    id: 'cerebro_sin_ocr',
    label: 'Plan 2 · Cerebro IA',
    kind: 'subscription',
    price: 700,
    regularPrice: 700,
    localPrice: 12000,
    discountPercent: 0,
    promo: false,
    durationMonths: 1,
    promoMinimumMonths: 1,
    tokensPerMonth: 1000000,
    messagesPerMonth: 1000, nonCumulative: true,
    localMessagesPerMonth: null,
    permanentTokensPerMonth: 5000000,
    permanentTokenMonths: 6,
    includedNumbers: 1,
    extraNumberDiscount: 0.10,
    features: [
      '1,000 mensajes pensados/mes + 1,000,000 tokens/mes',
      'Antes de responder lee la memoria, entiende el contexto y anota',
      'Registra pedidos y detecta clientes nuevos',
      '50 árboles de lógica gratis · Panel + directivas + programados',
      'Permanente: mensajes pensados sin límite propio + 5,000,000 tokens/mes por 6 meses'
    ]
  },
  cerebro_ocr: {
    id: 'cerebro_ocr',
    label: 'Plan 3 · Control',
    kind: 'subscription',
    price: 1300,
    regularPrice: 1300,
    localPrice: 15000,
    discountPercent: 0,
    promo: false,
    durationMonths: 1,
    promoMinimumMonths: 1,
    tokensPerMonth: 3000000,
    messagesPerMonth: 3000, nonCumulative: true,
    localMessagesPerMonth: null,
    permanentTokensPerMonth: 5000000,
    permanentTokenMonths: 8,
    includedNumbers: 1,
    extraNumberDiscount: 0.10,
    features: [
      'Todo lo del Plan 2: 3,000 mensajes pensados/mes + 3,000,000 tokens/mes',
      'OCR inteligente de imágenes: boletas, direcciones y productos',
      'Control de ingresos y egresos por WhatsApp (Yape/Plin/banco)',
      'Reportes de entrantes/salientes y dashboard de pagos y consumo',
      'Permanente: OCR y mensajes pensados sin límite propio + 5,000,000 tokens/mes por 8 meses'
    ]
  },
  // Legacy: se conservan para no romper pagos anteriores.
  subscription: {
    id: 'subscription',
    label: 'Suscripción mensual (legacy)',
    kind: 'subscription',
    price: 100,
    regularPrice: 100,
    discountPercent: 0,
    promo: false,
    durationMonths: 1,
    tokensPerMonth: 1000000,
    messagesPerMonth: 1000,
    includedNumbers: 1,
    extraNumberDiscount: 0.10,
    features: ['Plan heredado']
  },
  app_web: {
    id: 'app_web',
    label: 'APP / Alquiler (legacy)',
    kind: 'app',
    price: 500,
    regularPrice: 500,
    discountPercent: 0,
    promo: false,
    durationMonths: 6,
    tokensPerMonth: 5000000,
    messagesPerMonth: 5000,
    includedNumbers: 1,
    extraNumberDiscount: 0.10,
    features: ['Plan heredado']
  },
  app_fisico: {
    id: 'app_fisico',
    label: 'APP / Alquiler físico (legacy)',
    kind: 'app',
    price: 700,
    regularPrice: 700,
    discountPercent: 0,
    promo: false,
    durationMonths: 6,
    tokensPerMonth: 5000000,
    messagesPerMonth: 5000,
    includedNumbers: 1,
    extraNumberDiscount: 0.10,
    features: ['Plan heredado']
  }
};

const ADDONS = {
  reportes_graficos: {
    id: 'reportes_graficos',
    label: 'Reportes con gráficos (entrantes/salientes)',
    price: 50,
    regularPrice: 600,
    discountPercent: 91.7,
    promo: true,
    durationMonths: 1,
    features: ['Gráficas de mensajes', 'Entrantes vs salientes', 'Picos por hora']
  },
  crm: {
    id: 'crm',
    label: 'CRM de clientes',
    price: 70,
    regularPrice: 100,
    discountPercent: 30,
    promo: true,
    durationMonths: 1,
    features: ['Clientes y planes', 'Seguimiento comercial', 'Historial por cliente']
  }
};

function money(n) {
  const v = Number(n) || 0;
  return 'S/ ' + v.toFixed(2).replace(/\.00$/, '');
}

function pct(n) { return Number(n || 0).toFixed(Number(n) % 1 ? 1 : 0) + '%'; }

function quote(planId, extraNumbers, addonIds = []) {
  const plan = PLANS[String(planId || '')];
  if (!plan) return null;
  const extras = Math.max(0, Math.min(20, parseInt(extraNumbers, 10) || 0));
  const extraUnit = Math.round(plan.price * (1 - plan.extraNumberDiscount) * 100) / 100;
  const extrasRows = [];
  for (let i = 1; i <= extras; i++) {
    extrasRows.push({ number: plan.includedNumbers + i, label: 'Número ' + (plan.includedNumbers + i), price: extraUnit, discount: plan.extraNumberDiscount });
  }
  const extrasTotal = Math.round(extraUnit * extras * 100) / 100;
  const ids = Array.isArray(addonIds) ? addonIds : [];
  const addons = ids.map(id => ADDONS[String(id)]).filter(Boolean).map(a => ({
    id: a.id, label: a.label, price: a.price, regularPrice: a.regularPrice, discountPercent: a.discountPercent
  }));
  const addonsTotal = addons.reduce((s, a) => s + a.price, 0);
  const base = plan.price;
  const total = Math.round((base + extrasTotal + addonsTotal) * 100) / 100;
  const regularTotal = Math.round((plan.regularPrice + (plan.regularPrice * (1 - plan.extraNumberDiscount) * extras) + addons.reduce((s, a) => s + a.regularPrice, 0)) * 100) / 100;
  return {
    planId: plan.id,
    planLabel: plan.label,
    kind: plan.kind,
    promo: plan.promo,
    discountPercent: plan.discountPercent,
    durationMonths: plan.durationMonths,
    promoMinimumMonths: plan.promoMinimumMonths || null,
    base,
    baseLabel: money(base),
    regularPrice: plan.regularPrice,
    regularPriceLabel: money(plan.regularPrice),
    localPrice: plan.localPrice || null,
    localPriceLabel: plan.localPrice ? money(plan.localPrice) : null,
    localMessagesPerMonth: plan.localMessagesPerMonth === undefined ? null : plan.localMessagesPerMonth,
    extraUnit,
    extraUnitLabel: money(extraUnit),
    extras,
    extrasRows,
    extrasTotal,
    extrasTotalLabel: money(extrasTotal),
    addons,
    addonsTotal,
    addonsTotalLabel: money(addonsTotal),
    total,
    totalLabel: money(total),
    regularTotal,
    regularTotalLabel: money(regularTotal),
    totalNumbers: plan.includedNumbers + extras,
    tokensPerMonth: plan.tokensPerMonth * (plan.includedNumbers + extras),
    messagesPerMonth: plan.messagesPerMonth * (plan.includedNumbers + extras),
    logicTreesFree: PROMO.logicTreesFreePerClient,
    features: plan.features,
    note: plan.promo
      ? 'Black Friday: ' + pct(plan.discountPercent) + ' de descuento. Solo ' + PROMO.seatsTotal + ' clientes.'
      : (plan.kind === 'app' ? 'Pago por ' + plan.durationMonths + ' meses.' : 'Cobro mensual recurrente.')
  };
}

function catalog() {
  return {
    promo: { ...PROMO, remaining: Math.max(0, PROMO.seatsTotal - PROMO.seatsUsed) },
    plans: Object.values(PLANS).filter(p => p.promo || ['automatizadas', 'cerebro_sin_ocr', 'cerebro_ocr', 'subscription'].includes(p.id)).map(p => ({
      id: p.id,
      label: p.label,
      kind: p.kind,
      price: p.price,
      priceLabel: money(p.price),
      regularPrice: p.regularPrice,
      regularPriceLabel: money(p.regularPrice),
      localPrice: p.localPrice || null,
      localPriceLabel: p.localPrice ? money(p.localPrice) : null,
      messagesPerMonth: p.messagesPerMonth || null,
      localMessagesPerMonth: p.localMessagesPerMonth === undefined ? null : p.localMessagesPerMonth,
      discountPercent: p.discountPercent,
      discountLabel: p.discountPercent ? pct(p.discountPercent) + ' dto.' : '',
      promo: p.promo,
      durationMonths: p.durationMonths,
      promoMinimumMonths: p.promoMinimumMonths || null,
      tokensPerMonth: p.tokensPerMonth,
      messagesPerMonth: p.messagesPerMonth,
      catalogProductsMonthly: p.catalogProductsMonthly || null,
      permanentTokensPerMonth: p.permanentTokensPerMonth || 0,
      permanentTokenMonths: p.permanentTokenMonths || 0,
      nonCumulative: !!p.nonCumulative,
      includedNumbers: p.includedNumbers,
      extraNumberDiscount: p.extraNumberDiscount,
      features: p.features
    })),
    addons: Object.values(ADDONS).map(a => ({
      id: a.id, label: a.label, price: a.price, priceLabel: money(a.price),
      regularPrice: a.regularPrice, regularPriceLabel: money(a.regularPrice),
      discountPercent: a.discountPercent, discountLabel: pct(a.discountPercent) + ' dto.',
      features: a.features
    }))
  };
}

function suggestPlanByAmount(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return null;
  const list = catalog().plans;
  const perm = list.find(p => p.localPrice && Math.abs(p.localPrice - n) <= 0.02);
  if (perm) return { planId: perm.id, expected: perm.localPrice, detected: n, diff: 0, exact: true, tolerance: 0.02, kind: 'permanent' };
  const candidates = list.map(p => ({ planId: p.id, diff: Math.abs(p.price - n), price: p.price }));
  candidates.sort((a, b) => a.diff - b.diff);
  const best = candidates[0];
  const tolerance = 0.02;
  return {
    planId: best.planId,
    expected: best.price,
    detected: n,
    diff: best.diff,
    exact: best.diff <= tolerance,
    tolerance
  };
}

module.exports = { PLANS, ADDONS, PROMO, quote, catalog, money, suggestPlanByAmount };
