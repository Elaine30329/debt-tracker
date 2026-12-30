import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  buildSchedule,
  classifyRate,
  debtStats,
  payoffDetails,
  portfolio,
  cashSummary,
  priorityList,
  simulateExtra,
  withPaidHistory,
  daysBetween,
} from '../js/engine.js';

const debt = (over = {}) => ({
  id: 'd1',
  name: '测试贷款',
  type: 'consumer_loan',
  principal: 12000,
  annualRate: 12,
  termMonths: 12,
  method: 'equal_payment',
  startDate: '2026-01-15',
  payments: [],
  ...over,
});

test('月份加减会处理月底与跨年', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(addMonths('2024-02-29', 12), '2025-02-28');
});

test('等额本息：月供恒定，12 期后结清', () => {
  const s = buildSchedule(debt());
  assert.equal(s.periods.length, 12);
  assert.ok(Math.abs(s.periods[0].payment - 1066.19) < 0.02);
  assert.ok(s.periods.every((p) => Math.abs(p.payment - s.periods[0].payment) < 0.05));
  assert.equal(s.remainingPrincipal, 12000);
  assert.equal(s.remainingPeriods, 12);
  assert.ok(Math.abs(s.totalInterest - 794.3) < 1);
  assert.equal(s.periods[11].dueDate, '2026-12-15');
});

test('等额本金：首期本金 = 本金/期数，利息逐期递减', () => {
  const s = buildSchedule(debt({ method: 'equal_principal' }));
  assert.equal(s.periods[0].principal, 1000);
  assert.equal(s.periods[0].interest, 120);
  assert.equal(s.periods[0].payment, 1120);
  assert.ok(Math.abs(s.totalInterest - 780) < 0.5);
  assert.equal(s.remainingPrincipal, 12000);
});

test('先息后本：前期只还利息，末期还本付息', () => {
  const s = buildSchedule(debt({ method: 'interest_first' }));
  assert.equal(s.periods[0].payment, 120);
  assert.equal(s.periods[0].principal, 0);
  assert.equal(s.periods[11].principal, 12000);
  assert.equal(s.periods[11].payment, 12120);
  assert.ok(Math.abs(s.totalInterest - 1440) < 0.5);
});

test('提前还款·缩短期限', () => {
  const d = debt();
  d.payments = [{ id: 'p1', type: 'prepay', date: '2026-01-15', amount: 6000, mode: 'reduce_term' }];
  const s = buildSchedule(d);
  assert.equal(s.remainingPrincipal, 6000);
  assert.equal(s.periods.length, 6);
  assert.equal(s.remainingPeriods, 6);
  assert.ok(s.remainingInterest < 400);
});

test('提前还款·减少月供', () => {
  const d = debt();
  d.payments = [{ id: 'p1', type: 'prepay', date: '2026-01-15', amount: 6000, mode: 'reduce_payment' }];
  const s = buildSchedule(d);
  assert.equal(s.periods.length, 12);
  assert.ok(s.periods[0].payment < 600);
  assert.equal(s.remainingPrincipal, 6000);
  assert.equal(s.remainingPeriods, 12);
});

test('已还期数补录与统计', () => {
  const d = debt();
  d.payments = withPaidHistory(d, 3, 'test');
  const st = debtStats(d);
  assert.equal(st.paidCount, 3);
  assert.equal(st.remainingPeriods, 9);
  assert.ok(st.remainingPrincipal < 12000);
  assert.ok(st.remainingPrincipal > 8500);
  assert.equal(st.closed, false);
  assert.equal(st.next.no, 4);
});

test('全部期数已还后视作结清', () => {
  const d = debt();
  d.payments = withPaidHistory(d, 12, 'test');
  const st = debtStats(d);
  assert.equal(st.closed, true);
  assert.equal(st.remainingPrincipal, 0);
  assert.equal(st.remainingPeriods, 0);
  assert.ok(Math.abs(st.paidPrincipal - 12000) < 0.01);
});

test('利率分类', () => {
  assert.equal(classifyRate(0), 'low');
  assert.equal(classifyRate(7.99), 'low');
  assert.equal(classifyRate(8), 'mid');
  assert.equal(classifyRate(14.99), 'mid');
  assert.equal(classifyRate(15), 'high');
});

test('汇总：本月/下月应还、逾期与分类计数', () => {
  const a = debt({ id: 'a', name: 'A', principal: 12000, annualRate: 18, termMonths: 12, startDate: '2026-01-15' });
  const b = debt({ id: 'b', name: 'B', principal: 5000, annualRate: 4, termMonths: 5, startDate: '2026-02-15' });
  const ps = portfolio([a, b], { today: '2026-03-20' });
  assert.equal(ps.debtCount, 2);
  assert.equal(ps.totalDebt, 17000);
  assert.equal(ps.byLevel.high, 1);
  assert.equal(ps.byLevel.low, 1);
  // 3 月：A 第 3 期 + B 第 2 期
  assert.equal(ps.thisMonth.count, 2);
  // 1、2、3 月里已过到期日的都算逾期：A 1-3 期 + B 1-2 期
  assert.equal(ps.overdue.count, 5);
  assert.equal(ps.nextMonth.count, 2);
  // 未还期数包含逾期的 3 期（A）+ 2 期（B），最长 12 期
  assert.equal(ps.maxRemainingPeriods, 12);
});

test('优先顺序：雪崩按利率，雪球按余额', () => {
  const a = debt({ id: 'a', name: 'A', annualRate: 5, principal: 30000, termMonths: 24, startDate: '2026-01-15' });
  const b = debt({ id: 'b', name: 'B', annualRate: 18, principal: 5000, termMonths: 6, startDate: '2026-01-15' });
  const c = debt({ id: 'c', name: 'C', annualRate: 10, principal: 15000, termMonths: 12, startDate: '2026-01-15' });
  assert.deepEqual(priorityList([a, b, c], 'avalanche').map((x) => x.debt.id), ['b', 'c', 'a']);
  assert.deepEqual(priorityList([a, b, c], 'snowball').map((x) => x.debt.id), ['b', 'c', 'a']);
  // 雪球与雪崩在这个数据里恰好同序，换一组验证差异
  const d = debt({ id: 'd', name: 'D', annualRate: 3, principal: 1000, termMonths: 6, startDate: '2026-01-15' });
  assert.deepEqual(priorityList([a, b, c, d], 'snowball').map((x) => x.debt.id), ['d', 'b', 'c', 'a']);
  assert.deepEqual(priorityList([a, b, c, d], 'avalanche').map((x) => x.debt.id), ['b', 'c', 'a', 'd']);
});

test('额外还款模拟：能缩短期限并减少利息', () => {
  const d = debt();
  const base = simulateExtra([d], 0, 'avalanche', '2026-01-15');
  const extra = simulateExtra([d], 500, 'avalanche', '2026-01-15');
  assert.equal(base.months, 12);
  assert.equal(base.finished, true);
  assert.ok(Math.abs(base.totalInterest - 794.3) < 2);
  assert.ok(extra.months < base.months);
  assert.ok(extra.totalInterest < base.totalInterest);
  assert.equal(extra.finished, true);
});

test('额外还款模拟：多笔债务按雪崩优先高息', () => {
  const high = debt({ id: 'high', name: '高息', annualRate: 24, principal: 6000, termMonths: 12, startDate: '2026-01-15' });
  const low = debt({ id: 'low', name: '低息', annualRate: 3, principal: 30000, termMonths: 24, startDate: '2026-01-15' });
  const base = simulateExtra([high, low], 0, 'avalanche', '2026-01-15');
  const plan = simulateExtra([high, low], 1200, 'avalanche', '2026-01-15');
  assert.equal(base.finished, true);
  assert.equal(plan.finished, true);
  assert.ok(plan.months < base.months);
  assert.ok(plan.totalInterest < base.totalInterest);
  const snow = simulateExtra([high, low], 1200, 'snowball', '2026-01-15');
  assert.ok(snow.totalInterest >= plan.totalInterest);
});

test('日期天数差', () => {
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(daysBetween('2026-12-31', '2026-12-31'), 0);
  assert.equal(daysBetween('2026-12-01', '2026-12-31'), 30);
});

test('此刻结清：剩余本金 + 按日折算的已产生利息 + 手续费', () => {
  const d = debt({ settleFee: 300 });
  const p = payoffDetails(d, '2026-01-05');
  const days = daysBetween('2025-12-15', '2026-01-05');
  const expected = 12000 * 0.12 / 365 * days;
  assert.equal(days, 21);
  assert.equal(p.principal, 12000);
  assert.ok(p.accruedInterest > 82 && p.accruedInterest < 83);
  assert.ok(Math.abs(p.accruedInterest - expected) < 0.02);
  assert.equal(p.fee, 300);
  assert.ok(Math.abs(p.total - (p.principal + p.accruedInterest + p.fee)) < 0.011);
});

test('此刻结清：逾期期数计入已产生利息，已结清为 0', () => {
  const d = debt();
  const st = debtStats(d, {}, '2026-02-20');
  const p = st.payoff;
  const firstTwo = st.schedule[0].interest + st.schedule[1].interest;
  // 1、2 期已逾期；第 3 期按 2026-02-15 到 02-20 的 5 天折算
  assert.ok(p.accruedInterest > firstTwo);
  assert.ok(p.accruedInterest < firstTwo + st.schedule[2].interest + 0.01);
  assert.ok(p.total > p.principal && p.total < p.principal + st.remainingInterest + 0.01);
  const closed = debt({ settleFee: 300 });
  closed.payments = withPaidHistory(closed, 12, 'test');
  assert.equal(payoffDetails(closed, '2026-06-01').total, 0);
});

test('汇总：此刻全部还清含应计利息与手续费', () => {
  const a = debt({ id: 'a', settleFee: 300 });
  const b = debt({ id: 'b', principal: 5000, annualRate: 4, termMonths: 5, startDate: '2026-02-15', settleFee: 80 });
  const ps = portfolio([a, b], { today: '2026-01-05' });
  const expected = ps.stats.reduce((sum, x) => sum + x.stats.payoff.total, 0);
  assert.ok(Math.abs(ps.payoffNow - expected) < 0.02);
  assert.ok(Math.abs(ps.payoffNow - (ps.remainingPrincipal + ps.payoffAccrued + ps.payoffFee)) < 0.02);
  assert.equal(ps.payoffFee, 380);
  assert.deepEqual(ps.byLevel, { low: 1, mid: 1, high: 0 });
});

test('现金收支：余额、月度汇总与月份排序', () => {
  const list = [
    { id: '1', type: 'income', amount: 5000, category: 'salary', date: '2026-03-10' },
    { id: '2', type: 'expense', amount: 800, category: 'food', date: '2026-03-12' },
    { id: '3', type: 'income', amount: 300, category: 'bonus', date: '2026-02-01' },
    { id: '4', type: 'expense', amount: 2000, category: 'rent', date: '2025-12-05' },
    { id: '5', type: 'expense', amount: 0, category: 'other', date: '2026-03-13' },
    null,
  ];
  const c = cashSummary(list, { today: '2026-03-20', initialCash: 1000 });
  assert.equal(c.initialCash, 1000);
  assert.equal(c.balance, 3500);
  assert.equal(c.totalIncome, 5300);
  assert.equal(c.totalExpense, 2800);
  assert.equal(c.monthIncome, 5000);
  assert.equal(c.monthExpense, 800);
  assert.equal(c.monthNet, 4200);
  assert.deepEqual(c.months.map((m) => m.month), ['2025-12', '2026-02', '2026-03']);
  assert.deepEqual(c.months[2], { month: '2026-03', income: 5000, expense: 800 });
});

test('现金收支：空数据和负期初余额', () => {
  const c = cashSummary([], { today: '2026-03-20', initialCash: -500 });
  assert.equal(c.balance, -500);
  assert.equal(c.monthNet, 0);
  assert.deepEqual(c.months, []);
});
