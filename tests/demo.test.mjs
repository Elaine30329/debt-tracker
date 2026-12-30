import test from 'node:test';
import assert from 'node:assert/strict';
import { portfolio, priorityList, cashSummary } from '../js/engine.js';
import { demoDebts, demoCash } from '../js/demo.js';

test('示例数据：10 笔、总本金 433,470 元、低中高 2/6/2', () => {
  const debts = demoDebts(new Date(2026, 8, 11));
  assert.equal(debts.length, 10);
  const ps = portfolio(debts, { today: '2026-09-11' });
  assert.equal(ps.debtCount, 10);
  assert.equal(ps.totalDebt, 433470);
  assert.deepEqual(ps.byLevel, { low: 2, mid: 6, high: 2 });
  assert.ok(ps.openCount === 10);
  assert.ok(ps.remainingPrincipal > 200000 && ps.remainingPrincipal < 433470);
  assert.equal(ps.maxRemainingPeriods, 31);
  assert.ok(ps.paidPrincipal > 0);
  assert.ok(ps.paidInterest > 0);
  // 示例里的“本月/下月应还”都应有数据
  assert.ok(ps.thisMonth.count > 0);
  assert.ok(ps.nextMonth.count > 0);
  const order = priorityList(debts, 'avalanche');
  assert.equal(order[0].debt.name, '信用卡分期');
});

test('示例收支：16 条、近三个月、余额与月份汇总正确', () => {
  const cash = demoCash(new Date(2026, 8, 11));
  assert.equal(cash.length, 16);
  assert.ok(cash.every((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date)));
  assert.ok(cash.every((t) => t.type === 'income' || t.type === 'expense'));
  assert.ok(cash.every((t) => t.amount > 0 && t.category && t.note));
  assert.ok(cash.every((t) => t.date.startsWith('2026-07') || t.date.startsWith('2026-08') || t.date.startsWith('2026-09')));
  const summary = cashSummary(cash, { today: '2026-09-11', initialCash: 3000 });
  assert.deepEqual(summary.months.map((m) => m.month), ['2026-07', '2026-08', '2026-09']);
  assert.equal(summary.totalIncome, 39000);
  assert.equal(summary.totalExpense, 32693.8);
  assert.equal(summary.balance, 9306.2);
  assert.equal(summary.monthIncome, 12000);
  assert.equal(summary.monthExpense, 4833.8);
  // 示例债务带提前结清手续费，方便看此刻结清
  const debts = demoDebts(new Date(2026, 8, 11));
  assert.ok(debts.some((d) => d.settleFee > 0));
  const ps = portfolio(debts, { today: '2026-09-11' });
  assert.ok(ps.payoffNow > ps.remainingPrincipal);
  assert.equal(ps.payoffFee, 1280);
});
