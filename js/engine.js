// 轻松债务 · 计算引擎（纯函数，浏览器与 Node 均可运行）

export function round2(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function monthKey(dateStr) {
  return String(dateStr || '').slice(0, 7);
}

export function addMonths(dateStr, months) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr));
  if (!m) return todayStr();
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(y, mo - 1 + months, 1));
  const y2 = d.getUTCFullYear();
  const m2 = d.getUTCMonth();
  const last = new Date(Date.UTC(y2, m2 + 1, 0)).getUTCDate();
  return `${y2}-${pad2(m2 + 1)}-${pad2(Math.min(day, last))}`;
}

export function daysBetween(from, to) {
  const a = Date.parse(`${String(from).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(to).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

export function classifyRate(rate, thresholds = {}) {
  const low = Number.isFinite(Number(thresholds.low)) && thresholds.low !== '' ? Number(thresholds.low) : 8;
  const high = Number.isFinite(Number(thresholds.high)) && thresholds.high !== '' ? Number(thresholds.high) : 15;
  const r = Number(rate) || 0;
  if (r >= high) return 'high';
  if (r >= low) return 'mid';
  return 'low';
}

/** 每期还款额（年金公式）。供预览与模拟使用。 */
export function installmentAmount(method, balance, monthlyRate, periods) {
  const n = Math.max(1, Number(periods) || 1);
  const b = Math.max(0, Number(balance) || 0);
  const r = Math.max(0, Number(monthlyRate) || 0);
  if (method === 'equal_principal') return b / n + b * r;
  if (method === 'interest_first') return b * r;
  if (r === 0) return b / n;
  const f = Math.pow(1 + r, n);
  return (b * r * f) / (f - 1);
}

function computeInstallment(method, balance, rate, periodsLeft) {
  const n = Math.max(1, periodsLeft);
  const interest = round2(balance * rate);
  if (method === 'equal_principal') {
    const principal = n === 1 ? balance : round2(balance / n);
    return { payment: round2(principal + interest), principal, interest };
  }
  if (method === 'interest_first') {
    if (n === 1) return { payment: round2(balance + interest), principal: balance, interest };
    return { payment: interest, principal: 0, interest };
  }
  // 等额本息（默认）
  if (n === 1) return { payment: round2(balance + interest), principal: balance, interest };
  if (rate === 0) {
    const principal = round2(balance / n);
    return { payment: principal, principal, interest: 0 };
  }
  const pay = installmentAmount('equal_payment', balance, rate, n);
  let principal = round2(pay - interest);
  if (principal <= 0) principal = round2(balance / n);
  if (principal > balance) principal = balance;
  return { payment: round2(principal + interest), principal, interest };
}

/**
 * 生成还款计划。
 * debt.payments 支持：
 *   { type: 'installment', period, date, amount, principal, interest, note }
 *   { type: 'prepay', date, amount, mode: 'reduce_term' | 'reduce_payment', note }
 */
export function buildSchedule(debt) {
  const principal0 = round2(Math.max(0, Number(debt && debt.principal) || 0));
  const rate = Math.max(0, Number(debt && debt.annualRate) || 0) / 100 / 12;
  const method = debt && debt.method ? debt.method : 'equal_payment';
  const totalTerm = Math.max(1, Math.floor(Number(debt && debt.termMonths) || 0));
  const startDate = debt && debt.startDate ? String(debt.startDate).slice(0, 10) : todayStr();

  const payments = Array.isArray(debt && debt.payments) ? debt.payments : [];
  const paidByPeriod = new Map();
  for (const p of payments) {
    if (p && p.type === 'installment' && p.period) {
      paidByPeriod.set(Number(p.period), p);
    }
  }
  const prepays = payments
    .filter((p) => p && p.type === 'prepay' && Number(p.amount) > 0)
    .slice()
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  let balance = principal0;
  let periodsLeft = totalTerm;
  let periodNo = 0;
  let paidPrincipal = 0;
  let paidInterest = 0;
  const periods = [];
  const prepayLog = [];
  let prepayIdx = 0;
  const MAX_PERIODS = totalTerm + 24;

  while (balance > 0.005 && periodNo < MAX_PERIODS) {
    periodNo += 1;
    const dueDate = addMonths(startDate, periodNo - 1);

    // 先应用在本期到期日前发生的提前还款
    while (prepayIdx < prepays.length && String(prepays[prepayIdx].date || '') <= dueDate) {
      const pp = prepays[prepayIdx++];
      const amount = round2(Math.min(balance, Math.max(0, Number(pp.amount) || 0)));
      if (amount <= 0.005) continue;
      const beforeBalance = balance;
      const beforePeriods = Math.max(1, periodsLeft);
      balance = round2(balance - amount);
      paidPrincipal = round2(paidPrincipal + amount);
      if (pp.mode === 'reduce_term' && balance > 0.005 && method !== 'interest_first') {
        let newPeriods = periodsLeft;
        if (method === 'equal_payment') {
          const pay = installmentAmount('equal_payment', beforeBalance, rate, beforePeriods);
          if (pay > 0.005) {
            if (rate === 0) {
              newPeriods = Math.ceil(balance / pay);
            } else {
              const x = 1 - (balance * rate) / pay;
              newPeriods = x <= 0 ? 1 : Math.ceil(-Math.log(x) / Math.log(1 + rate));
            }
          }
        } else if (method === 'equal_principal') {
          const perPeriod = beforeBalance / beforePeriods;
          if (perPeriod > 0.005) newPeriods = Math.ceil(balance / perPeriod);
        }
        periodsLeft = Math.max(1, Math.min(periodsLeft, Math.max(1, newPeriods)));
      }
      prepayLog.push({ date: String(pp.date || ''), amount, mode: pp.mode || 'reduce_term' });
    }
    if (balance <= 0.005) break;

    const paid = paidByPeriod.get(periodNo);
    let entry;
    if (paid) {
      const interest = round2(Math.max(0, Number(paid.interest) || 0));
      const principalPart = round2(Math.max(0, Number(paid.principal) || 0));
      const payment = round2(Number(paid.amount) || principalPart + interest);
      const after = round2(Math.max(0, balance - principalPart));
      entry = {
        no: periodNo,
        dueDate,
        payment,
        principal: principalPart,
        interest,
        paid: true,
        paidDate: String(paid.date || dueDate),
        recordId: paid.id || null,
        balanceAfter: after,
      };
      balance = after;
      paidPrincipal = round2(paidPrincipal + principalPart);
      paidInterest = round2(paidInterest + interest);
    } else {
      const calc = computeInstallment(method, balance, rate, Math.max(1, periodsLeft));
      const after = round2(Math.max(0, balance - calc.principal));
      entry = {
        no: periodNo,
        dueDate,
        payment: calc.payment,
        principal: calc.principal,
        interest: calc.interest,
        paid: false,
        paidDate: null,
        recordId: null,
        balanceAfter: after,
      };
      balance = after;
    }
    periods.push(entry);
    if (periodsLeft > 0) periodsLeft -= 1;
  }

  // 日期晚于最后一期的提前还款（计划没来得及消耗）也要冲减剩余本金
  while (prepayIdx < prepays.length) {
    const pp = prepays[prepayIdx++];
    const outstanding = round2(Math.max(0, principal0 - paidPrincipal));
    const amount = round2(Math.min(outstanding, Math.max(0, Number(pp.amount) || 0)));
    if (amount <= 0.005) continue;
    paidPrincipal = round2(paidPrincipal + amount);
    prepayLog.push({ date: String(pp.date || ''), amount, mode: pp.mode || 'reduce_term' });
  }

  const remainingPeriods = periods.filter((p) => !p.paid).length;
  const remainingInterest = round2(periods.filter((p) => !p.paid).reduce((a, p) => a + p.interest, 0));
  const remainingPrincipal = round2(Math.max(0, principal0 - paidPrincipal));

  return {
    periods,
    prepayLog,
    remainingPrincipal,
    paidPrincipal: round2(paidPrincipal),
    paidInterest: round2(paidInterest),
    remainingInterest,
    remainingPeriods,
    totalInterest: round2(periods.reduce((a, p) => a + p.interest, 0)),
  };
}

/**
 * 此刻一次性结清需要多少：
 * 剩余本金 + 已产生利息（已到期未付的各期利息 + 下一期按已过天数折算）
 * + 提前结清手续费（debt.settleFee，可选）。
 * 按日计息口径：年利率 ÷ 365 × 剩余本金 × 天数，折算部分不超过下一期利息。
 */
function computePayoff(debt, schedule, today) {
  const remaining = round2(schedule.remainingPrincipal);
  const fee = round2(Math.max(0, Number(debt && debt.settleFee) || 0));
  if (remaining <= 0.005) {
    return { principal: 0, accruedInterest: 0, fee: 0, total: 0 };
  }
  const annualRate = Math.max(0, Number(debt && debt.annualRate) || 0);
  const dailyRate = annualRate / 100 / 365;
  let accrued = 0;
  let next = null;
  for (const p of schedule.periods) {
    if (p.paid) continue;
    if (p.dueDate < today) accrued += p.interest;
    else if (!next) next = p;
  }
  if (next && dailyRate > 0) {
    const prev = schedule.periods.find((p) => p.no === next.no - 1);
    const refDate = prev ? prev.dueDate : addMonths(next.dueDate, -1);
    const days = Math.max(0, Math.min(45, daysBetween(refDate, today)));
    if (days > 0) accrued += Math.min(next.interest, remaining * dailyRate * days);
  }
  accrued = round2(accrued);
  return {
    principal: remaining,
    accruedInterest: accrued,
    fee,
    total: round2(remaining + accrued + fee),
  };
}

export function payoffDetails(debt, today = todayStr()) {
  return computePayoff(debt, buildSchedule(debt), today);
}

export function debtStats(debt, thresholds = {}, today = todayStr()) {
  const s = buildSchedule(debt);
  const paidPeriods = s.periods.filter((p) => p.paid);
  const unpaidPeriods = s.periods.filter((p) => !p.paid);
  return {
    schedule: s.periods,
    paidPeriods,
    unpaidPeriods,
    paidCount: paidPeriods.length,
    remainingPeriods: unpaidPeriods.length,
    planPeriods: s.periods.length,
    remainingPrincipal: s.remainingPrincipal,
    paidPrincipal: s.paidPrincipal,
    paidInterest: s.paidInterest,
    remainingInterest: s.remainingInterest,
    totalInterest: s.totalInterest,
    level: classifyRate(debt.annualRate, thresholds),
    closed: s.remainingPrincipal <= 0.005 && unpaidPeriods.length === 0,
    next: unpaidPeriods[0] || null,
    last: s.periods[s.periods.length - 1] || null,
    payoff: computePayoff(debt, s, today),
  };
}

function summarizeDue(list) {
  return {
    count: list.length,
    total: round2(list.reduce((a, x) => a + x.payment, 0)),
    principal: round2(list.reduce((a, x) => a + x.principal, 0)),
    interest: round2(list.reduce((a, x) => a + x.interest, 0)),
  };
}

export function portfolio(debts, { today = todayStr(), thresholds = {} } = {}) {
  const thisMonth = monthKey(today);
  const nextMonth = monthKey(addMonths(today, 1));
  const list = Array.isArray(debts) ? debts : [];

  let totalDebt = 0;
  let paidPrincipal = 0;
  let remainingPrincipal = 0;
  let paidInterest = 0;
  let remainingInterest = 0;
  let payoffNow = 0;
  let payoffAccrued = 0;
  let payoffFee = 0;
  let maxRemainingPeriods = 0;
  const byLevel = { low: 0, mid: 0, high: 0 };
  const overdue = [];
  const thisMonthDue = [];
  const nextMonthDue = [];
  const stats = [];

  for (const debt of list) {
    const st = debtStats(debt, thresholds, today);
    stats.push({ debt, stats: st });
    totalDebt = round2(totalDebt + (Number(debt.principal) || 0));
    paidPrincipal = round2(paidPrincipal + st.paidPrincipal);
    remainingPrincipal = round2(remainingPrincipal + st.remainingPrincipal);
    paidInterest = round2(paidInterest + st.paidInterest);
    remainingInterest = round2(remainingInterest + st.remainingInterest);
    payoffNow = round2(payoffNow + st.payoff.total);
    payoffAccrued = round2(payoffAccrued + st.payoff.accruedInterest);
    payoffFee = round2(payoffFee + st.payoff.fee);
    maxRemainingPeriods = Math.max(maxRemainingPeriods, st.remainingPeriods);
    if (!st.closed) byLevel[st.level] += 1;
    for (const p of st.unpaidPeriods) {
      if (p.dueDate < today) overdue.push(p);
      if (monthKey(p.dueDate) === thisMonth) thisMonthDue.push(p);
      else if (monthKey(p.dueDate) === nextMonth) nextMonthDue.push(p);
    }
  }

  return {
    totalDebt,
    paidPrincipal,
    remainingPrincipal,
    paidInterest,
    remainingInterest,
    payoffNow,
    payoffAccrued,
    payoffFee,
    maxRemainingPeriods,
    debtCount: list.length,
    openCount: stats.filter((x) => !x.stats.closed).length,
    closedCount: stats.filter((x) => x.stats.closed).length,
    byLevel,
    thisMonth: summarizeDue(thisMonthDue),
    nextMonth: summarizeDue(nextMonthDue),
    overdue: summarizeDue(overdue),
    stats,
  };
}

/** 现金收支汇总：余额 = 期初余额 + 总收入 - 总支出。 */
export function cashSummary(transactions, { today = todayStr(), initialCash = 0 } = {}) {
  const list = Array.isArray(transactions) ? transactions : [];
  const currentMonth = monthKey(today);
  const start = round2(Number(initialCash) || 0);
  let totalIncome = 0;
  let totalExpense = 0;
  let monthIncome = 0;
  let monthExpense = 0;
  const monthly = new Map();

  for (const t of list) {
    const amount = round2(Math.max(0, Number(t && t.amount) || 0));
    if (amount <= 0) continue;
    const isIncome = t.type === 'income';
    if (isIncome) totalIncome += amount;
    else totalExpense += amount;
    const mk = monthKey(t.date);
    if (!monthly.has(mk)) monthly.set(mk, { month: mk, income: 0, expense: 0 });
    const bucket = monthly.get(mk);
    if (isIncome) bucket.income = round2(bucket.income + amount);
    else bucket.expense = round2(bucket.expense + amount);
    if (mk === currentMonth) {
      if (isIncome) monthIncome += amount;
      else monthExpense += amount;
    }
  }

  return {
    initialCash: start,
    balance: round2(start + totalIncome - totalExpense),
    totalIncome: round2(totalIncome),
    totalExpense: round2(totalExpense),
    monthIncome: round2(monthIncome),
    monthExpense: round2(monthExpense),
    monthNet: round2(monthIncome - monthExpense),
    months: Array.from(monthly.values()).sort((a, b) => a.month.localeCompare(b.month)),
  };
}

/** 优先还款顺序：雪崩法按利率高→低，雪球法按剩余本金少→多。 */
export function priorityList(debts, strategy = 'avalanche', thresholds = {}) {
  const stats = (Array.isArray(debts) ? debts : []).map((debt) => ({
    debt,
    stats: debtStats(debt, thresholds),
  }));
  const open = stats.filter((x) => !x.stats.closed);
  open.sort((a, b) => {
    if (strategy === 'snowball') {
      return a.stats.remainingPrincipal - b.stats.remainingPrincipal || b.debt.annualRate - a.debt.annualRate;
    }
    return b.debt.annualRate - a.debt.annualRate || a.stats.remainingPrincipal - b.stats.remainingPrincipal;
  });
  return open;
}

/**
 * 按「最低还款 + 每月额外还款」模拟结清过程。
 * 额外还款按策略顺序依次投入，直到用尽。
 */
export function simulateExtra(debts, extraMonthly, strategy = 'avalanche', today = todayStr()) {
  const extra = Math.max(0, Number(extraMonthly) || 0);
  const states = [];
  for (const debt of Array.isArray(debts) ? debts : []) {
    const st = debtStats(debt);
    if (st.remainingPrincipal <= 0.005) continue;
    states.push({
      id: debt.id,
      name: debt.name,
      balance: st.remainingPrincipal,
      rate: Math.max(0, Number(debt.annualRate) || 0) / 100 / 12,
      method: debt.method || 'equal_payment',
      periodsLeft: Math.max(1, st.remainingPeriods || 1),
      interest: 0,
      minPrincipal: 0,
      extraPay: 0,
    });
  }
  const order = states
    .slice()
    .sort((a, b) =>
      strategy === 'snowball'
        ? a.balance - b.balance || b.rate - a.rate
        : b.rate - a.rate || a.balance - b.balance
    )
    .map((s) => s.id);

  let months = 0;
  let totalInterest = 0;
  let totalPaid = 0;
  const MAX_MONTHS = 1200;

  while (states.some((s) => s.balance > 0.005) && months < MAX_MONTHS) {
    months += 1;

    for (const s of states) {
      if (s.balance <= 0.005) {
        s.interest = 0;
        s.minPrincipal = 0;
        continue;
      }
      s.interest = round2(s.balance * s.rate);
      let minPrincipal;
      if (s.periodsLeft <= 1) {
        minPrincipal = s.balance;
      } else if (s.method === 'equal_principal') {
        minPrincipal = round2(s.balance / s.periodsLeft);
      } else if (s.method === 'interest_first') {
        minPrincipal = 0;
      } else {
        const pay = installmentAmount('equal_payment', s.balance, s.rate, s.periodsLeft);
        minPrincipal = round2(Math.max(0, pay - s.interest));
      }
      s.minPrincipal = round2(Math.min(s.balance, Math.max(0, minPrincipal)));
    }

    let left = extra;
    for (const id of order) {
      if (left <= 0.005) break;
      const s = states.find((x) => x.id === id);
      if (!s || s.balance <= 0.005) continue;
      const afterMin = round2(Math.max(0, s.balance - s.minPrincipal));
      const pay = Math.min(afterMin, left);
      if (pay > 0.005) {
        s.extraPay = round2(pay);
        left = round2(left - pay);
      }
    }

    for (const s of states) {
      if (s.balance <= 0.005) continue;
      const principalPaid = round2(Math.min(s.balance, s.minPrincipal + s.extraPay));
      s.balance = round2(Math.max(0, s.balance - principalPaid));
      if (s.balance < 0.005) s.balance = 0;
      s.periodsLeft = Math.max(0, s.periodsLeft - 1);
      if (s.balance > 0.005 && s.periodsLeft <= 0) s.periodsLeft = 1;
      totalInterest = round2(totalInterest + s.interest);
      totalPaid = round2(totalPaid + s.interest + principalPaid);
      s.extraPay = 0;
    }
  }

  const payoffDate = months > 0 ? addMonths(today, months) : today;
  return {
    months,
    totalInterest,
    totalPaid,
    payoffDate,
    finished: states.every((s) => s.balance <= 0.005),
    order: priorityList(debts, strategy),
  };
}

/** 为前 paidCount 期生成「已还」记录（按计划金额补录）。 */
export function withPaidHistory(debt, paidCount, idPrefix = 'hist') {
  const n = Math.max(0, Math.floor(Number(paidCount) || 0));
  if (n <= 0) return [];
  const base = { ...debt, payments: [] };
  const sched = buildSchedule(base).periods.slice(0, n);
  return sched.map((p) => ({
    id: `${idPrefix}-${debt.id || 'debt'}-${p.no}`,
    type: 'installment',
    period: p.no,
    date: p.dueDate,
    amount: p.payment,
    principal: p.principal,
    interest: p.interest,
    note: '补录历史还款',
  }));
}
