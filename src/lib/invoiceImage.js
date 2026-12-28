// ─── صورة الفاتورة ومشاركتها — توليد Canvas نقي (يعمل دون إنترنت وبخط Cairo) ───
// لا يعتمد على أي مكتبة تصوير DOM: نرسم الفاتورة يدوياً بحيث تكون الصورة
// الناتجة حادة واحترافية على الويب وداخل APK (WebView) على السواء.
import { money, num, barcodeRuns, download } from './utils.js';

const GREEN = '#0b6b3a';
const GREEN_DARK = '#063f22';
const GOLD = '#c9a227';
const INK = '#18251c';
const MUTED = '#5b6d60';
const LINE = '#cfc7a8';
const PAPER = '#fffdf8';
const RED = '#b91c1c';

const FONT = (w, s) => `${w} ${s}px Cairo, Tahoma, Arial, sans-serif`;

// تاريخ Canvas بأرقام لاتينية: الأرقام العربية المشرقية (٠١٢٣) تُعيد ترتيب
// مقاطع التاريخ/الوقت بصرياً داخل Canvas بشكل مشوّش، أما اللاتينية فتبقى سليمة الترتيب.
const canvasDateFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function fmtCanvasDateTime(s) {
  try { return canvasDateFmt.format(new Date(s)); } catch { return String(s ?? ''); }
}

// اقتطاع نص بعلامة حذف بما يناسب عرض العمود (يمنع تداخل الأعمدة في صور الجداول)
function fitText(ctx, text, maxW) {
  const str = String(text ?? '');
  if (ctx.measureText(str).width <= maxW) return str;
  let out = str;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) out = out.slice(0, -1);
  return `${out}…`;
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function wrapText(ctx, text, maxW) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(test).width > maxW) { lines.push(cur); cur = w; }
    else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

async function loadLogo() {
  try {
    const img = new Image();
    const loaded = new Promise((res, rej) => { img.onload = () => res(img); img.onerror = rej; });
    img.src = './logo.png';
    return await Promise.race([loaded, new Promise((_, rej) => setTimeout(rej, 2500))]);
  } catch { return null; }
}

async function ensureFonts() {
  try {
    await Promise.race([
      Promise.allSettled([
        document.fonts.load('400 28px Cairo'),
        document.fonts.load('700 28px Cairo'),
        document.fonts.load('800 40px Cairo'),
        document.fonts.load('900 50px Cairo'),
      ]),
      new Promise((r) => setTimeout(r, 1800)),
    ]);
  } catch { /* خط النظام العربي بديل آمن */ }
}

function dashed(ctx, y, x1, x2) {
  ctx.save();
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
  ctx.restore();
}

function drawBarcode(ctx, code, cx, y, maxW, hgt) {
  const runs = barcodeRuns(code || '000000');
  const total = runs.reduce((a, b) => a + b, 0) || 1;
  const unit = maxW / total;
  let x = cx - (total * unit) / 2;
  ctx.save();
  ctx.fillStyle = '#111';
  runs.forEach((w, i) => { if (i % 2 === 0) ctx.fillRect(x, y, w * unit, hgt); x += w * unit; });
  ctx.restore();
  return y + hgt;
}

// صف من طرفين: التسمية يميناً والقيمة يساراً (اتجاه RTL)
function spreadRow(ctx, label, value, rightX, leftX, y, { size = 30, weight = 400, color = INK, valueColor, valueWeight } = {}) {
  ctx.font = FONT(weight, size);
  ctx.fillStyle = color;
  ctx.textAlign = 'right';
  ctx.fillText(String(label), rightX, y);
  ctx.font = FONT(valueWeight || weight, size);
  ctx.fillStyle = valueColor || color;
  ctx.textAlign = 'left';
  // القيم الرقمية البحرة الموقعة (+1 / -5) تُرسم LTR حتى لا تنقلب إشارتها بصرياً
  const signedNum = /^[+\-]?[0-9]/.test(String(value).trim()) && !/[؀-ۿ]/.test(String(value));
  if (signedNum) ctx.direction = 'ltr';
  ctx.fillText(String(value), leftX, y);
  if (signedNum) ctx.direction = 'rtl';
  ctx.textAlign = 'right';
}

const isReturn = (sale) => sale.type === 'return';

// ─── إيصال حراري (عمودي ضيق، مناسب للمشاركة على واتساب) ───
async function renderReceipt(db, sale) {
  const s = db.settings || {};
  const W = 880, PAD = 54, CW = W - PAD * 2;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  await ensureFonts();
  const logo = await loadLogo();

  const customer = (db.customers || []).find((c) => c.id === sale.customerId);
  const cashier = (db.employees || []).find((e) => e.id === sale.cashierId);

  // قياس الارتفاع أولاً
  const itemLineH = 36, itemSubH = 32, itemGap = 16;
  let itemsH = 0;
  const itemLayouts = (sale.items || []).map((it) => {
    ctx.font = FONT(700, 31);
    const lines = wrapText(ctx, it.name, CW - 240);
    const h = lines.length * itemLineH + itemSubH + itemGap;
    itemsH += h;
    return { it, lines, h };
  });
  ctx.font = FONT(400, 27);
  const headLines = [s.address, [s.phone ? `تليفون: ${s.phone}` : '', s.taxId ? `رقم ضريبي: ${s.taxId}` : ''].filter(Boolean).join('  ·  ')].filter(Boolean);
  const headWrap = headLines.map((l) => wrapText(ctx, l, CW)).flat();
  ctx.font = FONT(400, 28);
  const footerLines = wrapText(ctx, s.receiptMsg || '', CW - 40);

  let H = PAD;
  H += logo ? 128 : 8;
  H += 68; // اسم المتجر
  H += headWrap.length * 38 + 14;
  if (isReturn(sale)) H += 62;
  H += 12 + 4 * 38 + 18; // البيانان
  H += itemsH + 24;
  const totalsCount = 3 + (sale.discount > 0 ? 1 : 0) + (sale.tendered > 0 ? 1 : 0) + (sale.pointsEarned > 0 ? 1 : 0) + (sale.pointsRedeemed > 0 ? 1 : 0);
  H += totalsCount * 42 + 96; // صفوف الإجمالي + صندوق الإجمالي
  H += 18 + 104 + 44; // الباركود + الرقم
  H += footerLines.length * 36 + 70 + PAD;

  canvas.width = W; canvas.height = Math.ceil(H);
  ctx.direction = 'rtl';
  ctx.textBaseline = 'top';
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, canvas.height);
  // شريط علوي ملوّن
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, GOLD); grad.addColorStop(0.5, GREEN); grad.addColorStop(1, GREEN_DARK);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 12);

  let y = PAD;
  ctx.textAlign = 'center';
  if (logo) {
    const lw = 118, lh = 118;
    ctx.save();
    rr(ctx, W / 2 - lw / 2 - 10, y - 6, lw + 20, lh + 12, 24);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.restore();
    try { ctx.drawImage(logo, W / 2 - lw / 2, y, lw, lh); } catch { }
    y += lh + 18;
  }
  ctx.font = FONT(900, 52);
  ctx.fillStyle = GREEN_DARK;
  ctx.fillText(s.storeName || 'جنة ماركت', W / 2, y);
  y += 68;
  ctx.font = FONT(400, 27);
  ctx.fillStyle = MUTED;
  for (const l of headWrap) { ctx.fillText(l, W / 2, y); y += 38; }
  y += 6;

  if (isReturn(sale)) {
    ctx.save();
    rr(ctx, W / 2 - 190, y, 380, 50, 14);
    ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.stroke();
    ctx.font = FONT(900, 30); ctx.fillStyle = RED;
    ctx.fillText('⚠ إيصال مرتجع بيع', W / 2, y + 10);
    ctx.restore();
    y += 62;
  }

  dashed(ctx, y + 6, PAD, W - PAD);
  y += 22;
  spreadRow(ctx, `فاتورة: ${sale.invoiceNo}`, fmtCanvasDateTime(sale.date), W - PAD, PAD, y, { size: 27, color: MUTED });
  y += 38;
  spreadRow(ctx, `الكاشير: ${cashier?.name || '—'}`, customer ? `العميل: ${customer.name}` : 'زبون عابر', W - PAD, PAD, y, { size: 27, color: MUTED });
  y += 16;
  dashed(ctx, y, PAD, W - PAD);
  y += 20;

  for (const { it, lines } of itemLayouts) {
    ctx.font = FONT(700, 31);
    ctx.fillStyle = INK;
    ctx.textAlign = 'right';
    lines.forEach((ln, li) => { ctx.fillText(ln, W - PAD, y + li * itemLineH); });
    ctx.font = FONT(400, 27);
    ctx.fillStyle = MUTED;
    ctx.fillText(`${num(it.qty, 2)} × ${money(it.price)}`, W - PAD, y + lines.length * itemLineH);
    ctx.font = FONT(800, 32);
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.fillText(money(it.qty * it.price), PAD, y + 2);
    y += lines.length * itemLineH + itemSubH + itemGap;
  }

  dashed(ctx, y + 4, PAD, W - PAD);
  y += 24;
  const included = sale.taxIncluded !== undefined ? sale.taxIncluded : s.taxIncluded;
  spreadRow(ctx, 'المجموع', money(sale.subtotal), W - PAD, PAD, y, { size: 30 }); y += 42;
  if (sale.discount > 0) { spreadRow(ctx, `خصم${sale.couponCode ? ` (${sale.couponCode})` : ''}`, `- ${money(sale.discount)}`, W - PAD, PAD, y, { size: 30, valueColor: RED }); y += 42; }
  spreadRow(ctx, included ? `منه ضريبة القيمة المضافة ${s.taxRate}٪` : `ضريبة القيمة المضافة ${s.taxRate}٪`, money(sale.tax), W - PAD, PAD, y, { size: 28, color: MUTED }); y += 42;

  // صندوق الإجمالي
  ctx.save();
  rr(ctx, PAD, y + 2, CW, 78, 18);
  const tg = ctx.createLinearGradient(PAD, y, W - PAD, y);
  tg.addColorStop(0, GREEN_DARK); tg.addColorStop(1, GREEN);
  ctx.fillStyle = tg; ctx.fill();
  ctx.restore();
  ctx.font = FONT(900, 40);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText('الإجمالي', W - PAD - 24, y + 20);
  ctx.textAlign = 'left';
  ctx.fillText(`${isReturn(sale) ? '- ' : ''}${money(sale.total)}`, PAD + 24, y + 20);
  y += 96;

  ctx.textAlign = 'right';
  if (sale.tendered > 0) {
    spreadRow(ctx, `الدفع: ${sale.payment}`, `المُسلّم ${money(sale.tendered)}`, W - PAD, PAD, y, { size: 29 }); y += 42;
    spreadRow(ctx, 'الباقي للعميل', money(sale.change), W - PAD, PAD, y, { size: 29, weight: 800, valueColor: GREEN }); y += 42;
  } else if (sale.payment === 'آجل') {
    spreadRow(ctx, `الدفع: ${sale.payment}`, isReturn(sale) ? 'يُخصم من مستحق العميل' : 'يُسجّل على حساب العميل', W - PAD, PAD, y, { size: 28 }); y += 42;
  } else {
    spreadRow(ctx, 'الدفع', sale.payment, W - PAD, PAD, y, { size: 29 }); y += 42;
  }
  if (sale.pointsRedeemed > 0) { spreadRow(ctx, 'نقاط ولاء مستبدلة ⭐', `-${num(sale.pointsRedeemed, 0)}`, W - PAD, PAD, y, { size: 27, color: MUTED }); y += 42; }
  if (sale.pointsEarned > 0) { spreadRow(ctx, 'نقاط ولاء مكتسبة ⭐', `+${num(sale.pointsEarned, 0)}`, W - PAD, PAD, y, { size: 27, color: MUTED }); y += 42; }

  y += 6;
  dashed(ctx, y, PAD, W - PAD);
  y += 18;
  const bcY = drawBarcode(ctx, sale.invoiceNo, W / 2, y, 560, 86);
  y = bcY + 10;
  ctx.font = FONT(700, 30);
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.fillText(String(sale.invoiceNo), W / 2, y);
  y += 46;

  ctx.font = FONT(400, 28);
  ctx.fillStyle = MUTED;
  for (const l of footerLines) { ctx.fillText(l, W / 2, y); y += 36; }
  y += 14;
  ctx.font = FONT(700, 24);
  ctx.fillStyle = GOLD;
  ctx.fillText('🌿 جنة ماركت — إدارة السوبر ماركت', W / 2, y);
  return canvas;
}

// ─── فاتورة ضريبية A4 (عريضة بجدول أعمدة) ───
async function renderA4(db, sale) {
  const s = db.settings || {};
  const W = 1500, PAD = 66, CW = W - PAD * 2;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  await ensureFonts();
  const logo = await loadLogo();
  const customer = (db.customers || []).find((c) => c.id === sale.customerId);
  const cashier = (db.employees || []).find((e) => e.id === sale.cashierId);
  const included = sale.taxIncluded !== undefined ? sale.taxIncluded : s.taxIncluded;

  const cols = [
    { w: 78 }, { w: 642 }, { w: 196 }, { w: 216 }, { w: 236 },
  ]; // # | الصنف | الكمية | السعر | الإجمالي (من اليمين لليسار)
  const colRight = [];
  { let acc = W - PAD; for (const c of cols) { colRight.push(acc); acc -= c.w; } }

  const layouts = (sale.items || []).map((it) => {
    ctx.font = FONT(700, 30);
    const lines = wrapText(ctx, it.name, cols[1].w - 28);
    return { it, lines, h: Math.max(62, lines.length * 38 + 24) };
  });
  const rowsH = layouts.reduce((a, x) => a + x.h, 0);
  const boxRowsCount = 4 + (sale.discount > 0 ? 1 : 0) + (sale.tendered > 0 ? 1 : 0);
  const boxH = 44 + boxRowsCount * 42;
  const H = 206 + 92 + rowsH + 64 + boxH + 56 + 110;
  canvas.width = W; canvas.height = H;
  ctx.direction = 'rtl';
  ctx.textBaseline = 'top';

  // الترويسة الخضراء
  ctx.save();
  const hg = ctx.createLinearGradient(0, 0, W, 0);
  hg.addColorStop(0, GREEN_DARK); hg.addColorStop(1, GREEN);
  ctx.fillStyle = hg;
  ctx.fillRect(0, 0, W, 196);
  rr(ctx, 0, 176, W, 30, 0);
  ctx.restore();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.save();
  ctx.fillStyle = hg;
  ctx.fillRect(0, 0, W, 196);
  ctx.restore();

  let y = 36;
  if (logo) {
    ctx.save();
    rr(ctx, PAD, 30, 124, 124, 26);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.restore();
    try { ctx.drawImage(logo, PAD + 8, 38, 108, 108); } catch { }
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  // تصغير تلقائي للعنوان الطويل حتى لا يزاحم رقم الفاتورة جهة اليسار ولا يُقتطع
  const headerTitle = `${s.storeName || 'جنة ماركت'} — ${isReturn(sale) ? 'إشعار مرتجع بيع' : 'فاتورة ضريبية'}`;
  let titleSize = 48;
  ctx.font = FONT(900, titleSize);
  while (ctx.measureText(headerTitle).width > 700 && titleSize > 28) { titleSize -= 2; ctx.font = FONT(900, titleSize); }
  ctx.fillText(fitText(ctx, headerTitle, 700), W - PAD - 150, y + 10);
  ctx.font = FONT(400, 27);
  ctx.fillStyle = '#cdeeda';
  const sub = [s.address, s.phone ? `تليفون: ${s.phone}` : '', s.taxId ? `رقم ضريبي: ${s.taxId}` : ''].filter(Boolean).join('  ·  ');
  ctx.fillText(fitText(ctx, sub, 640), W - PAD - 150, y + 82);
  ctx.font = FONT(800, 34);
  ctx.fillStyle = '#ecc65c';
  ctx.textAlign = 'left';
  ctx.fillText(sale.invoiceNo, PAD + 166, y + 10);
  ctx.font = FONT(400, 26);
  ctx.fillStyle = '#cdeeda';
  ctx.fillText(fmtCanvasDateTime(sale.date), PAD + 166, y + 58);

  y = 226;
  spreadRow(ctx, `العميل: ${customer ? customer.name : 'زبون عابر'}${customer?.phone ? ` — ${customer.phone}` : ''}`, `الكاشير: ${cashier?.name || '—'} · الدفع: ${sale.payment}`, W - PAD, PAD, y, { size: 28, color: INK });
  y += 44;
  dashed(ctx, y, PAD, W - PAD);
  y += 22;

  // رأس الجدول
  ctx.save();
  rr(ctx, PAD, y, CW, 60, 14);
  ctx.fillStyle = '#e7f4ec'; ctx.fill();
  ctx.restore();
  const heads = ['#', 'الصنف', 'الكمية', 'السعر', 'الإجمالي'];
  ctx.font = FONT(800, 28);
  ctx.fillStyle = GREEN_DARK;
  heads.forEach((h, i) => {
    ctx.textAlign = i === 0 ? 'center' : 'right';
    const tx = i === 0 ? colRight[i] - cols[i].w / 2 : colRight[i] - 14;
    ctx.fillText(h, tx, y + 15);
  });
  y += 72;

  layouts.forEach(({ it, lines, h }, idx) => {
    if (idx % 2 === 1) { ctx.fillStyle = '#faf6ea'; ctx.fillRect(PAD, y, CW, h); }
    ctx.font = FONT(400, 28); ctx.fillStyle = MUTED;
    ctx.textAlign = 'center';
    ctx.fillText(String(idx + 1), colRight[0] - cols[0].w / 2, y + 14);
    ctx.font = FONT(700, 30); ctx.fillStyle = INK;
    ctx.textAlign = 'right';
    lines.forEach((ln, li) => ctx.fillText(ln, colRight[1] - 14, y + 12 + li * 38));
    ctx.font = FONT(400, 28); ctx.fillStyle = INK;
    ctx.fillText(`${num(it.qty, 2)} ${it.unit || ''}`, colRight[2] - 14, y + 14);
    ctx.fillText(money(it.price), colRight[3] - 14, y + 14);
    ctx.font = FONT(800, 30);
    ctx.fillText(money(it.qty * it.price), colRight[4] - 14, y + 14);
    ctx.save();
    ctx.strokeStyle = '#eee6cd'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(PAD, y + h); ctx.lineTo(W - PAD, y + h); ctx.stroke();
    ctx.restore();
    y += h;
  });
  y += 22;

  // صندوق الإجماليات جهة اليسار (نهاية الاتجاه)
  const boxW = 520, boxX = PAD, boxRight = boxX + boxW;
  ctx.save();
  rr(ctx, boxX, y, boxW, boxH, 18);
  ctx.fillStyle = '#fbf7ea'; ctx.fill();
  ctx.strokeStyle = LINE; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
  let by = y + 22;
  spreadRow(ctx, 'المجموع قبل الخصم', money(sale.subtotal), boxRight - 22, boxX + 22, by, { size: 28 }); by += 40;
  if (sale.discount > 0) { spreadRow(ctx, 'خصم', `- ${money(sale.discount)}`, boxRight - 22, boxX + 22, by, { size: 28, valueColor: RED }); by += 40; }
  spreadRow(ctx, included ? `منه ضريبة ${s.taxRate}٪` : `ضريبة مضافة ${s.taxRate}٪`, money(sale.tax), boxRight - 22, boxX + 22, by, { size: 27, color: MUTED }); by += 44;
  ctx.font = FONT(900, 34); ctx.fillStyle = GREEN_DARK;
  ctx.textAlign = 'right'; ctx.fillText('الإجمالي المستحق', boxRight - 22, by);
  ctx.textAlign = 'left'; ctx.fillStyle = GREEN;
  ctx.fillText(`${isReturn(sale) ? '- ' : ''}${money(sale.total)}`, boxX + 22, by);
  by += 48;
  if (sale.tendered > 0) {
    spreadRow(ctx, 'الدفع', `${sale.payment} · المُسلّم ${money(sale.tendered)}`, boxRight - 22, boxX + 22, by, { size: 25, color: MUTED }); by += 42;
    spreadRow(ctx, 'الباقي للعميل', money(sale.change), boxRight - 22, boxX + 22, by, { size: 25, weight: 800, valueColor: GREEN }); by += 42;
  } else {
    spreadRow(ctx, 'الدفع', sale.payment === 'آجل' ? 'آجل — على حساب العميل' : sale.payment, boxRight - 22, boxX + 22, by, { size: 25, color: MUTED }); by += 42;
  }
  y += boxH + 34;

  let fy = Math.max(y, canvas.height - 96);
  ctx.font = FONT(400, 27);
  ctx.fillStyle = MUTED;
  ctx.textAlign = 'center';
  const footLines = wrapText(ctx, s.receiptMsg || '', CW - 200);
  footLines.forEach((l) => { ctx.fillText(l, W / 2, fy); fy += 36; });
  ctx.font = FONT(700, 24);
  ctx.fillStyle = GOLD;
  ctx.fillText('🌿 جنة ماركت — إدارة السوبر ماركت', W / 2, fy + 4);
  return canvas;
}

// ─── صورة جدول عام (تقارير) ───
export async function renderTableImage({ title, subtitle = '', headers, rows, storeName = 'جنة ماركت' }) {
  const W = 1400, PAD = 56, CW = W - PAD * 2;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  await ensureFonts();
  const dataRows = (rows || []).slice(0, 60);
  const truncated = (rows || []).length > 60;

  const weights = headers.map((_, i) => (i === 0 ? 1.7 : 1));
  const wSum = weights.reduce((a, b) => a + b, 0);
  const colWs = weights.map((w) => (w / wSum) * CW);
  const colRight = [];
  { let acc = W - PAD; for (const w of colWs) { colRight.push(acc); acc -= w; } }

  const rowH = 56;
  const H = 150 + 64 + dataRows.length * rowH + (truncated ? 44 : 0) + 122;
  canvas.width = W; canvas.height = H;
  ctx.direction = 'rtl';
  ctx.textBaseline = 'top';
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  const hg = ctx.createLinearGradient(0, 0, W, 0);
  hg.addColorStop(0, GREEN_DARK); hg.addColorStop(1, GREEN);
  ctx.fillStyle = hg; ctx.fillRect(0, 0, W, 128);
  ctx.restore();
  ctx.textAlign = 'right';
  ctx.font = FONT(900, 44);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(title), W - PAD, 30);
  ctx.font = FONT(400, 26);
  ctx.fillStyle = '#cdeeda';
  ctx.fillText([storeName, subtitle, fmtCanvasDateTime(new Date().toISOString())].filter(Boolean).join('  ·  '), W - PAD, 88);

  const toLatinDigits = (v) => String(v ?? '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
  let y = 128 + 18;
  ctx.font = FONT(800, 25);
  const headerLayouts = headers.map((h, i) => wrapText(ctx, toLatinDigits(h), colWs[i] - 24).slice(0, 2));
  const headerH = Math.max(56, Math.max(...headerLayouts.map((l) => l.length)) * 32 + 20);
  ctx.save();
  rr(ctx, PAD, y, CW, headerH, 12);
  ctx.fillStyle = '#e7f4ec'; ctx.fill();
  ctx.restore();
  ctx.fillStyle = GREEN_DARK;
  headerLayouts.forEach((lines, i) => { lines.forEach((ln, li) => ctx.fillText(ln, colRight[i] - 14, y + 12 + li * 32)); });
  y += headerH + 8;

  ctx.font = FONT(400, 27);
  dataRows.forEach((r, ri) => {
    if (ri % 2 === 1) { ctx.fillStyle = '#faf6ea'; ctx.fillRect(PAD, y, CW, rowH); }
    ctx.fillStyle = INK;
    r.forEach((c, ci) => {
      ctx.font = FONT(ci === 0 ? 700 : 400, 27);
      ctx.fillText(fitText(ctx, toLatinDigits(c), colWs[ci] - 24), colRight[ci] - 14, y + 14);
    });
    y += rowH;
  });
  if (truncated) {
    ctx.font = FONT(700, 25); ctx.fillStyle = MUTED;
    ctx.fillText(`… و${num((rows || []).length - 60, 0)} صف آخر (القائمة الكاملة في التقرير المطبوع)`, W - PAD, y + 8);
    y += 44;
  }
  ctx.font = FONT(700, 24);
  ctx.fillStyle = GOLD;
  ctx.textAlign = 'center';
  ctx.fillText('🌿 جنة ماركت — إدارة السوبر ماركت', W / 2, y + 26);
  return canvas;
}

// ─── الواجهات العامة ───
export const invoiceFileName = (sale, fmt = 'receipt') =>
  `invoice-${String(sale.invoiceNo || 'sale').replace(/[^a-zA-Z0-9-]/g, '-')}${fmt === 'a4' ? '-a4' : ''}.png`;

export async function renderInvoiceCanvas(db, sale, fmt = 'receipt') {
  return fmt === 'a4' ? renderA4(db, sale) : renderReceipt(db, sale);
}

export function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    try { canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas_empty'))), 'image/png'); }
    catch (e) { reject(e); }
  });
}

export async function renderInvoiceImageBlob(db, sale, fmt = 'receipt') {
  return canvasToBlob(await renderInvoiceCanvas(db, sale, fmt));
}

// مشاركة صورة (أو تنزيلها كاحتياطي): ترجع shared | cancelled | downloaded
export async function shareImageBlob(blob, filename, title, text) {
  const file = (() => { try { return new File([blob], filename, { type: 'image/png' }); } catch { return null; } })();
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title, text }); return 'shared'; }
    catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  if (navigator.share) {
    try { await navigator.share({ title, text }); return 'shared-text'; }
    catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  download(filename, blob, 'image/png');
  return 'downloaded';
}

export async function downloadInvoiceImage(db, sale, fmt = 'receipt') {
  const blob = await renderInvoiceImageBlob(db, sale, fmt);
  download(invoiceFileName(sale, fmt), blob, 'image/png');
  return blob;
}

export async function shareInvoiceImage(db, sale, fmt = 'receipt') {
  const blob = await renderInvoiceImageBlob(db, sale, fmt);
  return shareImageBlob(blob, invoiceFileName(sale, fmt), `فاتورة ${sale.invoiceNo}`, invoiceText(db, sale));
}

// ─── نص الفاتورة (نسخ / واتساب) ───
export function invoiceText(db, sale) {
  const s = db.settings || {};
  const customer = (db.customers || []).find((c) => c.id === sale.customerId);
  const cashier = (db.employees || []).find((e) => e.id === sale.cashierId);
  const included = sale.taxIncluded !== undefined ? sale.taxIncluded : s.taxIncluded;
  const lines = [
    `🧾 ${s.storeName || 'جنة ماركت'} — ${isReturn(sale) ? 'إشعار مرتجع بيع' : 'فاتورة'} ${sale.invoiceNo}`,
    `📅 ${fmtCanvasDateTime(sale.date)}`,
    customer ? `👤 العميل: ${customer.name}` : null,
    cashier ? `🛒 الكاشير: ${cashier.name}` : null,
    '────────────',
    ...(sale.items || []).map((it) => `${it.name} × ${num(it.qty, 2)} = ${money(it.qty * it.price)}`),
    '────────────',
    `المجموع: ${money(sale.subtotal)}`,
    sale.discount > 0 ? `الخصم: - ${money(sale.discount)}` : null,
    included ? `منه ضريبة القيمة المضافة ${s.taxRate}٪: ${money(sale.tax)}` : `ضريبة القيمة المضافة ${s.taxRate}٪: ${money(sale.tax)}`,
    `${isReturn(sale) ? 'قيمة المرتجع' : 'الإجمالي المستحق'}: ${isReturn(sale) ? '-' : ''}${money(sale.total)}`,
    `💳 الدفع: ${sale.payment}${sale.tendered > 0 ? ` · المُسلّم ${money(sale.tendered)} · الباقي ${money(sale.change)}` : ''}`,
    sale.pointsEarned > 0 ? `⭐ نقاط مكتسبة: +${num(sale.pointsEarned, 0)}` : null,
    sale.pointsRedeemed > 0 ? `⭐ نقاط مستبدلة: -${num(sale.pointsRedeemed, 0)}` : null,
    s.receiptMsg ? `\n${s.receiptMsg}` : null,
  ].filter((l) => l !== null && l !== undefined);
  return lines.join('\n');
}

export async function copyInvoiceText(db, sale) {
  const text = invoiceText(db, sale);
  try { await navigator.clipboard.writeText(text); return true; }
  catch { /* احتياطي بمربع نص مؤقت */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

// ─── أرقام واتساب مصرية آمنة ───
export function phoneToWhatsApp(phone) {
  let d = String(phone ?? '')
    .replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))
    .replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))
    .replace(/[^0-9]/g, '');
  if (!d) return null;
  if (d.startsWith('0020')) d = d.slice(2);
  else if (d.startsWith('20') && d.length === 12) { /* دولي مصري كامل */ }
  else if (d.startsWith('0') && d.length === 11) d = `20${d.slice(1)}`;
  else if (d.length === 10 && d.startsWith('1')) d = `20${d}`;
  else if (d.length >= 9 && !d.startsWith('20')) d = d; // رقم دولي كما هو
  if (d.startsWith('20')) return /^201[0-9]{9}$/.test(d) ? d : (d.length === 12 ? d : null);
  return d.length >= 9 && d.length <= 15 ? d : null;
}

export const waLinkForPhone = (phone, text) => {
  const wa = phoneToWhatsApp(phone);
  if (!wa) return null;
  return `https://wa.me/${wa}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};

export function whatsappInvoiceLink(db, sale) {
  const customer = (db.customers || []).find((c) => c.id === sale.customerId);
  if (!customer) return null;
  return waLinkForPhone(customer.phone, invoiceText(db, sale));
}
