import test from 'node:test';
import assert from 'node:assert/strict';
import { portfolio, priorityList } from '../js/engine.js';
import { demoDebts } from '../js/demo.js';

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
