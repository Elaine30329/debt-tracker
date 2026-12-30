import * as E from './engine.js';
import { demoDebts, demoCash } from './demo.js';

const STORAGE_KEY = 'qingsong-debt-v1';

const TYPES = {
  credit_card: { icon: '💳', label: '信用卡' },
  consumer_loan: { icon: '🏷️', label: '消费贷' },
  online_loan: { icon: '📱', label: '网贷' },
  mortgage: { icon: '🏠', label: '房贷' },
  car_loan: { icon: '🚗', label: '车贷' },
  private: { icon: '🤝', label: '亲友借款' },
  other: { icon: '📄', label: '其他' },
};

const METHODS = {
  equal_payment: { label: '等额本息' },
  equal_principal: { label: '等额本金' },
  interest_first: { label: '先息后本' },
};

const LEVELS = {
  low: { label: '低息', icon: '✅', color: '#18976b', soft: '#e4f6ee' },
  mid: { label: '中息', icon: '📊', color: '#b97a1c', soft: '#fff3df' },
  high: { label: '高息', icon: '⚡', color: '#cf4a43', soft: '#fdeceb' },
};

const CASH_CATEGORIES = {
  income: [
    { key: 'salary', label: '工资', icon: '💼' },
    { key: 'bonus', label: '奖金', icon: '🎁' },
    { key: 'side', label: '兼职', icon: '🛠️' },
    { key: 'invest', label: '理财', icon: '📈' },
    { key: 'transfer', label: '转入', icon: '🔄' },
    { key: 'other', label: '其他', icon: '✨' },
  ],
  expense: [
    { key: 'food', label: '餐饮', icon: '🍚' },
    { key: 'transport', label: '交通', icon: '🚌' },
    { key: 'rent', label: '房租', icon: '🏠' },
    { key: 'daily', label: '日用', icon: '🧴' },
    { key: 'fun', label: '娱乐', icon: '🎮' },
    { key: 'health', label: '医疗', icon: '💊' },
    { key: 'study', label: '学习', icon: '📚' },
    { key: 'repay', label: '还款', icon: '💳' },
    { key: 'other', label: '其他', icon: '✨' },
  ],
};

const TABS = ['board', 'debts', 'payments', 'cash', 'reminders', 'advice'];

const SORTS = {
  input: '输入顺序',
  remaining: '剩余本金',
  rate: '年化利率',
  progress: '还款进度',
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/* ---------------- 基础工具 ---------------- */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function p2(n) {
  return String(n).padStart(2, '0');
}

function fmt2(n) {
  const v = Number(n) || 0;
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function money(n) {
  return `¥${fmt2(n)}`;
}

function fmtDateCN(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  if (!m) return '—';
  return `${m[1]}年${Number(m[2])}月${Number(m[3])}日`;
}

function fmtMonth(dateStr) {
  const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || ''));
  return m ? `${m[1]}年${Number(m[2])}月` : '—';
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

function percentText(x) {
  return `${(Math.round((Number(x) || 0) * 1000) / 10).toFixed(1)}%`;
}

function typeMeta(type) {
  return TYPES[type] || TYPES.other;
}

/* ---------------- 数据存取 ---------------- */

function defaultSettings() {
  return { remindDays: 7, extraMonthly: 500, strategy: 'avalanche', sort: 'input', initialCash: 0, thresholds: { low: 8, high: 15 } };
}

function defaultState() {
  return { version: 2, debts: [], cash: [], settings: defaultSettings(), meta: { savedAt: null, backupAt: null } };
}

function safeDate(value, fallback = E.todayStr()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return fallback;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return fallback;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function normalizePayment(p) {
  if (!p || typeof p !== 'object') return null;
  if (p.type === 'prepay') {
    const amount = E.round2(Number(p.amount) || 0);
    if (!(amount > 0)) return null;
    return {
      id: String(p.id || uid('pay')),
      type: 'prepay',
      date: safeDate(p.date),
      amount,
      mode: p.mode === 'reduce_payment' ? 'reduce_payment' : 'reduce_term',
      note: String(p.note || '').slice(0, 60),
    };
  }
  const period = Math.max(1, Math.floor(Number(p.period) || 1));
  const amount = E.round2(Number(p.amount) || 0);
  if (!(amount > 0)) return null;
  const interest = E.round2(Math.min(amount, Math.max(0, Number(p.interest) || 0)));
  let principal = p.principal !== undefined
    ? E.round2(Math.max(0, Number(p.principal) || 0))
    : E.round2(amount - interest);
  if (principal > amount) principal = amount;
  return {
    id: String(p.id || uid('pay')),
    type: 'installment',
    period,
    date: safeDate(p.date),
    amount,
    principal,
    interest,
    note: String(p.note || '').slice(0, 60),
  };
}

function normalizeDebt(d) {
  if (!d || typeof d !== 'object') return null;
  return {
    id: String(d.id || uid('debt')),
    name: String(d.name || '未命名').slice(0, 40),
    type: TYPES[d.type] ? d.type : 'other',
    principal: E.round2(Math.max(0, Math.min(1e12, Number(d.principal) || 0))),
    annualRate: E.round2(Math.max(0, Math.min(100, Number(d.annualRate) || 0))),
    termMonths: Math.max(1, Math.min(600, Math.floor(Number(d.termMonths) || 1))),
    method: METHODS[d.method] ? d.method : 'equal_payment',
    startDate: safeDate(d.startDate),
    note: String(d.note || '').slice(0, 60),
    settleFee: E.round2(Math.max(0, Math.min(1e9, Number(d.settleFee) || 0))),
    payments: Array.isArray(d.payments) ? d.payments.map(normalizePayment).filter(Boolean) : [],
    createdAt: String(d.createdAt || new Date().toISOString()),
  };
}

function normalizeCash(t) {
  if (!t || typeof t !== 'object') return null;
  const amount = E.round2(Math.max(0, Math.min(1e12, Number(t.amount) || 0)));
  if (!(amount > 0)) return null;
  const type = t.type === 'income' ? 'income' : 'expense';
  const allowed = CASH_CATEGORIES[type].some((c) => c.key === t.category);
  return {
    id: String(t.id || uid('cash')),
    type,
    amount,
    category: allowed ? String(t.category) : 'other',
    date: safeDate(t.date),
    note: String(t.note || '').slice(0, 40),
    createdAt: String(t.createdAt || new Date().toISOString()),
  };
}

function uniqueIds(debts) {
  const seen = new Set();
  for (const debt of debts) {
    if (seen.has(debt.id)) debt.id = uid('debt');
    seen.add(debt.id);
    const paySeen = new Set();
    for (const p of debt.payments) {
      if (paySeen.has(p.id)) p.id = uid('pay');
      paySeen.add(p.id);
    }
  }
  return debts;
}

function normalizeState(data) {
  const base = defaultState();
  if (!data || typeof data !== 'object') return base;
  const debts = uniqueIds((Array.isArray(data.debts) ? data.debts : []).map(normalizeDebt).filter(Boolean));
  const cash = (Array.isArray(data.cash) ? data.cash : []).map(normalizeCash).filter(Boolean);
  const cashSeen = new Set();
  for (const t of cash) {
    if (cashSeen.has(t.id)) t.id = uid('cash');
    cashSeen.add(t.id);
  }
  const incoming = data.settings && typeof data.settings === 'object' ? data.settings : {};
  const settings = { ...base.settings, ...incoming };
  const thresholds = settings.thresholds && typeof settings.thresholds === 'object' ? settings.thresholds : {};
  settings.thresholds = {
    low: Number.isFinite(Number(thresholds.low)) && thresholds.low !== '' ? Math.max(0, Number(thresholds.low)) : 8,
    high: Number.isFinite(Number(thresholds.high)) && thresholds.high !== '' ? Math.max(0, Number(thresholds.high)) : 15,
  };
  if (settings.thresholds.high < settings.thresholds.low) {
    settings.thresholds.high = settings.thresholds.low;
  }
  settings.remindDays = [3, 7, 14, 30].includes(Number(settings.remindDays)) ? Number(settings.remindDays) : 7;
  settings.extraMonthly = Math.max(0, Math.min(1e9, Number(settings.extraMonthly) || 0));
  settings.initialCash = Math.max(-1e12, Math.min(1e12, Number(settings.initialCash) || 0));
  settings.strategy = settings.strategy === 'snowball' ? 'snowball' : 'avalanche';
  settings.sort = SORTS[settings.sort] ? settings.sort : 'input';
  const meta = {
    savedAt: data.meta && data.meta.savedAt ? String(data.meta.savedAt) : null,
    backupAt: data.meta && data.meta.backupAt ? String(data.meta.backupAt) : null,
  };
  return { version: 2, debts, cash, settings, meta };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) localStorage.setItem(`${STORAGE_KEY}-corrupt-${Date.now()}`, raw);
    } catch (e) { /* ignore */ }
    return defaultState();
  }
}

let saveTimer = null;
function save() {
  state.meta.savedAt = new Date().toISOString();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      toast('保存失败：浏览器存储空间不足');
    }
  }, 100);
}

/* ---------------- 运行时状态 ---------------- */

let state = loadState();
let ui = { tab: 'board', showAllPeriods: false, detailId: null };
let pendingConfirm = null;

function tabFromHash() {
  const hash = location.hash.replace(/^#\/?/, '');
  return TABS.includes(hash) ? hash : 'board';
}

function findDebt(id) {
  return state.debts.find((d) => d.id === id) || null;
}

function progressOf(item) {
  const { debt, stats } = item;
  if (stats.closed) return 1;
  if (!(debt.principal > 0)) return 0;
  return Math.max(0, Math.min(1, stats.paidPrincipal / debt.principal));
}

function sortedDebts() {
  const today = E.todayStr();
  const items = state.debts.map((debt, index) => ({
    debt,
    index,
    stats: E.debtStats(debt, state.settings.thresholds, today),
  }));
  const sort = state.settings.sort;
  if (sort === 'remaining') items.sort((a, b) => b.stats.remainingPrincipal - a.stats.remainingPrincipal);
  else if (sort === 'rate') items.sort((a, b) => (b.debt.annualRate || 0) - (a.debt.annualRate || 0));
  else if (sort === 'progress') items.sort((a, b) => progressOf(b) - progressOf(a));
  else items.sort((a, b) => a.index - b.index);
  return items;
}

function collectUnpaid(today) {
  const items = [];
  for (const debt of state.debts) {
    const stats = E.debtStats(debt, state.settings.thresholds, today);
    for (const p of stats.unpaidPeriods) items.push({ debt, p });
  }
  items.sort((a, b) => a.p.dueDate.localeCompare(b.p.dueDate) || String(a.debt.name).localeCompare(String(b.debt.name), 'zh'));
  return items;
}

/* ---------------- 渲染 ---------------- */

function updateDateChip() {
  const label = $('#today-label');
  if (label) label.textContent = fmtDateCN(E.todayStr());
}

function render() {
  const today = E.todayStr();
  const main = $('#main');
  if (!main) return;
  let html = '';
  if (ui.tab === 'board') html = renderBoard(today);
  else if (ui.tab === 'debts') html = renderDebts(today);
  else if (ui.tab === 'payments') html = renderPayments(today);
  else if (ui.tab === 'cash') html = renderCash(today);
  else if (ui.tab === 'reminders') html = renderReminders(today);
  else if (ui.tab === 'advice') html = renderAdvice(today);
  main.innerHTML = html;
  $$('.tab').forEach((btn) => {
    const active = btn.dataset.tab === ui.tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  });
  updateDateChip();
}

function welcomeHtml() {
  return `
    <section class="card welcome">
      <div class="welcome-icon" aria-hidden="true">🐷🌱</div>
      <h2>记录每一笔，早日上岸呀</h2>
      <p>把借款本金、利率、期数记进来，自动算出每月应还、此刻结清金额和还款进度。<br>还能记收支、看现金余额。数据只保存在这台设备的浏览器里，记得定期导出备份。</p>
      <div class="welcome-actions">
        <button class="btn primary" type="button" data-action="add-debt">＋ 新增第一笔债务</button>
        <button class="btn soft" type="button" data-action="load-demo">载入示例数据看看</button>
      </div>
    </section>
  `;
}

function cheerText(paid, total) {
  const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  if (pct >= 100) return { pct, text: '全部还清啦，恭喜上岸 🎉' };
  if (pct >= 80) return { pct, text: '胜利在望，再冲一小段就上岸啦 ✨' };
  if (pct >= 50) return { pct, text: '已经过半年线，继续保持呀 🌈' };
  if (pct >= 20) return { pct, text: '每一步都算数，慢慢来比较快 🍀' };
  return { pct, text: '先把每一笔记清楚，就已经赢了一半 💪' };
}

function cheerHtml(ps) {
  const cheer = cheerText(ps.paidPrincipal, ps.totalDebt);
  return `
    <section class="cheer-card">
      <span class="cheer-mascot" aria-hidden="true">🐷</span>
      <div class="cheer-bubble">
        <b>已还本金 ${cheer.pct}%</b>
        <span>${cheer.text}</span>
      </div>
    </section>
  `;
}

function payoffCardHtml(ps, cash) {
  const after = cash.balance - ps.payoffNow;
  const enough = after >= 0;
  return `
    <section class="card payoff-card">
      <div class="payoff-head">
        <span class="payoff-label">💸 此刻全部还清需</span>
        <span class="chip">含应计利息</span>
      </div>
      <div class="payoff-amount">${money(ps.payoffNow)}</div>
      <div class="payoff-break">剩余本金 ${money(ps.remainingPrincipal)} ＋ 已产生利息 ${money(ps.payoffAccrued)} ＋ 结清手续费 ${money(ps.payoffFee)}</div>
      <div class="payoff-cash">
        <div class="kv"><span>🐷 当前现金</span><b class="blue">${money(cash.balance)}</b></div>
        <div class="kv"><span>${enough ? '还清后还能剩' : '还清还差'}</span><b class="${enough ? 'green' : 'red'}">${money(Math.abs(after))}</b></div>
      </div>
      <div class="footer-row">
        <button class="btn soft tiny" type="button" data-action="go-tab" data-tab="cash">去记一笔收支 →</button>
      </div>
    </section>
  `;
}

function dueCard(title, cls, data) {
  return `
    <div class="card due-card ${cls}">
      <div class="due-title">📅 ${title}</div>
      <div class="due-amount">${money(data.total)}</div>
      <div class="due-split">本金 ${money(data.principal)}</div>
      <div class="due-split">利息 ${money(data.interest)}</div>
      <span class="mini-chip">${data.count} 笔</span>
    </div>
  `;
}

function debtRow(item, variant = 'progress') {
  const { debt, stats: st } = item;
  const lv = LEVELS[st.level];
  const p = progressOf(item);
  const pct = st.closed ? 100 : Math.min(100, Math.round(p * 100));
  const totalPlan = st.paidCount + st.remainingPeriods;
  const chip = st.closed || st.remainingPeriods === 0
    ? '已结清'
    : `${st.paidCount}/${totalPlan} · 剩${st.remainingPeriods}`;
  const right = variant === 'progress'
    ? `${money(st.paidPrincipal)} <em>/ ${money(debt.principal)}</em>`
    : `${money(st.remainingPrincipal)} <em>剩余</em>`;
  const metaLeft = variant === 'progress'
    ? `📅 ${esc(debt.startDate)}`
    : (st.closed ? '已结清' : `年化 ${(Number(debt.annualRate) || 0).toFixed(2)}% · 剩 ${st.remainingPeriods} 期`);
  const payoff = st.payoff || { principal: 0, accruedInterest: 0, fee: 0, total: 0 };
  const settleTitle = `剩余本金 ${money(payoff.principal)} + 已产生利息 ${money(payoff.accruedInterest)} + 结清手续费 ${money(payoff.fee)}`;
  const settleLine = st.closed
    ? `<span class="settle-line closed"><span>🎉 已结清，不用再还啦</span></span>`
    : `<span class="settle-line" title="${esc(settleTitle)}">
         <span>💸 此刻结清</span><b>${money(payoff.total)}</b>
       </span>`;
  return `
    <button class="debt-row" type="button" data-action="open-debt" data-id="${esc(debt.id)}">
      <span class="level-bar" style="background:${lv.color}"></span>
      <span class="debt-row-body">
        <span class="debt-line">
          <span class="debt-name">${typeMeta(debt.type).icon} ${esc(debt.name)}</span>
          <span class="debt-amount">${right}</span>
        </span>
        <span class="debt-meta"><span>${metaLeft}</span><span class="mini-chip">${chip}</span></span>
        <span class="progress-line">
          <span class="pct">${pct}%</span>
          <span class="progress"><i style="width:${Math.max(2, pct)}%;background:${lv.color}"></i></span>
        </span>
        ${settleLine}
      </span>
    </button>
  `;
}

function renderBoard(today) {
  const thresholds = state.settings.thresholds;
  const ps = E.portfolio(state.debts, { today, thresholds });
  if (!state.debts.length) return welcomeHtml() + backupCardHtml();

  const rows = sortedDebts();
  const cash = E.cashSummary(state.cash, { today, initialCash: state.settings.initialCash });
  const metrics = [
    ['总债务', money(ps.totalDebt), 'blue'],
    ['已还本金', money(ps.paidPrincipal), 'green'],
    ['剩余本金', money(ps.remainingPrincipal), 'red'],
    ['已还利息', money(ps.paidInterest), 'amber'],
    ['剩余利息', money(ps.remainingInterest), 'ink'],
    ['最长剩余期数', `${ps.maxRemainingPeriods} 期`, 'blue'],
  ].map(([label, value, cls]) => `
    <div class="metric"><span class="m-label">${label}</span><b class="m-value ${cls}">${value}</b></div>
  `).join('');

  const levelChips = ['low', 'mid', 'high'].map((key) => {
    const lv = LEVELS[key];
    return `<span class="level-chip" style="background:${lv.soft};color:${lv.color}">${lv.icon} ${lv.label} (${ps.byLevel[key]})</span>`;
  }).join('');

  const sortOptions = Object.entries(SORTS).map(([k, label]) =>
    `<option value="${k}" ${state.settings.sort === k ? 'selected' : ''}>${label}</option>`).join('');

  return `
    ${cheerHtml(ps)}
    <section class="card">
      <div class="card-head"><h2>📊 总览</h2><span class="chip">${state.debts.length} 笔</span></div>
      <div class="metrics">${metrics}</div>
    </section>
    <div class="due-grid">
      ${dueCard('本月应还', 'due-blue', ps.thisMonth)}
      ${dueCard('下月应还', '', ps.nextMonth)}
    </div>
    ${payoffCardHtml(ps, cash)}
    ${ps.overdue.count ? `
      <button class="overdue-banner" type="button" data-action="go-tab" data-tab="payments">
        <span>⚠️ 已逾期 ${ps.overdue.count} 笔，共 ${money(ps.overdue.total)}</span><span>去还款 →</span>
      </button>` : ''}
    <section class="card">
      <div class="card-cap">债务分类（未结清）</div>
      <div class="levels">${levelChips}</div>
    </section>
    ${backupCardHtml()}
    <section class="card">
      <div class="card-head">
        <h2>📈 各债务进度</h2>
        <label class="sort"><select id="sort-select" aria-label="排序方式">${sortOptions}</select></label>
      </div>
      <div class="debt-list">${rows.map((x) => debtRow(x, 'progress')).join('')}</div>
    </section>
  `;
}

function backupCardHtml() {
  return `
    <section class="card">
      <div class="backup-line">
        <span class="cap">💾 备份</span>
        <span class="backup-time">${state.meta.backupAt ? fmtDateTime(state.meta.backupAt) : '尚未导出'}</span>
      </div>
      <div class="backup-actions">
        <button class="btn soft" type="button" data-action="export">📤 导出</button>
        <button class="btn soft" type="button" data-action="import">📥 导入</button>
      </div>
    </section>
  `;
}

function renderDebts(today) {
  const ps = E.portfolio(state.debts, { today, thresholds: state.settings.thresholds });
  const rows = sortedDebts();
  const list = state.debts.length
    ? `<section class="card"><div class="debt-list">${rows.map((x) => debtRow(x, 'remaining')).join('')}</div></section>`
    : `<section class="card"><div class="empty"><span class="empty-icon">📋</span>还没有债务记录<br>点右上角「＋ 新增」开始</div></section>`;
  return `
    <div class="page-head">
      <h1>债务清单</h1>
      <button class="btn primary tiny" type="button" data-action="add-debt">＋ 新增</button>
    </div>
    <div class="hint">共 ${state.debts.length} 笔 · 未结清 ${ps.openCount} 笔 · 剩余本金 ${money(ps.remainingPrincipal)}</div>
    ${list}
  `;
}

function payRowHtml(item, today) {
  const { debt, p } = item;
  const overdueDays = p.dueDate < today ? E.daysBetween(p.dueDate, today) : 0;
  const tag = overdueDays > 0 ? `<span class="tag red">逾期 ${overdueDays} 天</span>` : '';
  return `
    <div class="pay-row">
      <div class="pay-main">
        <div class="pay-name">${typeMeta(debt.type).icon} ${esc(debt.name)} · 第 ${p.no} 期</div>
        <div class="pay-meta">📅 ${esc(p.dueDate)} ${tag}</div>
        <div class="pay-split">本金 ${money(p.principal)} · 利息 ${money(p.interest)}</div>
      </div>
      <div class="pay-side">
        <b>${money(p.payment)}</b>
        <button class="btn primary tiny" type="button" data-action="pay-period" data-id="${esc(debt.id)}" data-no="${p.no}">记已还</button>
      </div>
    </div>
  `;
}

function groupBlock(title, items, today, extra = '') {
  if (!items.length) return '';
  const total = items.reduce((a, x) => a + x.p.payment, 0);
  return `
    <div class="group-title"><span>${title}（${items.length} 笔）</span><span>${money(total)}</span></div>
    <section class="card" style="padding-top:4px;padding-bottom:4px">
      ${items.map((x) => payRowHtml(x, today)).join('')}
      ${extra}
    </section>
  `;
}

function renderPayments(today) {
  const unpaid = collectUnpaid(today);
  if (!unpaid.length) {
    return `
      <div class="page-head"><h1>还款</h1></div>
      <section class="card"><div class="empty"><span class="empty-icon">✅</span>${state.debts.length ? '没有待还的期数，全部结清了' : '还没有债务记录'}</div></section>
    `;
  }
  const thisMonthKey = E.monthKey(today);
  const nextMonthKey = E.monthKey(E.addMonths(today, 1));
  const overdue = unpaid.filter((x) => x.p.dueDate < today);
  const thisMonth = unpaid.filter((x) => x.p.dueDate >= today && E.monthKey(x.p.dueDate) === thisMonthKey);
  const nextMonth = unpaid.filter((x) => E.monthKey(x.p.dueDate) === nextMonthKey);
  const later = unpaid.filter((x) => E.monthKey(x.p.dueDate) > nextMonthKey);
  const laterShown = later.slice(0, 40);
  const laterExtra = later.length > 40
    ? `<button class="load-more" type="button" data-action="go-tab" data-tab="debts">还有 ${later.length - 40} 笔更晚的待还，按债务查看 →</button>`
    : '';
  const total = unpaid.reduce((a, x) => a + x.p.payment, 0);
  return `
    <div class="page-head"><h1>还款</h1></div>
    <div class="hint">待还 ${unpaid.length} 笔，合计 ${money(total)}（含未来各期）</div>
    ${groupBlock('已逾期', overdue, today)}
    ${groupBlock('本月待还', thisMonth, today)}
    ${groupBlock('下月待还', nextMonth, today)}
    ${groupBlock('更晚', laterShown, today, laterExtra)}
  `;
}

/* ---------------- 现金收支 ---------------- */

function cashCat(type, key) {
  const list = CASH_CATEGORIES[type] || CASH_CATEGORIES.expense;
  return list.find((c) => c.key === key) || list[list.length - 1];
}

function renderCashChart(summary, today) {
  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    const mk = E.monthKey(E.addMonths(today, -i));
    const found = summary.months.find((m) => m.month === mk);
    months.push(found || { month: mk, income: 0, expense: 0 });
  }
  const max = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]));
  return `
    <div class="cash-chart" role="img" aria-label="近 6 个月收支柱状图">
      ${months.map((m) => `
        <div class="chart-col">
          <div class="chart-bars">
            <i class="chart-bar income" style="height:${Math.max(4, Math.round((m.income / max) * 100))}%"></i>
            <i class="chart-bar expense" style="height:${Math.max(4, Math.round((m.expense / max) * 100))}%"></i>
          </div>
          <span class="chart-month">${Number(m.month.slice(5))}月</span>
        </div>`).join('')}
    </div>
    <div class="chart-legend"><span><i class="dot income"></i>收入</span><span><i class="dot expense"></i>支出</span></div>
  `;
}

function cashRowHtml(t) {
  const cat = cashCat(t.type, t.category);
  const isIncome = t.type === 'income';
  return `
    <div class="cash-row">
      <span class="cash-icon ${isIncome ? 'income' : 'expense'}">${cat.icon}</span>
      <div class="cash-main">
        <div class="cash-title">${cat.label}${t.note ? ` <span class="cash-note">· ${esc(t.note)}</span>` : ''}</div>
        <div class="cash-date">${esc(t.date)}</div>
      </div>
      <div class="cash-side">
        <b class="cash-amount ${isIncome ? 'income' : 'expense'}">${isIncome ? '+' : '-'}${money(t.amount)}</b>
        <div class="cash-actions">
          <button class="link-btn" type="button" data-action="edit-cash" data-id="${esc(t.id)}">编辑</button>
          <button class="link-btn red" type="button" data-action="delete-cash" data-id="${esc(t.id)}">删除</button>
        </div>
      </div>
    </div>
  `;
}

function renderCash(today) {
  const summary = E.cashSummary(state.cash, { today, initialCash: state.settings.initialCash });
  const groups = new Map();
  for (const t of state.cash) {
    const mk = E.monthKey(t.date);
    if (!groups.has(mk)) groups.set(mk, []);
    groups.get(mk).push(t);
  }
  const months = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
  const monthBlocks = months.map((mk) => {
    const items = groups.get(mk).slice().sort((a, b) =>
      String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));
    const m = summary.months.find((x) => x.month === mk) || { income: 0, expense: 0 };
    return `
      <div class="group-title"><span>${fmtMonth(mk)}</span><span>收入 ${money(m.income)} · 支出 ${money(m.expense)}</span></div>
      <section class="card cash-list">${items.map(cashRowHtml).join('')}</section>
    `;
  }).join('');
  return `
    <div class="page-head">
      <h1>现金收支</h1>
      <button class="btn primary tiny" type="button" data-action="add-cash">＋ 记一笔</button>
    </div>
    <section class="card cash-hero">
      <div class="cash-hero-top">
        <div>
          <span class="cash-hero-label">🐷 当前现金</span>
          <b class="cash-hero-value">${money(summary.balance)}</b>
        </div>
        <button class="btn soft tiny" type="button" data-action="edit-initial-cash">期初 ${money(summary.initialCash)} ✏️</button>
      </div>
      <div class="cash-month-grid">
        <div class="kv"><span>本月收入</span><b class="green">${money(summary.monthIncome)}</b></div>
        <div class="kv"><span>本月支出</span><b class="red">${money(summary.monthExpense)}</b></div>
        <div class="kv"><span>本月结余</span><b class="${summary.monthNet >= 0 ? 'blue' : 'red'}">${money(summary.monthNet)}</b></div>
      </div>
      <div class="hint" style="margin:8px 2px 0">当前现金 = 期初余额 ＋ 全部收入 − 全部支出</div>
    </section>
    <section class="card">
      <div class="card-head"><h2>📊 近 6 个月收支</h2><span class="chip">收入 vs 支出</span></div>
      ${renderCashChart(summary, today)}
    </section>
    ${monthBlocks || `<section class="card"><div class="empty"><span class="empty-icon">🧾</span>还没有收支记录<br>点右上角「＋ 记一笔」开始记吧</div></section>`}
  `;
}

function cashCatOptions(type, selected) {
  return (CASH_CATEGORIES[type] || CASH_CATEGORIES.expense)
    .map((c) => `<option value="${c.key}" ${c.key === selected ? 'selected' : ''}>${c.icon} ${c.label}</option>`)
    .join('');
}

function openCashForm(entry) {
  const editing = !!entry;
  const t = entry || { type: 'expense', category: 'food', amount: '', date: E.todayStr(), note: '' };
  openSheet(`
    <form class="sheet" id="cash-form" novalidate>
      <div class="sheet-head">
        <h2>${editing ? '编辑收支' : '记一笔'}</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>
      </div>
      <div class="sheet-body">
        <div class="field-grid">
          <label class="field"><span>类型</span>
            <select id="c-type">
              <option value="expense" ${t.type === 'expense' ? 'selected' : ''}>支出</option>
              <option value="income" ${t.type === 'income' ? 'selected' : ''}>收入</option>
            </select>
          </label>
          <label class="field"><span>分类</span>
            <select id="c-cat">${cashCatOptions(t.type, t.category)}</select>
          </label>
        </div>
        <div class="field-grid">
          <label class="field"><span>金额（元）</span>
            <input id="c-amount" type="number" inputmode="decimal" step="0.01" min="0.01" placeholder="0.00" value="${t.amount === '' ? '' : esc(t.amount)}">
          </label>
          <label class="field"><span>日期</span>
            <input id="c-date" type="date" value="${esc(t.date || E.todayStr())}">
          </label>
        </div>
        <label class="field"><span>备注（可选）</span>
          <input id="c-note" maxlength="40" placeholder="如：工资、房租、买菜" value="${esc(t.note || '')}">
        </label>
        <div class="form-error" id="c-error" role="alert"></div>
      </div>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-modal">取消</button>
        <button type="submit" class="btn primary">${editing ? '保存修改' : '保存'}</button>
      </div>
    </form>
  `);
  const form = $('#cash-form');
  if (!form) return;
  const typeSel = $('#c-type');
  if (typeSel) {
    typeSel.addEventListener('change', () => {
      const catSel = $('#c-cat');
      if (catSel) catSel.innerHTML = cashCatOptions(typeSel.value, '');
    });
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const type = typeSel ? typeSel.value : 'expense';
    const category = $('#c-cat').value;
    const amount = readNumberInput('#c-amount');
    const date = $('#c-date').value;
    const note = String($('#c-note').value || '').trim();
    const errors = [];
    if (!(amount > 0)) errors.push('金额需大于 0');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('请选择日期');
    if (!CASH_CATEGORIES[type].some((c) => c.key === category)) errors.push('请选择分类');
    if (errors.length) {
      const err = $('#c-error');
      if (err) err.textContent = errors.join('；');
      return;
    }
    const fields = { type, category, amount: E.round2(amount), date, note };
    if (editing) {
      Object.assign(entry, fields);
    } else {
      state.cash.push({ id: uid('cash'), ...fields, createdAt: new Date().toISOString() });
    }
    save();
    render();
    closeSheet();
    toast(editing ? '已保存修改' : `已记下${type === 'income' ? '收入' : '支出'}`);
  });
}

function openInitialCashForm() {
  openSheet(`
    <form class="sheet" id="initial-cash-form" novalidate>
      <div class="sheet-head">
        <h2>期初余额</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>
      </div>
      <div class="sheet-body">
        <div class="info-line">🐷 开始记账前手头已有的现金，可填 0 或负数调整</div>
        <label class="field"><span>期初余额（元）</span>
          <input id="ic-amount" type="number" inputmode="decimal" step="0.01" value="${esc(state.settings.initialCash || 0)}">
        </label>
        <div class="form-error" id="ic-error" role="alert"></div>
      </div>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-modal">取消</button>
        <button type="submit" class="btn primary">保存</button>
      </div>
    </form>
  `);
  const form = $('#initial-cash-form');
  if (!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = String($('#ic-amount').value || '').trim();
    const value = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(value) || Math.abs(value) > 1e9) {
      const err = $('#ic-error');
      if (err) err.textContent = '请输入有效的金额';
      return;
    }
    state.settings.initialCash = E.round2(value);
    save();
    render();
    closeSheet();
    toast('期初余额已更新');
  });
}

function renderReminders(today) {
  const days = state.settings.remindDays;
  const unpaid = collectUnpaid(today);
  const overdue = unpaid.filter((x) => x.p.dueDate < today);
  const dueToday = unpaid.filter((x) => x.p.dueDate === today);
  const soon = unpaid.filter((x) => {
    const diff = E.daysBetween(today, x.p.dueDate);
    return diff > 0 && diff <= days;
  });
  const dayOptions = [3, 7, 14, 30].map((n) =>
    `<option value="${n}" ${days === n ? 'selected' : ''}>提前 ${n} 天</option>`).join('');
  const hasAny = overdue.length + dueToday.length + soon.length > 0;
  return `
    <section class="card">
      <div class="card-head"><h2>🔔 到期提醒</h2><span class="chip">未来 ${days} 天</span></div>
      ${hasAny ? `
        ${groupBlock('已逾期', overdue.slice(0, 10), today)}
        ${groupBlock('今天到期', dueToday, today)}
        ${groupBlock(`未来 ${days} 天内`, soon.slice(0, 15), today, soon.length > 15 ? `<div class="hint" style="padding:6px 2px">还有 ${soon.length - 15} 笔，去「还款」查看全部</div>` : '')}
      ` : `<div class="empty"><span class="empty-icon">🍃</span>${state.debts.length ? `未来 ${days} 天内没有到期的还款` : '还没有债务记录'}</div>`}
      <div class="setting-row" style="margin-top:12px">
        <span>提前提醒天数</span>
        <select id="remind-days" aria-label="提前提醒天数">${dayOptions}</select>
      </div>
      <div class="footer-row">
        <button class="btn soft" type="button" data-action="export-ics">📆 导出到期日历（.ics）</button>
      </div>
    </section>
    <div class="tip-card blue">📲 在手机浏览器里选择「添加到主屏幕」，以后可像 App 一样打开，离线也能用。导出的 .ics 日历导入系统日历后，到期前一天会自动提醒。</div>
    <section class="card">
      <div class="card-head"><h2>🔐 数据管理</h2></div>
      <div class="hint" style="margin:0 0 10px">数据只存在本机浏览器。清空后无法恢复，请先导出备份。</div>
      <div class="footer-row">
        <button class="btn soft" type="button" data-action="export">📤 导出备份</button>
        <button class="btn soft" type="button" data-action="import">📥 导入备份</button>
        <button class="btn danger" type="button" data-action="clear-data">清空所有数据</button>
      </div>
    </section>
  `;
}

function adviceResultHtml(plan, base, extra) {
  if (extra > 0) {
    const saveInterest = Math.max(0, base.totalInterest - plan.totalInterest);
    const monthsSaved = Math.max(0, base.months - plan.months);
    return `
      <div class="result-big">若每月多还 <b>${money(extra)}</b>，预计 <b>${plan.months}</b> 个月结清（${fmtMonth(plan.payoffDate)}），
        比只还最低少付利息 <b>${money(saveInterest)}</b>，提前 <b>${monthsSaved}</b> 个月。</div>
      <div class="hint" style="margin:0">只还最低：约 ${base.months} 个月，利息 ${money(base.totalInterest)}；额外还款后：利息 ${money(plan.totalInterest)}。</div>
    `;
  }
  return `
    <div class="result-big">按当前最低还款，预计 <b>${base.months}</b> 个月结清（${fmtMonth(base.payoffDate)}），还需利息约 <b>${money(base.totalInterest)}</b>。</div>
    <div class="hint" style="margin:0">试试在上面填写「每月额外还款」，看看能提前多少个月、少付多少利息。</div>
  `;
}

function renderAdvice(today) {
  const thresholds = state.settings.thresholds;
  const ps = E.portfolio(state.debts, { today, thresholds });
  const open = ps.stats.filter((x) => !x.stats.closed);
  if (!open.length) {
    return `
      <div class="page-head"><h1>建议</h1></div>
      <section class="card"><div class="empty"><span class="empty-icon">💡</span>${state.debts.length ? '全部债务已结清，恭喜上岸 🎉' : '还没有债务记录，先添加一笔再来看建议'}</div></section>
    `;
  }
  const strategy = state.settings.strategy;
  const extra = state.settings.extraMonthly;
  const cash = E.cashSummary(state.cash, { today, initialCash: state.settings.initialCash });
  const base = E.simulateExtra(state.debts, 0, strategy, today);
  const plan = E.simulateExtra(state.debts, extra, strategy, today);
  const ranking = E.priorityList(state.debts, strategy, thresholds);
  const high = open.filter((x) => x.stats.level === 'high');
  const highTotal = high.reduce((a, x) => a + x.stats.remainingPrincipal, 0);
  const highInterest = high.reduce((a, x) => a + x.stats.remainingInterest, 0);

  const rankHtml = ranking.map((x, i) => `
    <div class="priority-item">
      <span class="rank">${i + 1}</span>
      <div class="priority-main">
        <div class="priority-name">${typeMeta(x.debt.type).icon} ${esc(x.debt.name)}</div>
        <div class="priority-meta">年化 ${(Number(x.debt.annualRate) || 0).toFixed(2)}% · 剩 ${x.stats.remainingPeriods} 期 · 剩余利息 ${money(x.stats.remainingInterest)}</div>
      </div>
      <div class="priority-side">${money(x.stats.remainingPrincipal)}<small>剩余本金</small></div>
    </div>
  `).join('');

  return `
    <div class="page-head"><h1>建议</h1></div>
    <section class="card">
      <div class="card-head"><h2>💡 债务体检</h2><span class="chip">${open.length} 笔未结清</span></div>
      <div class="advice-hero">
        <div class="kv"><span>剩余本金</span><b class="blue">${money(ps.remainingPrincipal)}</b></div>
        <div class="kv"><span>剩余利息（按计划）</span><b class="amber">${money(ps.remainingInterest)}</b></div>
        <div class="kv"><span>高息债务</span><b class="${high.length ? 'red' : 'green'}">${high.length} 笔 · ${money(highTotal)}</b></div>
        <div class="kv"><span>高息债务剩余利息</span><b class="${high.length ? 'red' : 'ink'}">${money(highInterest)}</b></div>
        <div class="kv"><span>💸 此刻全部还清</span><b class="red">${money(ps.payoffNow)}</b></div>
        <div class="kv"><span>🐷 当前现金</span><b class="blue">${money(cash.balance)}</b></div>
      </div>
      ${cash.balance >= ps.payoffNow ? '<div class="tip-card" style="margin-top:10px;margin-bottom:0">🎉 按现在的现金，已经够一次性还清全部债务啦！</div>' : ''}
    </section>
    ${high.length ? `<div class="tip-card">⚡ 有 ${high.length} 笔高息债务（年化 ≥ ${thresholds.high}%）。优先还它们，每少欠一天就少付一天高息。</div>` : ''}
    <section class="card">
      <div class="card-head"><h2>🧭 优先还款顺序</h2></div>
      <div class="choice">
        <div class="choice-row">
          <label><input type="radio" name="strategy" value="avalanche" ${strategy === 'avalanche' ? 'checked' : ''}> 雪崩法</label>
          <label><input type="radio" name="strategy" value="snowball" ${strategy === 'snowball' ? 'checked' : ''}> 雪球法</label>
        </div>
      </div>
      <div class="hint" style="margin:0 0 6px">${strategy === 'avalanche'
        ? '雪崩法：先集中还年化利率最高的那笔，总利息最省。'
        : '雪球法：先还余额最少的那笔，最快清掉一笔、更容易坚持。'}</div>
      ${rankHtml}
    </section>
    <section class="card">
      <div class="card-head"><h2>🚀 多还一点会怎样</h2></div>
      <form class="extra-form" id="extra-form" novalidate>
        <label class="field"><span>每月额外还款（元）</span>
          <input id="extra-input" type="number" inputmode="decimal" min="0" step="100" value="${extra}">
        </label>
        <button class="btn primary" type="submit">算一算</button>
      </form>
      <div class="hint" style="margin:8px 0 10px">按「${strategy === 'avalanche' ? '雪崩法' : '雪球法'}」顺序投入额外还款，优先冲抵优先级最高的债务。</div>
      <div id="advice-result">${adviceResultHtml(plan, base, extra)}</div>
    </section>
  `;
}

/* ---------------- 弹层 ---------------- */

const sheetEl = document.getElementById('sheet');

function openSheet(html) {
  if (!sheetEl) return;
  sheetEl.innerHTML = html;
  if (!sheetEl.open) sheetEl.showModal();
  const body = sheetEl.querySelector('.sheet-body');
  if (body) body.scrollTop = 0;
}

function closeSheet() {
  if (!sheetEl) return;
  if (sheetEl.open) sheetEl.close();
  else sheetEl.innerHTML = '';
  ui.detailId = null;
  pendingConfirm = null;
}

if (sheetEl) {
  sheetEl.addEventListener('click', (e) => {
    if (e.target === sheetEl) closeSheet();
  });
  sheetEl.addEventListener('close', () => {
    sheetEl.innerHTML = '';
    ui.detailId = null;
    pendingConfirm = null;
  });
}

function confirmAction(title, textHtml, okLabel, danger, onOk) {
  pendingConfirm = onOk;
  openSheet(`
    <div class="sheet">
      <div class="sheet-head"><h2>${esc(title)}</h2></div>
      <div class="sheet-body"><p class="confirm-text">${textHtml}</p></div>
      <div class="sheet-actions">
        <button class="btn ghost" type="button" data-action="close-modal">取消</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" type="button" data-action="confirm-ok">${esc(okLabel)}</button>
      </div>
    </div>
  `);
}

function readNumberInput(sel) {
  const el = $(sel);
  if (!el) return NaN;
  const raw = String(el.value || '').trim();
  if (raw === '') return NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

/* ---------------- 新增/编辑债务 ---------------- */

function openDebtForm(debt = null) {
  const isEdit = !!debt;
  const d = debt || {
    name: '', type: 'consumer_loan', method: 'equal_payment', principal: '',
    annualRate: '', termMonths: '', startDate: E.addMonths(E.todayStr(), 1), note: '',
  };
  const typeOptions = Object.entries(TYPES).map(([k, v]) =>
    `<option value="${k}" ${k === d.type ? 'selected' : ''}>${v.icon} ${v.label}</option>`).join('');
  const methodOptions = Object.entries(METHODS).map(([k, v]) =>
    `<option value="${k}" ${k === d.method ? 'selected' : ''}>${v.label}</option>`).join('');
  openSheet(`
    <form class="sheet" id="debt-form" novalidate>
      <div class="sheet-head">
        <h2>${isEdit ? '编辑债务' : '新增债务'}</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>
      </div>
      <div class="sheet-body">
        <label class="field"><span>名称</span>
          <input id="f-name" maxlength="30" autocomplete="off" placeholder="如：招商信用卡分期" value="${esc(d.name || '')}">
        </label>
        <div class="field-grid">
          <label class="field"><span>类型</span><select id="f-type">${typeOptions}</select></label>
          <label class="field"><span>还款方式</span><select id="f-method">${methodOptions}</select></label>
        </div>
        <div class="field-grid">
          <label class="field"><span>借款本金（元）</span>
            <input id="f-principal" type="number" inputmode="decimal" step="0.01" min="0.01" placeholder="0.00" value="${d.principal === '' ? '' : esc(d.principal)}">
          </label>
          <label class="field"><span>年利率（%）</span>
            <input id="f-rate" type="number" inputmode="decimal" step="0.01" min="0" max="100" placeholder="0" value="${d.annualRate === '' ? '' : esc(d.annualRate)}">
          </label>
        </div>
        <div class="field-grid">
          <label class="field"><span>总期数（月）</span>
            <input id="f-term" type="number" inputmode="numeric" step="1" min="1" max="600" placeholder="12" value="${d.termMonths === '' ? '' : esc(d.termMonths)}">
          </label>
          <label class="field"><span>首期还款日</span>
            <input id="f-start" type="date" value="${esc(d.startDate || '')}">
          </label>
        </div>
        <div class="field-grid ${isEdit ? 'one' : ''}">
          ${isEdit ? '' : `<label class="field"><span>已还期数（可选）</span>
            <input id="f-paid" type="number" inputmode="numeric" step="1" min="0" max="600" placeholder="0" value="0">
          </label>`}
          <label class="field"><span>提前结清手续费（元，可选）</span>
            <input id="f-settle" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0" value="${esc(d.settleFee ?? 0)}">
          </label>
        </div>
        <label class="field"><span>备注（可选）</span>
          <input id="f-note" maxlength="40" placeholder="如：招商银行 · 尾号 1234" value="${esc(d.note || '')}">
        </label>
        <div class="preview-box" id="f-preview"></div>
        <div class="form-error" id="f-error" role="alert"></div>
      </div>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-modal">取消</button>
        <button type="submit" class="btn primary">${isEdit ? '保存修改' : '添加债务'}</button>
      </div>
    </form>
  `);

  const form = $('#debt-form');
  if (!form) return;

  const collect = () => {
    const rateRaw = String($('#f-rate').value || '').trim();
    const paidRaw = $('#f-paid') ? String($('#f-paid').value || '').trim() : '';
    return {
      name: String($('#f-name').value || '').trim(),
      type: $('#f-type').value,
      method: $('#f-method').value,
      principal: readNumberInput('#f-principal'),
      annualRate: rateRaw === '' ? 0 : Number(rateRaw),
      termMonths: readNumberInput('#f-term'),
      startDate: $('#f-start').value,
      note: String($('#f-note').value || '').trim(),
      paid: paidRaw === '' ? 0 : Number(paidRaw),
      settleFee: (() => {
        const raw = String($('#f-settle').value || '').trim();
        return raw === '' ? 0 : Number(raw);
      })(),
    };
  };

  const updatePreview = () => {
    const f = collect();
    const box = $('#f-preview');
    if (!box) return;
    if (!(f.principal > 0) || !(f.termMonths >= 1) || !(f.annualRate >= 0)) {
      box.innerHTML = '填好本金、利率和期数后，这里会显示预计每期还款与总利息。';
      return;
    }
    const preview = {
      id: 'preview', principal: f.principal, annualRate: f.annualRate,
      termMonths: Math.floor(f.termMonths), method: f.method, startDate: f.startDate || E.todayStr(),
      settleFee: E.round2(f.settleFee || 0), payments: [],
    };
    if (f.paid > 0) preview.payments = E.withPaidHistory(preview, Math.floor(f.paid), 'preview');
    const sched = E.buildSchedule(preview);
    const nextUnpaid = sched.periods.find((p) => !p.paid);
    const first = nextUnpaid || sched.periods[0];
    const last = sched.periods[sched.periods.length - 1];
    const payoff = E.payoffDetails(preview, E.todayStr());
    const each = f.method === 'equal_principal' ? '首期约' : '每期约';
    box.innerHTML = `${each} <b>${money(first ? first.payment : 0)}</b>（${METHODS[f.method].label}）<br>
      总利息约 <b>${money(sched.totalInterest)}</b> · 预计 <b>${fmtMonth(last ? last.dueDate : '')}</b> 结清<br>
      此刻一次性结清约 <b>${money(payoff.total)}</b>`;
  };

  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);
  updatePreview();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = collect();
    const errors = [];
    if (!f.name) errors.push('请填写名称');
    if (!(f.principal > 0)) errors.push('借款本金需大于 0');
    if (!(f.annualRate >= 0 && f.annualRate <= 100)) errors.push('年利率应在 0–100 之间');
    if (!(f.termMonths >= 1 && f.termMonths <= 600)) errors.push('总期数应在 1–600 之间');
    if (!(f.settleFee >= 0)) errors.push('提前结清手续费不能为负数');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.startDate)) errors.push('请选择首期还款日');
    if (!isEdit && !(f.paid >= 0 && f.paid <= f.termMonths)) errors.push('已还期数应在 0 到总期数之间');
    if (errors.length) {
      const err = $('#f-error');
      if (err) err.textContent = errors.join('；');
      return;
    }
    if (isEdit) {
      const target = findDebt(debt.id);
      if (!target) { closeSheet(); return; }
      Object.assign(target, {
        name: f.name, type: f.type, method: f.method,
        principal: E.round2(f.principal), annualRate: E.round2(f.annualRate),
        termMonths: Math.floor(f.termMonths), startDate: f.startDate, note: f.note,
        settleFee: E.round2(f.settleFee),
      });
      save();
      toast('已保存修改');
    } else {
      const item = {
        id: uid('debt'), name: f.name, type: f.type, method: f.method,
        principal: E.round2(f.principal), annualRate: E.round2(f.annualRate),
        termMonths: Math.floor(f.termMonths), startDate: f.startDate, note: f.note,
        settleFee: E.round2(f.settleFee),
        payments: [], createdAt: new Date().toISOString(),
      };
      if (f.paid > 0) item.payments = E.withPaidHistory(item, Math.floor(f.paid), uid('hist'));
      state.debts.push(item);
      save();
      toast(`已添加「${f.name}」`);
    }
    render();
    if (ui.detailId && findDebt(ui.detailId)) openDebtDetail(ui.detailId);
    else closeSheet();
  });
}

/* ---------------- 记一笔还款 ---------------- */

function openPaySheet(debtId, periodNo) {
  const debt = findDebt(debtId);
  if (!debt) return;
  const st = E.debtStats(debt, state.settings.thresholds);
  const p = st.schedule.find((x) => x.no === Number(periodNo));
  if (!p) { toast('未找到这一期'); return; }
  if (p.paid) { toast('这一期已经记过还款了'); return; }
  const today = E.todayStr();
  openSheet(`
    <form class="sheet" id="pay-form" novalidate>
      <div class="sheet-head">
        <h2>记一笔还款</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>
      </div>
      <div class="sheet-body">
        <div class="info-line">${typeMeta(debt.type).icon} ${esc(debt.name)} · 第 ${p.no} 期</div>
        <div class="due-summary">
          <span>应还日期 ${esc(p.dueDate)}</span>
          <b>${money(p.payment)}</b>
          <span>计划本金 ${money(p.principal)} · 利息 ${money(p.interest)}</span>
        </div>
        <div class="field-grid">
          <label class="field"><span>实付金额（元）</span>
            <input id="p-amount" type="number" inputmode="decimal" step="0.01" min="0.01" value="${p.payment}">
          </label>
          <label class="field"><span>其中利息（元）</span>
            <input id="p-interest" type="number" inputmode="decimal" step="0.01" min="0" value="${p.interest}">
          </label>
        </div>
        <div class="deduct-line"><span>计入本金</span><b id="p-principal">—</b></div>
        <label class="field"><span>还款日期</span><input id="p-date" type="date" value="${today}"></label>
        <label class="field"><span>备注（可选）</span><input id="p-note" maxlength="40" placeholder="如：手机银行自动扣款"></label>
        <div class="form-error" id="p-error" role="alert"></div>
        <div class="preview-box" id="p-preview"></div>
      </div>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-modal">取消</button>
        <button type="submit" class="btn primary">保存还款</button>
      </div>
    </form>
  `);
  const form = $('#pay-form');
  if (!form) return;

  const updateDeduct = () => {
    const amount = readNumberInput('#p-amount');
    const interest = readNumberInput('#p-interest');
    const line = $('#p-principal');
    const preview = $('#p-preview');
    if (!line) return;
    if (!(amount > 0) || !(interest >= 0)) {
      line.textContent = '—';
      if (preview) preview.textContent = '填写金额后显示扣减的本金';
      return;
    }
    const principal = E.round2(amount - interest);
    line.textContent = principal >= 0 ? money(principal) : '利息不能大于实付金额';
    if (preview) {
      const after = Math.max(0, E.round2(st.remainingPrincipal - Math.max(0, principal)));
      preview.innerHTML = `剩余本金 <b>${money(st.remainingPrincipal)}</b> → <b>${money(after)}</b>`;
    }
  };
  form.addEventListener('input', updateDeduct);
  updateDeduct();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const errEl = $('#p-error');
    const amount = readNumberInput('#p-amount');
    const interest = readNumberInput('#p-interest');
    const date = $('#p-date').value;
    const note = String($('#p-note').value || '').trim();
    const errors = [];
    if (!(amount > 0)) errors.push('实付金额需大于 0');
    if (!(interest >= 0)) errors.push('利息不能为负数');
    if (interest > amount) errors.push('利息不能大于实付金额');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('请选择还款日期');
    const principal = E.round2(Math.max(0, amount - interest));
    if (principal > st.remainingPrincipal + 0.02) errors.push(`本金部分超过剩余本金（${money(st.remainingPrincipal)}），请检查金额`);
    if (errors.length) { if (errEl) errEl.textContent = errors.join('；'); return; }
    const current = findDebt(debtId);
    if (!current) { closeSheet(); return; }
    current.payments.push({
      id: uid('pay'), type: 'installment', period: p.no, date,
      amount: E.round2(amount), principal, interest: E.round2(interest), note,
    });
    save();
    render();
    toast(`已记录 ${esc(debt.name)} 第 ${p.no} 期还款`);
    if (ui.detailId) openDebtDetail(ui.detailId);
    else closeSheet();
  });
}

/* ---------------- 提前还款 ---------------- */

function openPrepaySheet(debtId) {
  const debt = findDebt(debtId);
  if (!debt) return;
  const st = E.debtStats(debt, state.settings.thresholds);
  if (st.remainingPrincipal <= 0.005) { toast('这笔已经还清了'); return; }
  const remaining = st.remainingPrincipal;
  const today = E.todayStr();
  openSheet(`
    <form class="sheet" id="prepay-form" novalidate>
      <div class="sheet-head">
        <h2>提前还款</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>
      </div>
      <div class="sheet-body">
        <div class="info-line">${typeMeta(debt.type).icon} ${esc(debt.name)}</div>
        <div class="due-summary">
          <span>剩余本金</span>
          <b>${money(remaining)}</b>
          <span>剩余 ${st.remainingPeriods} 期 · 剩余利息约 ${money(st.remainingInterest)}</span>
        </div>
        <div class="field-grid">
          <label class="field"><span>提前还款金额（元）</span>
            <input id="pp-amount" type="number" inputmode="decimal" step="0.01" min="0.01" max="${remaining}" placeholder="如 10000">
          </label>
          <label class="field"><span>还款日期</span><input id="pp-date" type="date" value="${today}"></label>
        </div>
        <div class="choice">
          <div class="field"><span>提前还款方式</span></div>
          <div class="choice-row">
            <label><input type="radio" name="pp-mode" value="reduce_term" checked> 缩短期限</label>
            <label><input type="radio" name="pp-mode" value="reduce_payment"> 减少月供</label>
          </div>
        </div>
        <div class="preview-box" id="pp-preview">输入金额后显示预计影响</div>
        <label class="field"><span>备注（可选）</span><input id="pp-note" maxlength="40" placeholder="如：年终奖提前还一部分"></label>
        <div class="form-error" id="pp-error" role="alert"></div>
      </div>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-modal">取消</button>
        <button type="submit" class="btn primary">确认提前还款</button>
      </div>
    </form>
  `);
  const form = $('#prepay-form');
  if (!form) return;
  const currentMode = () => {
    const checked = $$('input[name="pp-mode"]', form).find((r) => r.checked);
    return checked ? checked.value : 'reduce_term';
  };
  const updatePreview = () => {
    const box = $('#pp-preview');
    if (!box) return;
    const amount = readNumberInput('#pp-amount');
    const mode = currentMode();
    const date = $('#pp-date').value || today;
    if (!(amount > 0)) { box.textContent = '输入金额后显示预计影响'; return; }
    const clone = {
      ...debt,
      payments: [...debt.payments, { id: 'preview', type: 'prepay', date, amount, mode }],
    };
    const after = E.debtStats(clone, state.settings.thresholds);
    const saved = Math.max(0, st.remainingInterest - after.remainingInterest);
    if (mode === 'reduce_term') {
      box.innerHTML = `剩余期数 <b>${st.remainingPeriods}</b> → <b>${after.remainingPeriods}</b>，预计少付利息 <b>${money(saved)}</b>`;
    } else {
      const beforePay = st.next ? st.next.payment : 0;
      const afterPay = after.next ? after.next.payment : 0;
      box.innerHTML = `下期应还 <b>${money(beforePay)}</b> → <b>${money(afterPay)}</b>，预计少付利息 <b>${money(saved)}</b>`;
    }
  };
  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);
  updatePreview();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const errEl = $('#pp-error');
    const amount = readNumberInput('#pp-amount');
    const date = $('#pp-date').value;
    const mode = currentMode();
    const note = String($('#pp-note').value || '').trim();
    const errors = [];
    if (!(amount > 0)) errors.push('提前还款金额需大于 0');
    if (amount > remaining + 0.02) errors.push(`提前还款金额不能超过剩余本金（${money(remaining)}）`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('请选择还款日期');
    if (errors.length) { if (errEl) errEl.textContent = errors.join('；'); return; }
    const current = findDebt(debtId);
    if (!current) { closeSheet(); return; }
    current.payments.push({
      id: uid('pp'), type: 'prepay', date, amount: E.round2(amount), mode, note,
    });
    save();
    render();
    toast(`已记录提前还款 ${money(amount)}`);
    if (ui.detailId) openDebtDetail(ui.detailId);
    else closeSheet();
  });
}

/* ---------------- 债务详情 ---------------- */

function schedRowHtml(debt, p, today) {
  const overdue = !p.paid && p.dueDate < today;
  const statusTag = p.paid
    ? '<span class="tag green">已还</span>'
    : (overdue ? '<span class="tag red">逾期</span>' : '');
  const action = p.paid
    ? `<button class="link-btn red" type="button" data-action="unpay" data-id="${esc(debt.id)}" data-record="${esc(p.recordId || '')}">撤销</button>`
    : `<button class="link-btn" type="button" data-action="pay-period" data-id="${esc(debt.id)}" data-no="${p.no}">记已还</button>`;
  return `
    <div class="sched-row ${p.paid ? 'paid' : ''}">
      <div class="sched-main">
        <div class="sched-title">第 ${p.no} 期 ${statusTag}</div>
        <div class="sched-date">${esc(p.dueDate)}${p.paid && p.paidDate && p.paidDate !== p.dueDate ? ` · 实还 ${esc(p.paidDate)}` : ''}</div>
        <div class="sched-breakdown">本金 ${money(p.principal)} · 利息 ${money(p.interest)}</div>
      </div>
      <div class="sched-side">
        <b class="sched-amt">${money(p.payment)}</b>
        ${action}
      </div>
    </div>
  `;
}

function historyRowHtml(debtId, r) {
  const isPrepay = r.type === 'prepay';
  const title = isPrepay
    ? `提前还款 · ${r.mode === 'reduce_payment' ? '减少月供' : '缩短期限'}`
    : `第 ${r.period} 期还款`;
  const detail = isPrepay
    ? (r.note ? esc(r.note) : '')
    : `本金 ${money(r.principal)} · 利息 ${money(r.interest)}${r.note ? ` · ${esc(r.note)}` : ''}`;
  return `
    <div class="hist-row">
      <div class="sched-main">
        <div class="sched-title">${title}</div>
        <div class="sched-date">${esc(r.date)}${detail ? ` · ${detail}` : ''}</div>
      </div>
      <div class="sched-side">
        <b class="sched-amt">${money(r.amount)}</b>
        <button class="link-btn red" type="button" data-action="unpay" data-id="${esc(debtId)}" data-record="${esc(r.id)}">撤销</button>
      </div>
    </div>
  `;
}

function openDebtDetail(debtId) {
  const debt = findDebt(debtId);
  if (!debt) { closeSheet(); return; }
  ui.detailId = debtId;
  const today = E.todayStr();
  const thresholds = state.settings.thresholds;
  const st = E.debtStats(debt, thresholds, today);
  const showAll = ui.showAllPeriods;
  const periods = showAll ? st.schedule : st.schedule.slice(0, 10);
  const history = debt.payments.slice().sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
  const p = progressOf({ debt, stats: st });
  const pct = st.closed ? 100 : Math.min(100, Math.round(p * 100));
  openSheet(`
    <div class="sheet detail-sheet">
      <div class="sheet-head">
        <h2>${typeMeta(debt.type).icon} ${esc(debt.name)}</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>
      </div>
      <div class="sheet-body">
        <div class="advice-hero">
          <div class="kv payoff-kv"><span>💸 此刻结清</span><b class="red">${money(st.payoff.total)}</b></div>
          <div class="kv"><span>剩余本金</span><b class="blue">${money(st.remainingPrincipal)}</b></div>
          <div class="kv"><span>剩余利息</span><b class="amber">${money(st.remainingInterest)}</b></div>
          <div class="kv"><span>剩余期数</span><b>${st.closed ? '已结清' : `${st.remainingPeriods} 期`}</b></div>
          <div class="kv"><span>年化利率</span><b class="${st.level === 'high' ? 'red' : ''}">${(Number(debt.annualRate) || 0).toFixed(2)}%</b></div>
          <div class="kv"><span>已还本金</span><b>${money(st.paidPrincipal)}</b></div>
        </div>
        <div class="hint" style="margin:8px 2px 0">💸 此刻结清 = 剩余本金 ＋ 已产生利息 ${money(st.payoff.accruedInterest)} ＋ 结清手续费 ${money(st.payoff.fee)}（估算，实际以借款机构为准）</div>
        <div class="progress-line" style="margin:12px 2px 2px">
          <span class="pct">${pct}%</span>
          <span class="progress"><i style="width:${Math.max(2, pct)}%;background:${LEVELS[st.level].color}"></i></span>
        </div>
        <div class="hint" style="margin:8px 2px 0">
          ${typeMeta(debt.type).label} · ${METHODS[debt.method].label} · 首期 ${esc(debt.startDate)}<br>
          本金 ${money(debt.principal)} · 已还本金 ${money(st.paidPrincipal)} · 已还利息 ${money(st.paidInterest)}
          ${debt.note ? `<br>备注：${esc(debt.note)}` : ''}
        </div>
        <div class="detail-actions">
          <button class="btn primary" type="button" data-action="pay-next" data-id="${esc(debt.id)}">记本期</button>
          <button class="btn soft" type="button" data-action="prepay" data-id="${esc(debt.id)}">提前还</button>
          <button class="btn ghost" type="button" data-action="edit-debt" data-id="${esc(debt.id)}">编辑</button>
          <button class="btn danger" type="button" data-action="delete-debt" data-id="${esc(debt.id)}">删除</button>
        </div>
        <div class="section-label"><span>还款计划（共 ${st.schedule.length} 期）</span></div>
        <div>${periods.map((x) => schedRowHtml(debt, x, today)).join('') || '<div class="empty">暂无还款计划</div>'}</div>
        ${st.schedule.length > 10 ? `<button class="load-more" type="button" data-action="toggle-periods" data-id="${esc(debt.id)}">${showAll ? '收起' : `展开全部 ${st.schedule.length} 期`}</button>` : ''}
        ${history.length ? `
          <div class="section-label"><span>还款记录（${history.length} 条）</span></div>
          <div>${history.map((r) => historyRowHtml(debt.id, r)).join('')}</div>` : ''}
      </div>
    </div>
  `);
}

/* ---------------- 导出 / 导入 / 清空 ---------------- */

function downloadFile(filename, content, mime = 'application/json') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1200);
}

function exportBackup() {
  const payload = {
    app: 'qingsong-debt',
    version: 2,
    exportedAt: new Date().toISOString(),
    debts: state.debts,
    cash: state.cash,
    settings: state.settings,
  };
  const now = new Date();
  const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`;
  downloadFile(`轻松债务-备份-${stamp}.json`, JSON.stringify(payload, null, 2), 'application/json');
  state.meta.backupAt = new Date().toISOString();
  save();
  render();
  toast('备份已导出');
}

async function importBackupFile(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.debts)) throw new Error('bad-backup');
    const incoming = normalizeState({ debts: data.debts, cash: data.cash || [], settings: data.settings || state.settings });
    confirmAction(
      '导入备份',
      `将用备份中的 <b>${incoming.debts.length}</b> 笔债务、<b>${incoming.cash.length}</b> 笔收支替换当前 <b>${state.debts.length}</b> 笔债务、<b>${state.cash.length}</b> 笔收支。<br>导入前建议先导出当前数据。`,
      '替换并导入',
      false,
      () => {
        state.debts = incoming.debts;
        state.cash = incoming.cash;
        state.settings = incoming.settings;
        save();
        render();
        toast(`已恢复 ${incoming.debts.length} 笔债务、${incoming.cash.length} 笔收支`);
      }
    );
  } catch (err) {
    confirmAction('导入失败', '这个文件不是有效的债务备份（需要由本应用「导出」生成）。', '知道了', false, null);
  }
}

function clearAllData() {
  confirmAction(
    '清空所有数据',
    '将删除全部债务、还款记录、收支记录和期初余额，且无法恢复。建议先导出备份。',
    '确认清空',
    true,
    () => {
      state.debts = [];
      state.cash = [];
      state.settings.initialCash = 0;
      save();
      render();
      toast('已清空全部数据');
    }
  );
}

function loadDemo() {
  const run = () => {
    state.debts = demoDebts(new Date());
    state.cash = demoCash(new Date());
    state.settings.initialCash = 3000;
    save();
    render();
    toast('已载入示例债务与收支');
  };
  if (state.debts.length) {
    confirmAction(
      '载入示例数据',
      `会替换当前 <b>${state.debts.length}</b> 笔债务和 <b>${state.cash.length}</b> 笔收支、并把期初余额设为 3,000 元。需要保留的话请先导出备份。`,
      '替换为示例',
      false,
      run
    );
  } else {
    run();
  }
}

function icsEscape(text) {
  return String(text || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function exportIcs() {
  const today = E.todayStr();
  const items = collectUnpaid(today).filter((x) => x.p.dueDate >= today).slice(0, 500);
  if (!items.length) { toast('没有即将到期的还款'); return; }
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${p2(now.getUTCMonth() + 1)}${p2(now.getUTCDate())}T${p2(now.getUTCHours())}${p2(now.getUTCMinutes())}${p2(now.getUTCSeconds())}Z`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Qingsong Debt//CN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
  ];
  for (const { debt, p } of items) {
    const ymd = p.dueDate.replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${esc(debt.id)}-${p.no}-${ymd}@qingsong-debt`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd}`,
      `SUMMARY:${icsEscape(`还款·${debt.name} 第${p.no}期 ¥${fmt2(p.payment)}`)}`,
      `DESCRIPTION:${icsEscape(`应还 ¥${fmt2(p.payment)}（本金 ¥${fmt2(p.principal)}，利息 ¥${fmt2(p.interest)}）`)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape(`今天要还：${debt.name} 第${p.no}期`)}`,
      'TRIGGER:-P1D',
      'END:VALARM',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  downloadFile('轻松债务-到期提醒.ics', lines.join('\r\n'), 'text/calendar');
  toast(`已导出 ${items.length} 笔到期提醒`);
}

/* ---------------- 提示 ---------------- */

let toastTimer = null;
function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

/* ---------------- 事件 ---------------- */

const importInput = document.getElementById('import-file');
if (importInput) {
  importInput.addEventListener('change', async () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = '';
    if (file) await importBackupFile(file);
  });
}

document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('.tab');
  if (tabBtn) {
    switchTab(tabBtn.dataset.tab);
    return;
  }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id;
  switch (action) {
    case 'add-debt':
      ui.detailId = null;
      openDebtForm();
      break;
    case 'open-debt':
      ui.showAllPeriods = false;
      openDebtDetail(id);
      break;
    case 'close-modal':
      closeSheet();
      break;
    case 'pay-period':
      openPaySheet(id, Number(el.dataset.no));
      break;
    case 'pay-next': {
      const debt = findDebt(id);
      if (!debt) break;
      const st = E.debtStats(debt, state.settings.thresholds);
      if (!st.next) { toast('没有待还的期数了'); break; }
      openPaySheet(debt.id, st.next.no);
      break;
    }
    case 'prepay':
      openPrepaySheet(id);
      break;
    case 'edit-debt': {
      const debt = findDebt(id);
      if (debt) openDebtForm(debt);
      break;
    }
    case 'delete-debt': {
      const debt = findDebt(id);
      if (!debt) break;
      confirmAction(
        '删除债务',
        `确定删除「<b>${esc(debt.name)}</b>」及其全部还款记录？此操作无法撤销。`,
        '删除',
        true,
        () => {
          state.debts = state.debts.filter((d) => d.id !== id);
          save();
          render();
          toast('已删除');
        }
      );
      break;
    }
    case 'unpay': {
      const debt = findDebt(id);
      const recordId = el.dataset.record;
      if (!debt || !recordId) break;
      const record = debt.payments.find((r) => r.id === recordId);
      if (!record) break;
      confirmAction(
        '撤销还款记录',
        `确定撤销「<b>${esc(debt.name)}</b>」这条 ${esc(record.date)} 的${record.type === 'prepay' ? '提前还款' : '还款'}记录（${money(record.amount)}）？`,
        '撤销',
        true,
        () => {
          debt.payments = debt.payments.filter((r) => r.id !== recordId);
          save();
          render();
          toast('已撤销');
          if (ui.detailId && findDebt(ui.detailId)) openDebtDetail(ui.detailId);
        }
      );
      break;
    }
    case 'toggle-periods':
      ui.showAllPeriods = !ui.showAllPeriods;
      openDebtDetail(id);
      break;
    case 'add-cash':
      openCashForm();
      break;
    case 'edit-cash': {
      const entry = state.cash.find((x) => x.id === id);
      if (entry) openCashForm(entry);
      break;
    }
    case 'delete-cash': {
      const entry = state.cash.find((x) => x.id === id);
      if (!entry) break;
      const cat = cashCat(entry.type, entry.category);
      confirmAction(
        '删除收支记录',
        `确定删除 ${esc(entry.date)} 的${entry.type === 'income' ? '收入' : '支出'}「<b>${esc(cat.label)}${entry.note ? ` · ${esc(entry.note)}` : ''}</b>」${money(entry.amount)}？`,
        '删除',
        true,
        () => {
          state.cash = state.cash.filter((x) => x.id !== id);
          save();
          render();
          closeSheet();
          toast('已删除');
        }
      );
      break;
    }
    case 'edit-initial-cash':
      openInitialCashForm();
      break;
    case 'export':
      exportBackup();
      break;
    case 'import':
      if (importInput) importInput.click();
      break;
    case 'load-demo':
      loadDemo();
      break;
    case 'clear-data':
      clearAllData();
      break;
    case 'export-ics':
      exportIcs();
      break;
    case 'go-tab':
      closeSheet();
      switchTab(el.dataset.tab);
      break;
    case 'confirm-ok': {
      const fn = pendingConfirm;
      pendingConfirm = null;
      closeSheet();
      if (typeof fn === 'function') fn();
      break;
    }
    default:
      break;
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (!t || !t.id) return;
  if (t.id === 'sort-select') {
    state.settings.sort = SORTS[t.value] ? t.value : 'input';
    save();
    render();
  } else if (t.id === 'remind-days') {
    state.settings.remindDays = Number(t.value) || 7;
    save();
    render();
    toast(`已设置提前 ${state.settings.remindDays} 天提醒`);
  } else if (t.name === 'strategy') {
    state.settings.strategy = t.value === 'snowball' ? 'snowball' : 'avalanche';
    save();
    render();
  }
});

document.addEventListener('submit', (e) => {
  if (e.target && e.target.id === 'extra-form') {
    e.preventDefault();
    const raw = String($('#extra-input').value || '').trim();
    const value = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(value) || value < 0) { toast('请输入大于等于 0 的金额'); return; }
    state.settings.extraMonthly = E.round2(Math.min(1e9, value));
    save();
    render();
    toast('已重新计算');
  }
});

function switchTab(tab) {
  if (!TABS.includes(tab)) return;
  if (ui.tab === tab) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  location.hash = tab;
}

window.addEventListener('hashchange', () => {
  const tab = tabFromHash();
  if (tab !== ui.tab) {
    ui.tab = tab;
    ui.showAllPeriods = false;
    render();
    window.scrollTo(0, 0);
  }
});

/* ---------------- 启动 ---------------- */

function init() {
  ui.tab = tabFromHash();
  if (!location.hash || !TABS.includes(location.hash.replace(/^#\/?/, ''))) {
    try {
      history.replaceState(null, '', `#${ui.tab}`);
    } catch (err) { /* ignore */ }
  }
  render();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

init();
