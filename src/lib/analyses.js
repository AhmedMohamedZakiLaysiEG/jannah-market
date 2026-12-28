// ─── تحليل «جنة» الشامل المستمر للمتجر ───
// محرك تحليلي منظم يحلّل السوبر ماركت كله بشكل دوري: مبيعات وأرباح،
// منتجات ومخزون وصلاحية، عملاء وآجل، موردون وسيولة، وفريق عمل.
// كل نقطة لها مستوى أولوية (عاجل/مهم/فرصة/تمام) وتوصية عملية واضحة.

import { todayStr, addDays, daysUntil, money } from './utils.js';

const numOf = (v) => Number(v) || 0;
const round2 = (v) => Math.round(v * 100) / 100;
const dayOf = (s) => String(s?.date || '').slice(0, 10);
const sTotal = (s) => (s.type === 'return' ? -Math.abs(numOf(s.total)) : numOf(s.total));
const sProfit = (s) => (s.type === 'return' ? -Math.abs(numOf(s.profit)) : numOf(s.profit));
const WEEKDAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

export const SECTION_META = {
  sales: { title: 'المبيعات والأرباح', icon: '📈' },
  products: { title: 'المنتجات والمخزون', icon: '📦' },
  customers: { title: 'العملاء والآجل', icon: '👥' },
  finance: { title: 'الموردون والسيولة', icon: '💰' },
  team: { title: 'الفريق والحضور', icon: '🧑‍🤝‍🧑' },
};

const LEVEL_WEIGHT = { urgent: 0, important: 1, opportunity: 2, ok: 3 };

export function analyzeStore(db, today = todayStr()) {
  const sales = Array.isArray(db?.sales) ? db.sales : [];
  const products = (Array.isArray(db?.products) ? db.products : []).filter((p) => p.active !== false);
  const inWindow = (from, to) => sales.filter((s) => { const d = dayOf(s); return d >= from && d <= to; });
  const agg = (list) => ({
    net: round2(list.reduce((a, s) => a + sTotal(s), 0)),
    profit: round2(list.reduce((a, s) => a + sProfit(s), 0)),
    count: list.filter((s) => s.type !== 'return').length,
    returnsValue: round2(Math.abs(list.filter((s) => s.type === 'return').reduce((a, s) => a + sTotal(s), 0))),
  });

  const last7 = agg(inWindow(addDays(today, -6), today));
  const prev7 = agg(inWindow(addDays(today, -13), addDays(today, -7)));
  const monthPrefix = today.slice(0, 7);
  const month = agg(sales.filter((s) => dayOf(s).startsWith(monthPrefix)));
  const growth7 = prev7.net > 0 ? round2(((last7.net - prev7.net) / prev7.net) * 100) : null;
  const avgTicket7 = last7.count ? round2(last7.net / last7.count) : 0;

  // أقوى يوم في الأسبوع (آخر ٣٠ يوم)
  const wdTotals = Array(7).fill(0);
  inWindow(addDays(today, -29), today).forEach((s) => {
    if (s.type === 'return') return;
    const d = new Date(`${dayOf(s)}T12:00:00`);
    if (!Number.isNaN(d.getTime())) wdTotals[d.getDay()] += numOf(s.total);
  });
  let bestDay = -1;
  wdTotals.forEach((v, i) => { if (v > 0 && (bestDay < 0 || v > wdTotals[bestDay])) bestDay = i; });

  // تجميع المنتجات آخر ٣٠ يوم (إيراد وربح وجهة)
  const pmap = new Map();
  const from30 = addDays(today, -29);
  for (const s of sales) {
    const d = dayOf(s);
    if (d < from30 || d > today) continue;
    const sign = s.type === 'return' ? -1 : 1;
    for (const it of s.items || []) {
      const cur = pmap.get(it.productId) || { name: it.name || 'صنف', qty: 0, revenue: 0, profit: 0 };
      const qty = numOf(it.qty);
      cur.qty += sign * qty;
      cur.revenue += sign * qty * numOf(it.price);
      cur.profit += sign * qty * (numOf(it.price) - numOf(it.cost));
      pmap.set(it.productId, cur);
    }
  }
  const topProfit = [...pmap.values()].filter((x) => x.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 5)
    .map((x) => ({ name: x.name, qty: round2(x.qty), revenue: round2(x.revenue), profit: round2(x.profit) }));
  const worstProfit = [...pmap.values()].filter((x) => x.profit < 0).sort((a, b) => a.profit - b.profit).slice(0, 3)
    .map((x) => ({ name: x.name, qty: round2(x.qty), loss: round2(-x.profit) }));

  // آخر بيع لكل منتج + الراكد
  const lastSale = new Map();
  for (const s of sales) {
    if (s.type === 'return') continue;
    const d = dayOf(s);
    for (const it of s.items || []) {
      const cur = lastSale.get(it.productId);
      if (!cur || d > cur) lastSale.set(it.productId, d);
    }
  }
  const cutoff30 = addDays(today, -30);
  const dead = products
    .filter((p) => numOf(p.stock) > 0 && (!lastSale.get(p.id) || lastSale.get(p.id) < cutoff30))
    .map((p) => ({ name: p.name, stock: numOf(p.stock), valueCost: round2(numOf(p.stock) * numOf(p.cost)), lastSale: lastSale.get(p.id) || '' }))
    .sort((a, b) => b.valueCost - a.valueCost);
  const deadValue = round2(dead.reduce((a, x) => a + x.valueCost, 0));
  const stockValue = round2(products.reduce((a, p) => a + numOf(p.stock) * numOf(p.cost), 0));

  const low = products.filter((p) => numOf(p.stock) <= (numOf(p.minStock) || 5))
    .map((p) => ({ name: p.name, stock: numOf(p.stock), minStock: numOf(p.minStock) || 5 }))
    .sort((a, b) => a.stock - b.stock);
  const expired = products.filter((p) => p.expiry && numOf(p.stock) > 0 && daysUntil(p.expiry) < 0)
    .map((p) => ({ name: p.name, expiry: p.expiry, stock: numOf(p.stock) }));
  const expiringSoon = products.filter((p) => p.expiry && numOf(p.stock) > 0 && daysUntil(p.expiry) >= 0 && daysUntil(p.expiry) <= 14)
    .map((p) => ({ name: p.name, expiry: p.expiry, daysLeft: daysUntil(p.expiry), stock: numOf(p.stock) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  // عملاء وموردون ومالية
  const debtors = (Array.isArray(db?.customers) ? db.customers : [])
    .filter((c) => numOf(c.balance) > 0)
    .map((c) => ({ name: c.name, balance: round2(numOf(c.balance)), creditLimit: numOf(c.creditLimit) }))
    .sort((a, b) => b.balance - a.balance);
  const receivables = round2(debtors.reduce((a, c) => a + c.balance, 0));
  const overLimit = debtors.filter((c) => c.creditLimit > 0 && c.balance > c.creditLimit);
  const payablesList = (Array.isArray(db?.suppliers) ? db.suppliers : [])
    .filter((s) => numOf(s.balance) > 0)
    .map((s) => ({ name: s.name, balance: round2(numOf(s.balance)) }))
    .sort((a, b) => b.balance - a.balance);
  const payables = round2(payablesList.reduce((a, s) => a + s.balance, 0));
  const receivedUnpaid = round2((Array.isArray(db?.purchases) ? db.purchases : [])
    .filter((p) => p.status === 'مستلم').reduce((a, p) => a + Math.max(0, numOf(p.total) - numOf(p.paid)), 0));
  const expenses = (Array.isArray(db?.expenses) ? db.expenses : []).filter((e) => String(e.date || '').startsWith(monthPrefix));
  const expensesMTD = round2(expenses.filter((e) => e.kind !== 'إيراد').reduce((a, e) => a + numOf(e.amount), 0));
  const incomeMTD = round2(expenses.filter((e) => e.kind === 'إيراد').reduce((a, e) => a + numOf(e.amount), 0));
  const monthFlow = round2(month.net + incomeMTD - expensesMTD);
  const employees = (Array.isArray(db?.employees) ? db.employees : []).filter((e) => e.active !== false);
  const attToday = db?.attendance?.[today] || {};
  const presentToday = employees.filter((e) => attToday[e.id] === 'حاضر').length;

  // ─── مؤشرات الأداء العلمية (KPI) وتصنيف ABC ───
  const taxRate = numOf(db?.settings?.taxRate) || 14;
  const last30 = agg(inWindow(addDays(today, -29), today));
  const netExTax30 = last30.net / (1 + taxRate / 100);
  const cogs30 = round2(netExTax30 - last30.profit);
  const marginPct30 = netExTax30 > 0 ? round2((last30.profit / netExTax30) * 100) : null;
  const turnover = stockValue > 0 && cogs30 > 0 ? round2((cogs30 * 12) / stockValue) : null;
  const kpis = {
    marginPct30,
    turnover,
    daysSupply: turnover && turnover > 0 ? round2(365 / turnover) : null,
    gmroi: stockValue > 0 ? round2((last30.profit * 12) / stockValue) : null,
    deadRatioPct: stockValue > 0 ? round2((deadValue / stockValue) * 100) : 0,
    collectDays: last30.net > 0 ? round2(receivables / (last30.net / 30)) : null,
    breakEvenMonth: marginPct30 && marginPct30 > 0 ? round2(expensesMTD / (marginPct30 / 100)) : null,
  };
  const abcPos = [...pmap.values()].filter((x) => x.profit > 0).sort((a, b) => b.profit - a.profit);
  const totalPosProfit = abcPos.reduce((a, x) => a + x.profit, 0);
  const abcA = []; const abcB = []; let abcCcount = 0; let cumProfit = 0;
  abcPos.forEach((x) => {
    cumProfit += x.profit;
    const share = totalPosProfit > 0 ? cumProfit / totalPosProfit : 0;
    if (share <= 0.75 || abcA.length === 0) abcA.push(x.name);
    else if (share <= 0.95) abcB.push(x.name);
    else abcCcount += 1;
  });
  const abc = { A: abcA, B: abcB, Ccount: abcCcount };

  // ─── النقاط والتوصيات ───
  const points = [];
  const P = (level, section, title, detail) => points.push({ level, section, title, detail });
  const names = (list, n = 3) => list.slice(0, n).map((x) => x.name).join('، ') + (list.length > n ? ` وغيرهم ${list.length - n}` : '');

  if (growth7 !== null) {
    if (growth7 >= 10) P('ok', 'sales', 'مبيعات آخر أسبوع بتكبر', `صافي مبيعات آخر ٧ أيام ${money(last7.net)} بزيادة ${numOf(Math.abs(growth7))}% عن الأسبوع اللي قبله — ومتوسط الفاتورة ${money(avgTicket7)}. كمّل على نفس الروح وزوّد المخزون للأصناف اللي بتتحرك بسرعة.`);
    else if (growth7 <= -15) P('urgent', 'sales', 'تراجع ملحوظ في مبيعات آخر أسبوع', `صافي المبيعات نزل ${numOf(Math.abs(growth7))}% عن الأسبوع اللي قبله (${money(last7.net)}). راجِع الأصناف النافدة والعروض، واسألني أراجع معاك الأصناف الأكثر تأثراً.`);
    else if (growth7 < 0) P('important', 'sales', 'المبيعات أبطأ شوية من الأسبوع اللي فات', `الفرق ${numOf(Math.abs(growth7))}% بس — ممكن يكون طبيعي. راقب الأصناف الأساسية ومتخليش حاجة تنفد في أيام الذروة.`);
    else P('ok', 'sales', 'المبيعات ثابتة ومستقرة', `آخر ٧ أيام صافيها ${money(last7.net)} ومتوسط الفاتورة ${money(avgTicket7)} — ثبات كويس، والدور الجاي نمو منظم.`);
  } else if (last7.count > 0) {
    P('opportunity', 'sales', 'بداية طيبة لرصد الاتجاه', `عندك ${last7.count} فاتورة آخر ٧ أيام بصافي ${money(last7.net)} — كل ما البيانات تزيد هقدر أقيس النمو بدقة أسبوع ورا أسبوع.`);
  }
  if (bestDay >= 0 && last7.count >= 5) {
    P('opportunity', 'sales', `أقوى يوم عندك: ${WEEKDAYS[bestDay]}`, 'ده اليوم اللي الزباين فيه أكثر — ركّز عليه في التشغيلات والعروض واستعد له بالمخزون من بدري.');
  }
  const grossMonth = month.net + month.returnsValue;
  if (grossMonth > 0 && month.returnsValue / grossMonth > 0.04) {
    P('important', 'sales', 'المرتجعات عالية نسبياً الشهر ده', `قيمة المرتجعات ${money(month.returnsValue)} — فوق ٤٪ من إجمالي الشهر. راجِع أسباب الاسترجاع: جودة؟ صلاحية؟ سوء تخزين؟`);
  }
  if (topProfit[0]) {
    P('ok', 'products', `نجم الربح: ${topProfit[0].name}`, `الأعلى ربحاً آخر ٣٠ يوم بربح ${money(topProfit[0].profit)} من بيع ${numOf(topProfit[0].qty)} قطعة — حافظ على مخزونه متوفر دايماً واديله مكانة مميزة في المحل.`);
  }
  if (worstProfit[0]) {
    P('important', 'products', 'أصناف بتخسر رغم بيعها', `${names(worstProfit)} — دي بتتباع بخسارة أو بهامش سالب. راجِع أسعارها أو تكلفتها قبل ما تكمل بيعها كده.`);
  }
  if (expired.length) {
    P('urgent', 'products', 'صلاحية منتهية في المخزون!', `${names(expired)} — دي لازم تتشال فوراً ولا تتباع أبداً، التزاماً بحقوق الزبائن والقانون. راجِع المخزون وسجّل الهالك.`);
  } else if (expiringSoon.length) {
    P('important', 'products', 'صلاحيات قربت تنتهي خلال أسبوعين', `${names(expiringSoon)} — نزّلها في عرض تصفية أو رجّعها للمورد قبل ما تبقى خسارة كاملة.`);
  }
  if (kpis.turnover !== null) {
    if (kpis.turnover < 4) P('important', 'products', 'المخزون بيلف ببطء', `دوران المخزون حوالي ${numOf(kpis.turnover)} مرة في السنة (تغطية تقارب ${numOf(kpis.daysSupply)} يوم) — المستهدف الاسترشادي لمتاجر البقالة ٨–١٢ مرة. الراكد والأصناف البطيئة هم السبب غالباً، صفّيهم أو بدّلهم.`);
    else if (kpis.turnover >= 8) P('ok', 'products', 'دوران مخزون صحي وسريع', `المخزون بيلف ${numOf(kpis.turnover)} مرة في السنة (تغطية ${numOf(kpis.daysSupply)} يوم) — ده مستوى ممتاز لمتجر بقالة، يعني الفلوس مش محبوسة في رفوف.`);
  }
  const aLow = low.filter((x) => abc.A.includes(x.name));
  if (aLow.length) {
    P('urgent', 'products', 'صنف نجم (من فئة A) مخزونه ناقص!', `${names(aLow)} — دي الأصناف اللي بتعمل معظم ربحك (تصنيف ABC: فئة A) ونقصها بيخسرك يومياً. اطلبها فوراً وحافظ على مخزون أمان أعلى لها.`);
  }
  if (low.length) {
    const out = low.filter((x) => x.stock <= 0).length;
    P(out ? 'urgent' : 'important', 'products', out ? 'أصناف نافدة من المخزون' : 'أصناف تحت حد الأمان', `${names(low)} ${out ? '— اطلبها النهارده قبل ما تخسر بيع' : '— قربت تخلص، جهّز طلبية للمورد'}.`);
  }
  if (dead.length) {
    const ratio = stockValue > 0 ? deadValue / stockValue : 0;
    P(ratio > 0.25 ? 'urgent' : 'important', 'products', 'بضاعة راكدة مجمّدة فلوس', `${dead.length} صنف ما اتباعتش من أكثر من شهر بقيمة تكلفة ${money(deadValue)}${dead[0] ? ` — أكبرها «${dead[0].name}» (${numOf(dead[0].stock)} قطعة)` : ''}. اعمل عليها عرض تصفية أو بدّلها مع المورد.`);
  }
  if (receivables > 0) {
    P(overLimit.length ? 'urgent' : 'important', 'customers', 'فلوس آجل عند العملاء', `إجمالي المستحق على العملاء ${money(receivables)}${debtors[0] ? ` — أكبر حساب «${debtors[0].name}» (${money(debtors[0].balance)})` : ''}. جدول متابعة التحصيل بيفرق جداً في السيولة.`);
  }
  if (overLimit.length) {
    P('urgent', 'customers', 'عملاء تعدّوا حد الآجل المتفق عليه', `${names(overLimit)} — الحقهم بمكالمة ودّية النهارده قبل ما الرصيد يكبر ويبقى صعب تحصيله.`);
  }
  if (payables > 0) {
    P('important', 'finance', 'مستحقات موردين قائمة', `عليك للموردين ${money(payables)}${payablesList[0] ? ` — أكبره «${payablesList[0].name}» (${money(payablesList[0].balance)})` : ''}${receivedUnpaid > 0 ? `، وبضاعة مستلمة لم تُسدد بالكامل قيمتها المتبقية ${money(receivedUnpaid)}` : ''}. رتّب السداد مع حركة السيولة.`);
  }
  if (month.net > 0 && expensesMTD / Math.max(1, month.net) > 0.3) {
    P('important', 'finance', 'مصروفات الشهر عالية مقارنة بالمبيعات', `مصروفات الشهر ${money(expensesMTD)} مقابل صافي مبيعات ${money(month.net)} — راجِع البنود الكبيرة المتكررة، ممكن وفر بسيط يفرق في آخر الشهر.`);
  } else if (monthFlow < 0 && sales.length) {
    P('urgent', 'finance', 'حركة الشهر التشغيلية سالبة', `المصروفات أعلى من صافي المبيعات والإيرادات الشهر ده (${money(expensesMTD)} مصروفات). راجِع البنود الكبيرة قبل نهاية الشهر.`);
  } else if (month.net > 0) {
    P('ok', 'finance', 'حركة الشهر موجبة', `صافي مبيعات الشهر ${money(month.net)} وربحه ${money(month.profit)} وحركة التشغيل ${money(monthFlow)} بعد المصروفات — أداء متوازن.`);
  }
  if (employees.length && Object.keys(attToday).length && presentToday < employees.length) {
    P('important', 'team', 'غياب ملحوظ النهارده في الفريق', `الحاضر ${presentToday} من ${employees.length} موظف — لو ده متكرر راجِع أسباب الغياب ووزّع الورديات بعدل.`);
  } else if (employees.length && presentToday === employees.length) {
    P('ok', 'team', 'الفريق كامل النهارده', `كل الموظفين حاضرين (${presentToday}) — يوم كامل بيدي الزباين خدمة أحسن.`);
  }
  if (!points.length) {
    P('ok', 'sales', 'لسه بنجمع بيانات المتجر', 'مع أول مبيعات ومشتريات هتلاقيني حللت لك كل حاجة: الأصناف الأكثر ربحاً، الراكد، الآجل، والسيولة.');
  }

  // ─── درجة صحة المتجر (0–100) ───
  let health = null;
  if (sales.length || products.length) {
    let score = 100;
    score -= Math.min(25, expired.length * 8);
    if (low.length) score -= Math.min(20, 5 + low.length * 2);
    const deadRatio = stockValue > 0 ? deadValue / stockValue : 0;
    score -= Math.round(Math.min(20, deadRatio * 60));
    if (growth7 !== null && growth7 < 0) score -= Math.min(20, Math.abs(growth7) / 2);
    score -= Math.min(15, overLimit.length * 5);
    if (monthFlow < 0 && sales.length) score -= 10;
    score = Math.max(5, Math.min(100, Math.round(score)));
    const label = score >= 85 ? 'ممتاز' : score >= 70 ? 'جيد' : score >= 50 ? 'يحتاج تركيز' : 'حرج';
    health = { score, label };
  }

  const sorted = [...points].sort((a, b) => LEVEL_WEIGHT[a.level] - LEVEL_WEIGHT[b.level]);
  const sections = Object.keys(SECTION_META)
    .map((id) => ({ id, ...SECTION_META[id], points: points.filter((p) => p.section === id) }))
    .filter((s) => s.points.length);

  return {
    generatedAt: new Date().toISOString(),
    today,
    health,
    totals: {
      sales7dNet: last7.net, sales7dProfit: last7.profit, sales7dCount: last7.count, avgTicket7,
      growth7, monthNet: month.net, monthProfit: month.profit, monthFlow,
      receivables, payables, receivedUnpaid, expensesMTD, incomeMTD,
      deadCount: dead.length, deadValue, stockValue, lowCount: low.length,
      expiredCount: expired.length, expiringSoonCount: expiringSoon.length,
      employeesCount: employees.length, presentToday,
    },
    points, sections,
    topActions: sorted.slice(0, 3),
    topProfit, worstProfit,
    kpis, abc,
    bestDay: bestDay >= 0 ? WEEKDAYS[bestDay] : '',
    deadExamples: dead.slice(0, 5),
    lowExamples: low.slice(0, 5),
  };
}

// نص مختصر منظم للسياق/التقارير
export function analysisSummaryText(a) {
  if (!a) return 'لا يوجد تحليل بعد';
  const t = a.totals;
  const lines = [
    `درجة صحة المتجر: ${a.health ? `${a.health.score}/١٠٠ (${a.health.label})` : 'غير محسوبة بعد'}`,
    `مبيعات آخر ٧ أيام: صافي ${t.sales7dNet} ج، ربح ${t.sales7dProfit} ج، ${t.sales7dCount} فاتورة، متوسط فاتورة ${t.avgTicket7} ج${t.growth7 !== null ? `، النمو ${t.growth7}% عن الأسبوع السابق` : ''}`,
    `الشهر حتى الآن: صافي ${t.monthNet} ج، ربح ${t.monthProfit} ج، حركة تشغيل ${t.monthFlow} ج`,
    `مخزون: راكد ${t.deadCount} صنف بقيمة تكلفة ${t.deadValue} ج من إجمالي مخزون ${t.stockValue} ج، تحت حد الأمان ${t.lowCount}، صلاحية منتهية ${t.expiredCount}، قرب الانتهاء ${t.expiringSoonCount}`,
    `آجل عملاء مستحق: ${t.receivables} ج — مستحقات موردين: ${t.payables} ج`,
  ];
  if (a.kpis) {
    const k = a.kpis;
    lines.push(`مؤشرات علمية: هامش ربح ٣٠ يوم ${k.marginPct30 !== null && k.marginPct30 !== undefined ? `${k.marginPct30}%` : '—'}، دوران مخزون ${k.turnover ?? '—'} مرة/سنة (تغطية ${k.daysSupply ?? '—'} يوم)، GMROI ${k.gmroi ?? '—'}، راكد ${k.deadRatioPct}% من قيمة المخزون، آجل معلق ≈ ${k.collectDays ?? '—'} يوم مبيعات${k.breakEvenMonth ? `، نقطة تعادل شهرية ≈ ${k.breakEvenMonth} ج صافي مبيعات` : ''} — نجوم الربح (ABC فئة A): ${a.abc?.A?.join('، ') || 'لا يوجد بعد'}`);
  }
  if (a.topActions.length) {
    lines.push('أهم النقاط مرتبة بالأولوية:');
    a.topActions.forEach((p, i) => lines.push(`${i + 1}. [${p.level}] ${p.title} — ${p.detail}`));
  }
  return lines.join('\n');
}

// صياغة منطوقة طبيعية قصيرة لتحليل «جنة» صوتاً وكتابةً في المحادثة
export function analysisSpokenText(a) {
  if (!a) return 'لسه ما عنديش بيانات كافية لتحليل دقيق، بس أول ما تسجل شوية مبيعات ومشتريات هلاقي لك الصورة كاملة.';
  const t = a.totals;
  const out = [];
  if (a.health) out.push(`بص يا فندم، حلّلت وضع المحل كله النهارده، ودرجة صحته ${a.health.score} من مية، يعني ${a.health.label} على بعضه.`);
  if (t.growth7 !== null) {
    if (t.growth7 >= 5) out.push(`والحلو إن مبيعات آخر أسبوع كبرت ${Math.round(Math.abs(t.growth7))} في المية، صافيها ${Math.round(t.sales7dNet)} جنيه.`);
    else if (t.growth7 <= -10) out.push(`بس خد بالك، مبيعات آخر أسبوع تراجعت ${Math.round(Math.abs(t.growth7))} في المية عن اللي قبله.`);
    else out.push(`ومبيعات آخر أسبوع مستقرة تقريباً، صافيها ${Math.round(t.sales7dNet)} جنيه.`);
  }
  const urgent = a.points.find((p) => p.level === 'urgent');
  if (urgent) out.push(`أهم حاجة محتاجة انتباهك دلوقتي: ${urgent.title}، ${urgent.detail}`);
  if (t.deadValue > 0) out.push(`وعندك بضاعة راكدة مجمّدة ${Math.round(t.deadValue)} جنيه تكلفة من أكثر من شهر، دي محتاجة عرض تصفية.`);
  if (!urgent) out.push('وما فيش حاجة عاجلة الحمد لله، الأمور ماشية تمام، ونقدر نركز على النمو.');
  out.push('تحب أبدأ معاك بخطة عملية لأهم نقطة، خطوة خطوة؟');
  return out.join(' ');
}
