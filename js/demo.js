import { addMonths, todayStr, withPaidHistory } from './engine.js';

/**
 * 示例数据：10 笔、总本金 433,470 元，利率覆盖低/中/高三档。
 * 日期以“今天”为基准生成，保证示例在任何时候打开都像真实进度。
 */
export function demoDebts(now = new Date(), idPrefix = `demo-${Date.now()}`) {
  const today = todayStr(now);
  const specs = [
    { name: '信用卡分期', type: 'credit_card', principal: 12000, annualRate: 18.25, termMonths: 6, paid: 3, method: 'equal_payment', settleFee: 0 },
    { name: '消费贷 A', type: 'consumer_loan', principal: 50000, annualRate: 7.2, termMonths: 24, paid: 10, method: 'equal_payment', settleFee: 0 },
    { name: '消费贷 B', type: 'consumer_loan', principal: 107470, annualRate: 9.6, termMonths: 36, paid: 16, method: 'equal_payment', settleFee: 300 },
    { name: '网贷 C', type: 'online_loan', principal: 15000, annualRate: 14.4, termMonths: 12, paid: 7, method: 'equal_payment', settleFee: 80 },
    { name: '网贷 D', type: 'online_loan', principal: 8000, annualRate: 12.8, termMonths: 9, paid: 5, method: 'equal_principal', settleFee: 0 },
    { name: '车贷', type: 'car_loan', principal: 120000, annualRate: 9.85, termMonths: 36, paid: 21, method: 'equal_payment', settleFee: 500 },
    { name: '亲友借款', type: 'private', principal: 30000, annualRate: 0, termMonths: 10, paid: 6, method: 'equal_principal', settleFee: 0 },
    { name: '信用卡账单分期', type: 'credit_card', principal: 25000, annualRate: 16.2, termMonths: 12, paid: 9, method: 'equal_payment', settleFee: 0 },
    { name: '装修贷', type: 'consumer_loan', principal: 60000, annualRate: 10.8, termMonths: 60, paid: 29, method: 'equal_payment', settleFee: 400 },
    { name: '小额借 1', type: 'online_loan', principal: 6000, annualRate: 13.6, termMonths: 6, paid: 4, method: 'equal_payment', settleFee: 0 },
  ];

  return specs.map((spec, index) => {
    // 一半债务的下一期在本月到期，一半在下个月到期，方便看清「本月/下月应还」。
    const shift = spec.paid - (index % 2 === 0 ? 0 : 1);
    const startDate = addMonths(today, -shift);
    const debt = {
      id: `${idPrefix}-${index + 1}`,
      name: spec.name,
      type: spec.type,
      principal: spec.principal,
      annualRate: spec.annualRate,
      termMonths: spec.termMonths,
      method: spec.method,
      startDate,
      note: '示例数据',
      settleFee: spec.settleFee || 0,
      payments: [],
      createdAt: new Date().toISOString(),
    };
    debt.payments = withPaidHistory(debt, spec.paid, idPrefix);
    for (const p of debt.payments) p.note = '示例：已还';
    return debt;
  });
}

/** 示例收支记录：最近三个月的工资、房租、餐饮和还款。 */
export function demoCash(now = new Date(), idPrefix = `demo-cash-${Date.now()}`) {
  const today = todayStr(now);
  const inMonth = (offset, day) => `${addMonths(`${today.slice(0, 7)}-01`, offset).slice(0, 8)}${String(day).padStart(2, '0')}`;
  const specs = [
    { type: 'income', amount: 12000, category: 'salary', note: '工资', date: inMonth(0, 5) },
    { type: 'expense', amount: 2600, category: 'rent', note: '本月房租', date: inMonth(0, 3) },
    { type: 'expense', amount: 126, category: 'food', note: '外卖和食堂', date: inMonth(0, 12) },
    { type: 'expense', amount: 2107.8, category: 'repay', note: '信用卡分期还款', date: inMonth(0, 15) },
    { type: 'income', amount: 12000, category: 'salary', note: '工资', date: inMonth(-1, 5) },
    { type: 'income', amount: 3000, category: 'bonus', note: '季度奖金', date: inMonth(-1, 20) },
    { type: 'expense', amount: 2600, category: 'rent', note: '房租', date: inMonth(-1, 3) },
    { type: 'expense', amount: 1580, category: 'food', note: '日常吃饭', date: inMonth(-1, 12) },
    { type: 'expense', amount: 320, category: 'fun', note: '看电影和唱歌', date: inMonth(-1, 18) },
    { type: 'expense', amount: 140, category: 'transport', note: '地铁公交', date: inMonth(-1, 9) },
    { type: 'expense', amount: 9500, category: 'repay', note: '集中还了一笔', date: inMonth(-1, 15) },
    { type: 'income', amount: 12000, category: 'salary', note: '工资', date: inMonth(-2, 5) },
    { type: 'expense', amount: 2600, category: 'rent', note: '房租', date: inMonth(-2, 3) },
    { type: 'expense', amount: 1490, category: 'food', note: '日常吃饭', date: inMonth(-2, 12) },
    { type: 'expense', amount: 130, category: 'transport', note: '地铁公交', date: inMonth(-2, 9) },
    { type: 'expense', amount: 9500, category: 'repay', note: '还款', date: inMonth(-2, 15) },
  ];
  return specs.map((spec, index) => ({
    id: `${idPrefix}-${index + 1}`,
    type: spec.type,
    amount: spec.amount,
    category: spec.category,
    date: spec.date,
    note: spec.note,
    createdAt: new Date().toISOString(),
  }));
}
