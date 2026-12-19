/* AI Copilot — static GitHub Pages demo.
   Everything (DB, importer, fake classifier, risk engine, PDF) is mocked in the browser.
   State lives in localStorage; "Сбросить демо" restores the seed. */

// ─── Config (mirrors config.py) ────────────────────────────────────────────────
const TAX_RATE = 0.03;
const LOW_CONF = 0.70;
const CATS = {
  income: ['Оплата от клиентов', 'Аванс от клиентов', 'Прочие доходы'],
  expense: ['Аренда офиса', 'Зарплата сотрудников', 'Налоги и взносы', 'Закупка товаров', 'Транспортные расходы',
    'Коммунальные услуги', 'Услуги связи', 'Банковские комиссии', 'Реклама и маркетинг', 'Оборудование и ПО', 'Прочие расходы'],
  personal: [],
};
const CAT_RU = { income: 'Доход', expense: 'Расход', personal: 'Личное' };

// ─── Demo statements (same shape as data/test_data/*.csv) ─────────────────────
const SAMPLES = {
  clean: {
    label: '✅ Чистая выписка',
    csv: `Дата;Контрагент;Описание операции;Кредит (приход);Дебет (расход);Остаток
03.01.2025;ТОО Альфа Строй;Оплата за консультационные услуги;350000;;350000
10.01.2025;БЦ Нурлы Тау;Аренда офиса за январь;;150000;200000
15.01.2025;ТОО Бета Ритейл;Аванс по договору №45;500000;;700000
20.01.2025;Beeline;Интернет офис;;9000;691000
25.01.2025;Сотрудник Ахметов;Зарплата за январь;;220000;471000
01.02.2025;Таргет Pro;Реклама в соцсетях;;65000;406000
05.02.2025;ТОО Омега;Счет №12 от 05.02;640000;;1046000
12.02.2025;ТОО Техно;Ноутбук для офиса;;420000;626000
14.02.2025;;Снятие наличных;;300000;326000
20.02.2025;Алсеко;Коммунальные услуги;;12500;313500
28.02.2025;Kaspi Bank;Комиссия за обслуживание;;1500;312000
10.03.2025;ТОО Прочее;Платёж;;25000;287000`,
  },
  messy: {
    label: '⚠️ Выписка с ошибками',
    csv: `Дата;Контрагент;Описание операции;Кредит (приход);Дебет (расход);Остаток
01.02.2025;ТОО Альфа Строй;Оплата за консультационные услуги;350000;;350000
02.02.2025;ТОО Бета Ритейл;Оплата по договору №45;500000;;850000
не дата;ИП Сергеев;Аванс по договору №46;200000;;1050000
04.02.2025;БЦ Нурлы Тау;Аренда офиса за февраль;;150000;700000
05.02.2025;Сотрудник Ахметов;Зарплата за февраль;abc;220000;480000
06.02.2025;КГД;Налог ИПН и ОПВ;1000;48000;432000
07.02.2025;Алсеко;Коммунальные услуги;;12500;419500
08.02.2025;Beeline;Интернет офис;-500;9000;410500
09.02.2025;Kaspi Bank;Комиссия за обслуживание;;;409000
10.02.2025;Таргет Pro;Реклама в соцсетях;;65000;344500
11.02.2025;Яндекс Такси;Такси по городу;;7800;999999
12.02.2025;ТОО Техно;Ноутбук для офиса;;420000;116200
14.02.2025;;Снятие наличных;;300000;-183800
15.02.2025;Перевод себе;Личный перевод на карту;;100000;-283800
16.02.2025;ТОО Омега;Счет №12 от 05.02;640000;;356200
17.02.2025;ТОО Прочее;Платёж;;25000;331200
18.02.2025;;xyz;;5000;326200
01.02.2025;ТОО Альфа Строй;Оплата за консультационные услуги;350000;;350000`,
  },
  bad: {
    label: '❌ Нет нужных колонок',
    csv: `Дата;Контрагент\n01.02.2025;X`,
  },
};

const KASYMOVA_CSV = `Дата;Контрагент;Описание операции;Кредит (приход);Дебет (расход)
01.10.2024;ТОО Альфа Строй;Оплата за консультационные услуги;850000;
05.10.2024;БЦ Нурлы Тау;Аренда офиса за октябрь;;180000
10.10.2024;Beeline;Интернет и мобильная связь;;15000
15.10.2024;Сотрудник Ахметов;Зарплата за октябрь;;250000
20.10.2024;Таргет Pro;Реклама в соцсетях;;65000
25.10.2024;;Снятие наличных;;300000
01.11.2024;ТОО Бета Ритейл;Аванс по договору №45;500000;
05.11.2024;ТОО Техно;Ноутбук для офиса;;420000
12.11.2024;Алсеко;Коммунальные услуги;;12500
20.11.2024;ТОО Прочее;Платёж;;25000
28.11.2024;ТОО Омега;Счет №12 от 05.11;640000;
05.12.2024;Яндекс Такси;Такси по городу;;7800
15.12.2024;Kaspi Bank;Комиссия за обслуживание;;4500
20.12.2024;ИП Жумабаев;Поступление;120000;`;

// ─── Fake LLM (port of modules/llm/fake.py) ───────────────────────────────────
const PERSONAL_KW = ['снятие', 'наличн', 'банкомат', 'atm', 'себе', 'личн', 'перевод на карту'];
const INCOME_RULES = [
  [['аванс', 'предоплат'], 'Аванс от клиентов', 0.90],
  [['оплата', 'договор', 'услуг', 'счет', 'счёт', 'инвойс', 'акт'], 'Оплата от клиентов', 0.90],
];
const EXPENSE_RULES = [
  [['аренд'], 'Аренда офиса', 0.95], [['зарплат', 'оклад'], 'Зарплата сотрудников', 0.95],
  [['налог', 'кпн', 'ипн', 'осмс', 'опв', 'взнос', 'соцотчисл'], 'Налоги и взносы', 0.90],
  [['коммунал', 'электро', 'отоплен', 'водоканал', 'алсеко'], 'Коммунальные услуги', 0.90],
  [['связ', 'мобильн', 'интернет', 'beeline', 'kcell', 'tele2', 'altel'], 'Услуги связи', 0.90],
  [['комисси'], 'Банковские комиссии', 0.90], [['реклам', 'маркетинг', 'таргет', 'соцсет'], 'Реклама и маркетинг', 0.90],
  [['такси', 'бензин', 'азс', 'транспорт', 'доставк'], 'Транспортные расходы', 0.85],
  [['ноутбук', 'компьютер', 'оборудован', 'лицензи', 'программн', '1с'], 'Оборудование и ПО', 0.85],
  [['закупк', 'товар', 'поставщик'], 'Закупка товаров', 0.85],
];
function matchRules(text, rules) {
  for (const [kws, sub, conf] of rules) {
    const hit = kws.find(k => text.includes(k));
    if (hit) return { sub, conf, hit };
  }
  return null;
}
function fakeClassify(tx) {
  const text = `${tx.counterparty || ''} ${tx.description || ''}`.toLowerCase();
  const p = PERSONAL_KW.find(k => text.includes(k));
  if (p) return { category: 'personal', subcategory: '', confidence: 0.85, reasoning: `Похоже на личную операцию (ключевое слово «${p}»).` };
  if (tx.direction === 'in') {
    const m = matchRules(text, INCOME_RULES);
    if (m) return { category: 'income', subcategory: m.sub, confidence: m.conf, reasoning: `Входящий платёж, ключевое слово «${m.hit}».` };
    return { category: 'income', subcategory: 'Прочие доходы', confidence: 0.40, reasoning: 'Входящий платёж без понятного описания — нужна проверка.' };
  }
  const m = matchRules(text, EXPENSE_RULES);
  if (m) return { category: 'expense', subcategory: m.sub, confidence: m.conf, reasoning: `Исходящий платёж, ключевое слово «${m.hit}».` };
  return { category: 'expense', subcategory: 'Прочие расходы', confidence: 0.40, reasoning: 'Исходящий платёж без понятного описания — нужна проверка.' };
}
const EXPLAIN = {
  large_cash_out: 'Крупное снятие наличных может быть расценено как **вывод средств без подтверждения деловой цели**. Налоговый орган вправе запросить обоснование.\n\n- Приложите документы, или\n- отнесите операцию к личным.',
  income_no_doc: 'Доход без подтверждающего документа (счёт, акт) трудно защитить при проверке.\n\n- Прикрепите **акт выполненных работ** или договор.',
  expense_no_doc: 'Расход без первичного документа может быть не принят как деловой.\n\n- Прикрепите счёт-фактуру, чек или акт.',
  round_amount: 'Круглые суммы сами по себе не нарушение, но привлекают внимание. Убедитесь, что есть договор или счёт.',
  unclassified: 'Операция не подтверждена бухгалтером, поэтому **не попадёт в расчёт налога**. Подтвердите категорию на экране проверки.',
  unknown_counterparty: 'Контрагент не указан, это усложняет подтверждение операции. Уточните получателя или отправителя.',
};

// ─── Risk engine (port of modules/risk_engine/rules.py) ───────────────────────
const isCash = tx => /снят|налич|банкомат|atm/.test(`${tx.description} ${tx.counterparty}`.toLowerCase());
const RISK_RULES = [
  { type: 'large_cash_out', severity: 'high', description: 'Крупное снятие наличных без подтверждённой цели',
    check: tx => tx.direction === 'out' && tx.amount >= 300000 && isCash(tx) },
  { type: 'income_no_doc', severity: 'medium', description: 'Крупный входящий платёж без подтверждающего документа',
    check: (tx, d) => tx.category === 'income' && tx.amount >= 500000 && !d },
  { type: 'expense_no_doc', severity: 'medium', description: 'Расход без первичного документа',
    check: (tx, d) => tx.category === 'expense' && tx.amount >= 100000 && !d },
  { type: 'round_amount', severity: 'low', description: 'Круглая сумма — нужно подтвердить назначение',
    check: tx => tx.amount >= 50000 && tx.amount % 100000 === 0 },
  { type: 'unclassified', severity: 'high', description: 'Операция не подтверждена бухгалтером',
    check: tx => !tx.approved_by && !tx.category },
  { type: 'unknown_counterparty', severity: 'low', description: 'Контрагент не указан',
    check: tx => !tx.counterparty || ['', '—', '-', 'нет'].includes(tx.counterparty.trim()) },
];

// ─── State ────────────────────────────────────────────────────────────────────
const KEY = 'copilot-demo-v1';
let S;
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const nid = k => (S.seq[k] = (S.seq[k] || 0) + 1);
const log = (action, entity_type, entity_id, details) => S.audit.unshift({ timestamp: now(), action, entity_type, entity_id, details: details || '' });

function seed() {
  S = { loggedIn: false, seq: {}, audit: [], reports: {},
    clients: [
      { id: 1, name: 'ИП Иванов Алексей', bin: '900101300123', tax_regime: 'USN' },
      { id: 2, name: 'ИП Касымова Айгерим', bin: '880515400456', tax_regime: 'USN' },
      { id: 3, name: 'ИП Сергеев Дмитрий', bin: '950712301789', tax_regime: 'USN' },
    ],
    periods: [
      { id: 1, client_id: 1, quarter: 'Q1', year: 2025, status: 'draft' },
      { id: 2, client_id: 2, quarter: 'Q4', year: 2024, status: 'draft' },
      { id: 3, client_id: 3, quarter: 'Q1', year: 2025, status: 'draft' },
    ],
    txs: [], risks: [], docs: [] };
  S.seq = { client: 3, period: 3 };
  // Period 2 comes pre-loaded: imported, AI-classified, confident ones accepted, 2 left for the accountant.
  importCsv(2, KASYMOVA_CSV);
  classifyAll(2);
  acceptConfident(2);
  S.audit = [];
  log('seed', 'period', 2, 'Демо-данные Касымовой загружены');
}
function load() {
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
  if (!S) { seed(); save(); }
}
function resetDemo() { localStorage.removeItem(KEY); seed(); S.loggedIn = true; save(); location.hash = '#/'; render(); showToast('Демо сброшено'); }

// ─── "Backend" ────────────────────────────────────────────────────────────────
const periodOf = id => S.periods.find(p => p.id === +id);
const clientOf = p => S.clients.find(c => c.id === p.client_id);
const txOf = id => S.txs.find(t => t.id === +id);
const periodTx = id => S.txs.filter(t => t.period_id === +id);

function parseNum(s) {
  s = (s || '').trim().replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
}
function parseDate(s) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec((s || '').trim());
  if (!m) return null;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[1] ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
const fmt = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fmt2 = n => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Port of the validating importer: returns the same {ok, imported, errors, warnings, summary} shape as the real API.
function importCsv(periodId, text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const delim = (lines[0] || '').includes(';') ? ';' : ',';
  const rows = lines.map(l => l.split(delim).map(c => c.trim()));
  const errors = [], warnings = [], good = [];
  const head = (rows[0] || []).map(h => h.toLowerCase());
  const col = re => head.findIndex(h => re.test(h));
  const iDate = col(/дата/), iCp = col(/контрагент/), iDesc = col(/описан|назначен/);
  const iIn = col(/кредит|приход/), iOut = col(/дебет|расход/), iBal = col(/остаток/);
  const fail = msg => ({ ok: false, error: msg, errors: [{ row: 0, error: msg }], summary: { rows_read: rows.length - 1, valid: 0, invalid: 0, total_in: 0, total_out: 0 } });
  if (iDate < 0) return fail('Нет колонки «Дата»');
  if (iIn < 0 || iOut < 0) return fail('Нет колонок «Дебет»/«Кредит»');
  let prevBal = null;
  const bad = e => { prevBal = null; errors.push(e); }; // balance chain is unverifiable across a rejected row
  const seen = new Set();
  rows.slice(1).forEach((r, k) => {
    const row = k + 2;
    const date = parseDate(r[iDate]);
    if (!date) return bad({ row, error: `Некорректная дата «${r[iDate] || ''}»` });
    const cin = parseNum(r[iIn]), cout = parseNum(r[iOut]);
    if (Number.isNaN(cin)) return bad({ row, error: `Некорректная сумма прихода «${r[iIn]}»` });
    if (Number.isNaN(cout)) return bad({ row, error: `Некорректная сумма расхода «${r[iOut]}»` });
    if ((cin || 0) < 0 || (cout || 0) < 0) return bad({ row, error: 'Отрицательная сумма' });
    if (cin && cout) return bad({ row, error: 'Заполнены и приход, и расход' });
    if (!cin && !cout) return bad({ row, error: 'Не указана сумма' });
    const direction = cin ? 'in' : 'out', amount = cin || cout;
    const bal = iBal >= 0 ? parseNum(r[iBal]) : null;
    if (bal !== null && !Number.isNaN(bal)) {
      const exp = prevBal === null ? null : prevBal + (direction === 'in' ? amount : -amount);
      if (exp !== null && Math.abs(exp - bal) > 0.01) warnings.push({ row, error: `Остаток не сходится: ожидалось ${fmt2(exp)}, в файле ${fmt2(bal)}` });
      prevBal = bal;
    }
    const tx = { date, counterparty: iCp >= 0 ? r[iCp] : '', description: iDesc >= 0 ? r[iDesc] : '', amount, direction };
    const sig = `${date}|${amount}|${direction}|${tx.description}`;
    if (seen.has(sig)) return warnings.push({ row: 0, error: `Дубликат пропущен: ${date} ${fmt2(amount)}` });
    seen.add(sig);
    good.push(tx);
  });
  const summary = { rows_read: rows.length - 1, valid: good.length, invalid: errors.length,
    total_in: good.filter(t => t.direction === 'in').reduce((a, t) => a + t.amount, 0),
    total_out: good.filter(t => t.direction === 'out').reduce((a, t) => a + t.amount, 0) };
  if (!good.length) return { ok: false, error: errors[0]?.error || 'Не найдено операций в файле', errors, warnings, summary };
  let imported = 0;
  for (const tx of good) {
    if (periodTx(periodId).some(t => t.date === tx.date && t.amount === tx.amount && t.direction === tx.direction && t.description === tx.description)) {
      warnings.push({ row: 0, error: `Уже импортировано ранее: ${tx.date} ${fmt2(tx.amount)}` });
      continue;
    }
    S.txs.push({ id: nid('tx'), period_id: +periodId, ...tx, llm_suggestion: null, llm_subcategory: null, llm_confidence: null,
      llm_reasoning: null, needs_review: false, category: null, subcategory: null, approved_by: null, review_status: null, doc: null });
    imported++;
  }
  log('upload_statement', 'period', periodId, `imported=${imported} errors=${errors.length} warnings=${warnings.length}`);
  return { ok: true, imported, errors, warnings, summary };
}
function classifyAll(periodId) {
  let n = 0;
  periodTx(periodId).filter(t => !t.approved_by).forEach(t => {
    const r = fakeClassify(t);
    Object.assign(t, { llm_suggestion: r.category, llm_subcategory: r.subcategory, llm_confidence: r.confidence,
      llm_reasoning: r.reasoning, needs_review: r.confidence < LOW_CONF });
    n++;
  });
  log('classify_all', 'period', periodId, `classified=${n} (fake LLM)`);
  return n;
}
function refreshStatus(periodId) {
  const txs = periodTx(periodId);
  periodOf(periodId).status = txs.length && txs.every(t => t.approved_by) ? 'reviewed' : 'draft';
  return periodOf(periodId).status;
}
function approve(id, category, subcategory) {
  const t = txOf(id);
  if (!CATS[category]) return { ok: false, detail: 'Недопустимая категория' };
  if (subcategory && !CATS[category].includes(subcategory)) return { ok: false, detail: 'Недопустимая подкатегория' };
  const same = category === t.llm_suggestion && (subcategory || '') === (t.llm_subcategory || '');
  Object.assign(t, { category, subcategory, approved_by: 'admin@mail.ru', review_status: same ? 'accepted' : 'edited' });
  log(same ? 'accept_transaction' : 'edit_transaction', 'transaction', id, `${category}${subcategory ? ' / ' + subcategory : ''}`);
  return { ok: true, review_status: t.review_status, period_status: refreshStatus(t.period_id) };
}
function acceptConfident(periodId) {
  const todo = periodTx(periodId).filter(t => !t.approved_by && t.llm_suggestion && !t.needs_review);
  todo.forEach(t => approve(t.id, t.llm_suggestion, t.llm_subcategory || ''));
  return todo.length;
}
function analyzeRisks(periodId) {
  const keep = S.risks.filter(r => r.period_id !== +periodId || r.status !== 'open');
  const fresh = [];
  periodTx(periodId).forEach(tx => RISK_RULES.forEach(rule => {
    if (!rule.check(tx, tx.doc)) return;
    if (keep.some(r => r.tx_id === tx.id && r.risk_type === rule.type)) return;
    fresh.push({ id: nid('risk'), period_id: +periodId, tx_id: tx.id, risk_type: rule.type, severity: rule.severity,
      description: `${rule.description} — ${tx.counterparty || 'без контрагента'}, ${fmt(tx.amount)} ₸`, status: 'open', explanation: null });
  }));
  S.risks = [...keep, ...fresh];
  log('analyze_risks', 'period', periodId, `found=${fresh.length}`);
  return fresh.length;
}
function summaryOf(periodId) {
  const sum = c => periodTx(periodId).filter(t => t.category === c).reduce((a, t) => a + t.amount, 0);
  const income = sum('income');
  return { income, expenses: sum('expense'), personal: sum('personal'), tax: income * TAX_RATE };
}

// ─── Router / shell ───────────────────────────────────────────────────────────
const $app = () => document.getElementById('app');
function render() {
  document.getElementById('auth-slot').innerHTML = S.loggedIn
    ? `<a href="#/login" onclick="logout()" class="btn btn-secondary btn-sm">Выйти</a>`
    : `<a href="#/login" class="btn btn-secondary btn-sm">Войти</a>`;
  const path = location.hash.replace(/^#/, '') || '/';
  let m;
  if (path === '/login') return pageLogin();
  if (!S.loggedIn) { location.hash = '#/login'; return; }
  if ((m = path.match(/^\/period\/(\d+)\/review$/)) && periodOf(m[1])) return pageReview(+m[1]);
  if ((m = path.match(/^\/period\/(\d+)\/audit$/)) && periodOf(m[1])) return pageAudit(+m[1]);
  if ((m = path.match(/^\/period\/(\d+)$/)) && periodOf(m[1])) return pagePeriod(+m[1]);
  return pageDashboard();
}
window.addEventListener('hashchange', render);
function logout() { S.loggedIn = false; save(); }
const refresh = (msg) => { save(); render(); if (msg) showToast(msg); };
const tpl = (id, html) => `<div id="${id}" class="modal-content-tpl" style="display:none">${html}</div>`;

// ─── Pages ────────────────────────────────────────────────────────────────────
function pageLogin() {
  $app().innerHTML = `<div class="page-header"><h1>Вход в систему</h1></div>
  <section class="card" style="max-width:440px;margin:0 auto">
    <div id="login-err"></div>
    <form onsubmit="doLogin(event)">
      <div class="field"><label>Email</label><input name="email" type="email" value="admin@mail.ru" required></div>
      <div class="field"><label>Пароль</label><input name="password" type="password" value="admin" required></div>
      <button type="submit" class="btn btn-primary">Войти</button>
    </form>
    <div style="margin-top:16px;color:#6b7280;font-size:13px">Демо-доступ: admin@mail.ru / admin (уже подставлен). Откройте «🎬 Сценарии» вверху.</div>
  </section>`;
}
function doLogin(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  if (f.get('email') === 'admin@mail.ru' && f.get('password') === 'admin') { S.loggedIn = true; log('login', 'user', 1); save(); location.hash = '#/'; render(); }
  else document.getElementById('login-err').innerHTML = '<div class="alert alert-error">Неверный логин или пароль</div>';
}

function pageDashboard() {
  const rows = S.periods.map(p => `<tr><td>${escapeHtml(clientOf(p).name)}</td><td>${p.quarter} ${p.year}</td>
    <td><span class="badge badge-${p.status}">${p.status}</span></td><td><a href="#/period/${p.id}" class="btn btn-sm">Открыть</a></td></tr>`).join('');
  const crow = S.clients.map(c => `<tr><td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.bin || '—')}</td><td>${c.tax_regime}</td></tr>`).join('');
  $app().innerHTML = `<div class="page-header"><h1>Рабочий стол</h1></div>
  <div class="two-col">
    <section class="card"><div class="card-head"><h2>Отчётные периоды</h2><button class="btn btn-primary" onclick="openModal('new-period-modal')">+ Новый период</button></div>
      <table class="table"><thead><tr><th>Клиент</th><th>Период</th><th>Статус</th><th></th></tr></thead><tbody>${rows}</tbody></table></section>
    <section class="card"><div class="card-head"><h2>Клиенты (ИП)</h2><button class="btn btn-secondary" onclick="openModal('new-client-modal')">+ Клиент</button></div>
      <table class="table"><thead><tr><th>Наименование</th><th>БИН/ИИН</th><th>Режим</th></tr></thead><tbody>${crow}</tbody></table></section>
  </div>
  ${tpl('new-client-modal', `<h3>Новый клиент</h3><form onsubmit="submitClient(event)">
    <div class="field"><label>Наименование ИП *</label><input name="name" required placeholder="ИП Иванов"></div>
    <div class="field"><label>БИН / ИИН</label><input name="bin" placeholder="123456789012"></div>
    <div class="field"><label>Налоговый режим</label><select name="tax_regime"><option>USN</option></select></div>
    <button class="btn btn-primary">Создать</button></form>`)}
  ${tpl('new-period-modal', `<h3>Новый период</h3><form onsubmit="submitPeriod(event)">
    <div class="field"><label>Клиент *</label><select name="client_id">${S.clients.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Квартал *</label><select name="quarter"><option>Q1</option><option>Q2</option><option>Q3</option><option>Q4</option></select></div>
    <div class="field"><label>Год *</label><input type="number" name="year" value="2025" min="2020" max="2030" required></div>
    <button class="btn btn-primary">Создать период</button></form>`)}`;
}
function submitClient(e) {
  e.preventDefault(); const f = new FormData(e.target);
  const id = nid('client');
  S.clients.push({ id, name: f.get('name'), bin: f.get('bin'), tax_regime: 'USN' });
  log('create_client', 'client', id, f.get('name')); closeModal(); refresh('Клиент создан');
}
function submitPeriod(e) {
  e.preventDefault(); const f = new FormData(e.target);
  const id = nid('period');
  S.periods.push({ id, client_id: +f.get('client_id'), quarter: f.get('quarter'), year: +f.get('year'), status: 'draft' });
  log('create_period', 'period', id); save(); closeModal(); showToast('Период создан'); location.hash = '#/period/' + id;
}

function pagePeriod(id) {
  const p = periodOf(id), c = clientOf(p), txs = periodTx(id), pending = txs.filter(t => !t.approved_by);
  const SEV_ORDER = { high: 0, medium: 1, low: 2 };
  const risks = S.risks.filter(r => r.period_id === id).sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]),
    open = risks.filter(r => r.status === 'open');  const sm = summaryOf(id), docs = txs.filter(t => t.doc);
  const step = (n, label, cls) => `<div class="step ${cls}"><span class="step-num">${n}</span><span>${label}</span></div>`;
  const s1 = txs.length ? 'done' : 'active';
  const s2 = pending.length === 0 && txs.length ? 'done' : txs.length ? 'active' : '';
  const s3 = open.length === 0 && risks.length ? 'done' : pending.length === 0 ? 'active' : '';
  const txRows = txs.map(t => `<tr class="${t.approved_by ? 'tx-done' : 'tx-pending'}">
    <td class="tx-date">${t.date}</td>
    <td class="tx-desc"><div class="tx-counterparty">${escapeHtml(t.counterparty || '—')}</div><div class="tx-note">${escapeHtml((t.description || '').slice(0, 80))}${t.doc ? ' 📎' : ''}</div></td>
    <td class="text-right tx-amount ${t.direction === 'in' ? 'amount-in' : 'amount-out'}">${t.direction === 'in' ? '+' : '−'}${fmt(t.amount)}</td>
    <td class="tx-ai">${t.llm_suggestion ? `<span class="badge badge-ai">${t.llm_suggestion}</span>
      <div class="confidence"><div class="conf-bar" style="width:${Math.round(t.llm_confidence * 100)}%" title="${Math.round(t.llm_confidence * 100)}% уверенность"></div></div>
      ${t.needs_review ? `<span class="badge badge-warning" title="${escapeHtml(t.llm_reasoning)}">❓ Нужна проверка</span>` : ''}` : '<span class="text-muted">—</span>'}</td>
    <td class="tx-category">${t.approved_by ? `<span class="badge badge-${t.category}">${{ income: '✅ Доход', expense: '💼 Расход', personal: '👤 Личное' }[t.category]}</span>` : '<span class="text-muted">Ожидает</span>'}</td>
    <td class="tx-actions"><a class="btn btn-sm ${t.approved_by ? 'btn-ghost' : 'btn-success'}" href="#/period/${id}/review">${t.approved_by ? '✎ Изменить' : '✓ Принять'}</a></td></tr>`).join('');
  const riskCards = risks.map(r => `<div class="risk-card risk-${r.severity} ${r.status !== 'open' ? 'risk-closed' : ''}">
    <div class="risk-header"><span class="risk-badge risk-${r.severity}">${{ high: '🔴 ВЫСОКИЙ', medium: '🟡 СРЕДНИЙ', low: '🔵 НИЗКИЙ' }[r.severity]}</span>
      ${r.status === 'resolved' ? '<span class="badge badge-success">Устранён</span>' : ''}${r.status === 'ignored' ? '<span class="badge badge-muted">Игнорирован</span>' : ''}</div>
    <p class="risk-desc">${escapeHtml(r.description)}</p>
    ${r.explanation ? `<div class="risk-explain markdown-content">${renderMarkdown(r.explanation)}</div>` : ''}
    <div class="risk-actions">${r.status === 'open' ? `${r.explanation ? '' : `<button class="btn btn-xs" onclick="explainRisk(${r.id})">💬 Объяснить</button>`}
      <button class="btn btn-xs btn-success" onclick="resolveRisk(${r.id},'resolved')">✓ Устранён</button>
      <button class="btn btn-xs btn-ghost" onclick="resolveRisk(${r.id},'ignored')">Игнорировать</button>` : ''}
      ${r.status === 'open' && ['income_no_doc', 'expense_no_doc', 'large_cash_out'].includes(r.risk_type) ? `<button class="btn btn-xs btn-secondary" onclick="openDocModal(${r.tx_id})">📎 Приложить документ</button>` : ''}</div></div>`).join('');
  $app().innerHTML = `
  <div class="page-header"><div><h1>${escapeHtml(c.name)}</h1><p class="subtitle">${p.quarter} ${p.year} · УСН 3% · <a href="#/">← Назад</a></p></div>
    <div class="header-actions"><a href="#/period/${id}/audit" class="btn btn-ghost">📋 Аудит</a>
    <button class="btn btn-success" onclick="exportPdf(${id})">📥 Скачать PDF</button></div></div>
  <div class="summary-grid">
    <div class="summary-card income"><div class="summary-label">Доходы</div><div class="summary-value">${fmt(sm.income)} ₸</div></div>
    <div class="summary-card tax"><div class="summary-label">Налог УСН 3%</div><div class="summary-value">${fmt(sm.tax)} ₸</div></div>
    <div class="summary-card expense"><div class="summary-label">Расходы</div><div class="summary-value">${fmt(sm.expenses)} ₸</div></div>
    <div class="summary-card risk ${open.length ? 'has-risks' : ''}"><div class="summary-label">Открытых рисков</div><div class="summary-value">${open.length}</div></div></div>
  <div class="steps">${step(1, 'Загрузить выписку', s1)}${step(2, 'Проверить операции', s2)}${step(3, 'Закрыть риски', s3)}${step(4, 'Скачать отчёт', '')}</div>
  <div class="two-col-wide"><div class="main-col">
    <section class="card"><div class="card-head"><h2>1. Загрузка документов</h2></div>
      <div class="upload-area"><div class="upload-block">
        <label class="upload-label">📊 Выписка Kaspi (в демо — .csv)<input type="file" id="statement-file" accept=".csv,.xlsx,.pdf" style="display:none"></label>
        <button class="btn btn-primary" onclick="uploadStatement(${id})">Загрузить выписку</button></div>
        <div class="upload-block"><span class="status-text">Или демо-выписка:</span>
          ${Object.entries(SAMPLES).map(([k, s]) => `<button class="btn btn-secondary btn-sm" onclick="uploadSample(${id},'${k}')">${s.label}</button>`).join(' ')}</div>
        <div id="import-report">${S.reports[id] || ''}</div></div></section>
    <section class="card"><div class="card-head"><h2>2. Операции (${txs.length})</h2><div class="action-row">${txs.length ? `
      <a href="#/period/${id}/review" class="btn btn-secondary">✎ Проверить операции</a>
      <button class="btn btn-ai" onclick="doClassify(${id}, this)">🤖 Классифицировать все</button>` : ''}</div></div>
      ${pending.length ? `<div class="alert alert-warning">⚠️ ${pending.length} операций ожидают подтверждения бухгалтера</div>` : txs.length ? '<div class="alert alert-success">✅ Все операции подтверждены</div>' : ''}
      ${txs.length ? `<div class="tx-table-wrap"><table class="table tx-table"><thead><tr><th>Дата</th><th>Описание / Контрагент</th><th class="text-right">Сумма ₸</th><th>AI предложение</th><th>Категория</th><th>Действия</th></tr></thead><tbody>${txRows}</tbody></table></div>` : '<p class="empty">Нет операций. Загрузите банковскую выписку.</p>'}
    </section></div>
    <div class="side-col"><section class="card"><div class="card-head"><h2>3. Налоговые риски</h2><button class="btn btn-sm btn-secondary" onclick="doAnalyze(${id})">🔍 Анализировать</button></div>
      ${riskCards || '<p class="empty">Нажмите «Анализировать» после подтверждения операций.</p>'}</section>
    <section class="card"><h2>📎 Документы (${docs.length})</h2>${docs.length ? `<ul class="doc-list">${docs.map(t => `<li>${escapeHtml(t.doc)} <span class="tx-note">→ ${escapeHtml(t.counterparty || 'без контрагента')}, ${fmt(t.amount)} ₸</span></li>`).join('')}</ul>` : '<p class="empty">Нет прикреплённых документов.</p>'}</section></div></div>
  ${tpl('doc-modal', '')}`;
}

function showReport(id, json) {
  const s = json.summary;
  const list = (items, cls) => items?.length ? `<div class="alert ${cls}"><ul>${items.map(i => `<li>${i.row ? 'Строка ' + i.row + ': ' : ''}${escapeHtml(i.error)}</li>`).join('')}</ul></div>` : '';
  let h = '';
  if (!json.ok) h += `<div class="alert alert-error">${escapeHtml(json.error)}</div>`;
  if (s && s.valid + s.invalid) h += `<div class="alert ${json.ok ? 'alert-success' : 'alert-warning'}">Прочитано строк: ${s.rows_read} · корректных: ${s.valid} · с ошибками: ${s.invalid}${json.ok ? ' · импортировано: ' + json.imported : ''}<br>Приход: +${fmt(s.total_in)} ₸ · Расход: −${fmt(s.total_out)} ₸ · Нетто: ${fmt(s.total_in - s.total_out)} ₸</div>`;
  h += list(json.errors?.filter(e => e.row), 'alert-error') + list(json.warnings, 'alert-warning');
  S.reports[id] = h;
}
function runImport(id, text) {
  const json = importCsv(id, text);
  showReport(id, json); save(); render();
  showToast(json.ok ? `Загружено ${json.imported} операций` : json.error, json.ok ? 'success' : 'error');
}
function uploadSample(id, key) { runImport(id, SAMPLES[key].csv); }
function uploadStatement(id) {
  const inp = document.getElementById('statement-file');
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    if (!f.name.toLowerCase().endsWith('.csv')) { showReport(id, { ok: false, error: 'В демо-версии поддерживается только .csv (xlsx/pdf работают в полной версии)', errors: [] }); save(); render(); return; }
    const r = new FileReader(); r.onload = () => runImport(id, r.result); r.readAsText(f);
  };
  inp.click();
}
function doClassify(id, btn) {
  btn.textContent = '⏳ Классификация...'; btn.disabled = true;
  setTimeout(() => { const n = classifyAll(id); refresh(`Классифицировано: ${n} (fake LLM)`); }, 700);
}
function doAnalyze(id) { const n = analyzeRisks(id); refresh(`Найдено рисков: ${n}`); }
function explainRisk(rid) {
  const r = S.risks.find(x => x.id === rid);
  const btn = event.target; btn.textContent = '⏳ Загрузка...'; btn.disabled = true;
  setTimeout(() => { r.explanation = EXPLAIN[r.risk_type] + '\n\n_🤖 Объяснение сгенерировано mock-LLM._'; log('explain_risk', 'risk', rid); refresh(); }, 600);
}
function resolveRisk(rid, action) {
  S.risks.find(x => x.id === rid).status = action; log('risk_' + action, 'risk', rid);
  refresh(action === 'resolved' ? 'Риск отмечен устранённым' : 'Риск проигнорирован');
}
function openDocModal(txId) {
  const t = txOf(txId);
  document.getElementById('doc-modal').innerHTML = `<h3>Прикрепить документ</h3>
    <p class="tx-note">${escapeHtml(t.counterparty || 'без контрагента')} · ${fmt(t.amount)} ₸ · ${escapeHtml(t.description)}</p>
    <form onsubmit="attachDoc(event, ${txId})"><div class="field"><label>Имя файла (в демо реальный файл не нужен)</label>
    <input name="file" value="${t.direction === 'in' ? 'Акт_выполненных_работ.pdf' : 'Счёт_фактура.pdf'}" required></div>
    <button class="btn btn-primary">Прикрепить</button></form>`;
  openModal('doc-modal');
}
function attachDoc(e, txId) {
  e.preventDefault(); const t = txOf(txId); t.doc = new FormData(e.target).get('file');
  log('attach_document', 'transaction', txId, t.doc);
  // The doc is evidence: re-run the rules so *_no_doc risks for this tx close themselves.
  S.risks.filter(r => r.tx_id === txId && r.status === 'open' && /_no_doc$/.test(r.risk_type)).forEach(r => { r.status = 'resolved'; });
  closeModal(); refresh('Документ прикреплён, связанный риск закрыт');
}

function pageReview(id) {
  const p = periodOf(id), c = clientOf(p), txs = periodTx(id), pending = txs.filter(t => !t.approved_by);
  const rows = txs.map(t => {
    const cat = t.category || t.llm_suggestion || (t.direction === 'in' ? 'income' : 'expense');
    const sub = t.approved_by ? t.subcategory : (t.llm_subcategory || '');
    return `<tr id="row-${t.id}"><td>${t.date}</td>
    <td><div class="tx-counterparty">${escapeHtml(t.counterparty || '—')}</div><div class="tx-note">${escapeHtml((t.description || '').slice(0, 80))}</div></td>
    <td class="text-right tx-amount ${t.direction === 'in' ? 'amount-in' : 'amount-out'}">${t.direction === 'in' ? '+' : '−'}${fmt(t.amount)}</td>
    <td>${t.llm_suggestion ? `<span class="badge badge-ai" title="${escapeHtml(t.llm_reasoning)}">${t.llm_suggestion}${t.llm_subcategory ? ' · ' + t.llm_subcategory : ''}</span>
      <div class="tx-note">${Math.round(t.llm_confidence * 100)}%${t.needs_review ? ' · ❓ проверить' : ''}</div>` : '<span class="text-muted">— (не классифицировано)</span>'}</td>
    <td><select class="cat-select" onchange="fillSubs(${t.id})">${Object.keys(CATS).map(k => `<option value="${k}" ${k === cat ? 'selected' : ''}>${CAT_RU[k]}</option>`).join('')}</select></td>
    <td><select class="sub-select" data-initial="${escapeHtml(sub || '')}"></select></td>
    <td class="status-cell">${t.review_status === 'accepted' ? '<span class="badge badge-success">Принято</span>' : t.review_status === 'edited' ? '<span class="badge badge-expense">Изменено</span>' : '<span class="text-muted">Ожидает</span>'}</td>
    <td><button class="btn btn-sm btn-success" onclick="saveTx(${t.id})">${t.approved_by ? '✎ Сохранить' : '✓ Принять'}</button></td></tr>`;
  }).join('');
  $app().innerHTML = `<div class="page-header"><div><h1>Проверка операций</h1>
    <p class="subtitle">${escapeHtml(c.name)} · ${p.quarter} ${p.year} · статус: <span class="badge badge-${p.status === 'reviewed' ? 'success' : 'draft'}">${p.status === 'reviewed' ? 'Проверен' : 'Черновик'}</span> · <a href="#/period/${id}">← К периоду</a></p></div>
    <div class="header-actions"><button class="btn btn-ai" onclick="doAcceptConfident(${id})">⚡ Принять все уверенные</button></div></div>
  ${txs.length ? `<div class="alert ${pending.length ? 'alert-warning' : 'alert-success'}">${pending.length ? `⚠️ Ожидают подтверждения: ${pending.length} из ${txs.length}` : '✅ Все операции подтверждены'}</div>
    <section class="card"><div class="tx-table-wrap"><table class="table tx-table"><thead><tr><th>Дата</th><th>Операция</th><th class="text-right">Сумма ₸</th><th>AI</th><th>Категория</th><th>Уточнение</th><th>Статус</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>`
    : '<p class="empty">Нет операций. Загрузите выписку на странице периода.</p>'}`;
  txs.forEach(t => fillSubs(t.id));
}
function fillSubs(id) {
  const row = document.getElementById('row-' + id);
  const subs = CATS[row.querySelector('.cat-select').value] || [];
  const sel = row.querySelector('.sub-select'), want = sel.dataset.initial || '';
  sel.innerHTML = '<option value="">—</option>' + subs.map(s => `<option value="${escapeHtml(s)}" ${s === want ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('');
  sel.disabled = !subs.length; sel.dataset.initial = '';
}
function saveTx(id) {
  const row = document.getElementById('row-' + id);
  const r = approve(id, row.querySelector('.cat-select').value, row.querySelector('.sub-select').value);
  if (!r.ok) return showToast(r.detail, 'error');
  save();
  row.querySelector('.status-cell').innerHTML = r.review_status === 'accepted' ? '<span class="badge badge-success">Принято</span>' : '<span class="badge badge-expense">Изменено</span>';
  showToast(r.review_status === 'edited' ? 'Сохранено (изменено вручную)' : 'Принято');
  if (r.period_status === 'reviewed') setTimeout(render, 600);
}
function doAcceptConfident(id) { const n = acceptConfident(id); refresh(`Принято: ${n}`); }

function pageAudit(id) {
  const logs = S.audit.map(l => `<tr><td class="tx-date">${l.timestamp}</td><td><code>${l.action}</code></td><td>${l.entity_type || '—'}</td><td>${l.entity_id || '—'}</td><td class="tx-note">${escapeHtml(l.details)}</td></tr>`).join('');
  $app().innerHTML = `<div class="page-header"><h1>Аудит-лог</h1><a href="#/period/${id}" class="btn btn-ghost">← Назад</a></div>
  <section class="card"><table class="table"><thead><tr><th>Время</th><th>Действие</th><th>Объект</th><th>ID</th><th>Детали</th></tr></thead><tbody>${logs || '<tr><td colspan="5" class="empty">Пока пусто</td></tr>'}</tbody></table></section>`;
}

// Mock "PDF": a printable HTML tax package (use the browser's Save as PDF).
function exportPdf(id) {
  const p = periodOf(id), c = clientOf(p), sm = summaryOf(id), txs = periodTx(id).filter(t => t.approved_by), risks = S.risks.filter(r => r.period_id === id);
  log('export_pdf', 'period', id); save();
  const w = window.open('', '_blank');
  w.document.write(`<!DOCTYPE html><meta charset="utf-8"><title>Налоговый пакет</title><style>body{font:14px system-ui;max-width:820px;margin:30px auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:5px 8px;text-align:left}.r{text-align:right}</style>
  <button onclick="print()" style="float:right">🖨 Печать / Сохранить как PDF</button>
  <h1>Налоговый пакет — ${escapeHtml(c.name)}</h1><p>${p.quarter} ${p.year} · УСН 3% · БИН/ИИН ${escapeHtml(c.bin || '—')} · <i>демо-документ, данные вымышлены</i></p>
  <h2>Итоги</h2><table><tr><td>Доходы</td><td class="r">${fmt(sm.income)} ₸</td></tr><tr><td>Расходы (не вычитаются при УСН)</td><td class="r">${fmt(sm.expenses)} ₸</td></tr><tr><td>Личные</td><td class="r">${fmt(sm.personal)} ₸</td></tr><tr><th>Налог к уплате (3%)</th><th class="r">${fmt(sm.tax)} ₸</th></tr></table>
  <h2>Подтверждённые операции (${txs.length})</h2><table><tr><th>Дата</th><th>Контрагент</th><th>Категория</th><th class="r">Сумма</th></tr>${txs.map(t => `<tr><td>${t.date}</td><td>${escapeHtml(t.counterparty || '—')}</td><td>${CAT_RU[t.category]}${t.subcategory ? ' · ' + escapeHtml(t.subcategory) : ''}</td><td class="r">${t.direction === 'in' ? '+' : '−'}${fmt(t.amount)}</td></tr>`).join('')}</table>
  <h2>Налоговые риски</h2>${risks.length ? `<ul>${risks.map(r => `<li>[${r.severity}] ${escapeHtml(r.description)} — <b>${r.status}</b></li>`).join('')}</ul>` : '<p>Анализ не запускался.</p>'}`);
  w.document.close();
}

// ─── Demo scenarios ───────────────────────────────────────────────────────────
const SCENARIOS = [
  { title: '1. Быстрый путь: выписка → отчёт за 1 минуту', go: 1, steps: [
    'Нажмите «✅ Чистая выписка» — 12 операций импортируются без ошибок.',
    '«🤖 Классифицировать все» — mock-LLM ставит категорию и уверенность (одна операция «Платёж» получит 40% и ❓).',
    '«✎ Проверить операции» → «⚡ Принять все уверенные», затем вручную примите оставшуюся.',
    'Вернитесь к периоду: доходы, налог 3% и статус «reviewed» посчитаны. «🔍 Анализировать» → риски; «📥 Скачать PDF».'] },
  { title: '2. Валидация «грязной» выписки', go: 3, steps: [
    'Нажмите «⚠️ Выписка с ошибками»: отчёт покажет строки с некорректной датой, суммой «abc», отрицательной суммой, приходом и расходом в одной строке, пустой суммой.',
    'Ниже — предупреждения: несходящийся остаток и дубликат (пропущен). Валидные строки всё равно импортируются.',
    'Нажмите ту же выписку ещё раз — «Уже импортировано ранее» (защита от повторной загрузки).',
    'Нажмите «❌ Нет нужных колонок» — импорт отклонён с понятной ошибкой.',
    'Можно загрузить и свой .csv (разделитель ; или ,).'] },
  { title: '3. Human-in-the-loop: AI предлагает, бухгалтер решает', go: 2, review: true, steps: [
    'На странице проверки у «Платёж» и «Поступление» уверенность 40% — AI просит проверки, массовое принятие их пропускает.',
    'Смените у «Поступление» категорию на «Личное» (или другую подкатегорию) и нажмите «Принять» — статус «Изменено», а не «Принято».',
    'Откройте «📋 Аудит» на странице периода: каждое принятие/правка записаны с временем.',
    'Все операции подтверждены → статус периода становится «Проверен».'] },
  { title: '4. Налоговые риски и документы', go: 2, steps: [
    'Нажмите «🔍 Анализировать»: сработают правила — снятие 300 000 ₸ наличными (высокий), доход ≥500 000 без акта, расход ≥100 000 без счёта, круглые суммы, «не подтверждено».',
    '«💬 Объяснить» — mock-LLM даёт пояснение (правила детерминированы, AI только объясняет).',
    '«📎 Приложить документ» у риска без документа → риск закрывается, документ появляется в списке.',
    '«Игнорировать» другой риск; счётчик «Открытых рисков» и шаги сверху обновляются.'] },
  { title: '5. Новый клиент и период с нуля', go: 0, steps: [
    'На рабочем столе: «+ Клиент» → создайте ИП, затем «+ Новый период».',
    'Загрузите демо-выписку, пройдите сценарий 1 уже на своём клиенте.',
    'Все данные хранятся только в вашем браузере (localStorage) — «↺ Сбросить демо» возвращает исходное состояние.'] },
];
function showScenarios() {
  document.getElementById('templates').innerHTML = `<div id="scn-modal">
    <h3>🎬 Сценарии демо</h3><p class="tx-note">Каждая кнопка сбрасывает демо, входит под admin и открывает нужный экран.</p>
    ${SCENARIOS.map((s, i) => `<div class="scn"><h4>${s.title}</h4><ol>${s.steps.map(t => `<li>${t}</li>`).join('')}</ol>
      <button class="btn btn-primary btn-sm" onclick="runScenario(${i})">▶ Запустить</button></div>`).join('')}</div>`;
  openModal('scn-modal');
}
function runScenario(i) {
  const s = SCENARIOS[i];
  localStorage.removeItem(KEY); seed(); S.loggedIn = true; save(); closeModal();
  location.hash = s.go ? `#/period/${s.go}${s.review ? '/review' : ''}` : '#/';
  render(); showToast('Сценарий запущен — следуйте шагам из «🎬 Сценарии»');
}

load();
render();
