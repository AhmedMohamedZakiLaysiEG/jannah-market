import { useMemo, useRef, useState } from 'react';
import { money, num, uid, fmtDate, productAlerts, addDays, todayStr, resolveProductByCode } from '../lib/utils.js';
import { Modal, Empty, Field, ConfirmButton, CameraScanModal, PinPromptModal } from '../components/ui.jsx';
import { hashSecret } from '../lib/crypto.js';
const upgradeManagerPin = (mutate) => (pin) => mutate((d) => { d.settings.managerPinHash = hashSecret(pin); });
import { smartFilter, lastPurchaseCost, weightedAvgCost, findExactProductByName, genUniqueBarcode } from '../lib/smartEntry.js';
import { smartIcon } from '../lib/smart.js';
import { supplierScorecards } from '../lib/science.js';

export default function Purchases({ db, mutate, notify }) {
  const [showForm, setShowForm] = useState(null);
  const [shown, setShown] = useState(120);
  const [detailId, setDetailId] = useState(null);
  const detail = db.purchases.find((p) => p.id === detailId) || null;
  const [payFor, setPayFor] = useState(null);
  const [approveFor, setApproveFor] = useState(null);
  const [payPinGate, setPayPinGate] = useState(false);
  const [payAmt, setPayAmt] = useState('');
  const [retQty, setRetQty] = useState({});
  const [recvQty, setRecvQty] = useState({});
  const openDetail = (po) => { setDetailId(po.id); setRetQty({}); setRecvQty(Object.fromEntries((po.items || []).map((it, i) => [i, String(it.qty)]))); };
  const [openLine, setOpenLine] = useState(null);
  const [scanLine, setScanLine] = useState(null);
  const [newProdFor, setNewProdFor] = useState(null);
  const [newProdF, setNewProdF] = useState({ name: '', barcode: '', cost: '', price: '', qty: '', unit: 'قطعة', categoryId: '' });
  const [supMini, setSupMini] = useState(false);
  const [supMiniF, setSupMiniF] = useState({ name: '', phone: '' });
  const qtyRefs = useRef({});
  const pickRefs = useRef({});

  const lowProducts = db.products.filter((p) => p.active !== false && productAlerts(p).some((a) => a.type === 'low' || a.type === 'out'));
  const totalPayable = db.purchases.filter((p) => p.status === 'مستلم').reduce((a, p) => a + (p.total - p.paid), 0);
  const activeProducts = useMemo(() => db.products.filter((p) => p.active !== false), [db.products]);

  const emptyLine = (p) => ({ productId: p?.id || '', name: p?.name || '', pickQ: p?.name || '', qty: '', cost: p?.cost ?? '', expiry: '' });

  // أحدث الأصناف المشتراة فعلياً — لأزرار «تكرار سريع»
  const recentPurchased = useMemo(() => {
    const seen = new Set(); const out = [];
    const pos = [...db.purchases].filter((p) => p.status === 'مستلم').sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    for (const po of pos) {
      for (const it of (po.items || [])) {
        if (seen.has(it.productId)) continue;
        seen.add(it.productId);
        const prod = db.products.find((p) => p.id === it.productId);
        if (prod && prod.active !== false) out.push(prod);
        if (out.length >= 8) return out;
      }
    }
    return out;
  }, [db.purchases, db.products]);

  const openSuggested = () => {
    const bySup = {};
    lowProducts.forEach((p) => { const k = p.supplierId || ''; (bySup[k] = bySup[k] || []).push(p); });
    const supId = Object.keys(bySup).sort((a, b) => bySup[b].length - bySup[a].length)[0] || '';
    const lines = (bySup[supId] || lowProducts).slice(0, 20).map((p) => ({ productId: p.id, name: p.name, pickQ: p.name, qty: Math.max(1, Math.round(((p.minStock || 5) * 2 - p.stock) || 10)), cost: lastPurchaseCost(db, p.id)?.cost ?? p.cost, expiry: '' }));
    setShowForm({ supplierId: supId, lines: lines.length ? lines : [emptyLine()], notes: 'أمر شراء مقترح تلقائياً من تنبيهات المخزون', paid: '', receiveNow: true });
  };

  const formTotal = (showForm?.lines || []).reduce((a, l) => a + (parseFloat(l.qty) || 0) * (parseFloat(l.cost) || 0), 0);

  const patchLine = (i, patch) => setShowForm((sf) => ({ ...sf, lines: sf.lines.map((l, j) => j === i ? { ...l, ...patch } : l) }));

  // اختيار صنف في بند: يملأ التكلفة من آخر شراء، ويدمج تلقائياً لو الصنف موجود في بند آخر
  const selectProduct = (i, p, presetCost = null) => {
    if (!p || !showForm) return;
    const lines = showForm.lines;
    const dupIdx = lines.findIndex((l, j) => j !== i && l.productId === p.id);
    const last = lastPurchaseCost(db, p.id);
    const costVal = presetCost != null && presetCost !== '' ? presetCost : (last ? last.cost : (p.cost ?? ''));
    if (dupIdx >= 0) {
      const addQty = parseFloat(lines[i].qty) || 0;
      const mergedQty = Math.round((((parseFloat(lines[dupIdx].qty) || 0) + addQty)) * 100) / 100;
      setShowForm((sf) => ({
        ...sf,
        lines: sf.lines.map((l, j) => j === dupIdx ? { ...l, qty: mergedQty > 0 ? String(mergedQty) : l.qty } : l).filter((_, j) => j !== i),
      }));
      notify(`«${p.name}» موجود أصلاً في بند آخر — دُمجت الكمية فيه بدل التكرار`);
      setOpenLine(null);
      setTimeout(() => qtyRefs.current[dupIdx]?.focus(), 80);
      return;
    }
    patchLine(i, { productId: p.id, name: p.name, pickQ: p.name, cost: costVal });
    setOpenLine(null);
    setTimeout(() => qtyRefs.current[i]?.focus(), 60);
  };

  const pickerResults = (line) => {
    const q = String(line.pickQ || '').trim();
    if (!q) return recentPurchased.slice(0, 6);
    return smartFilter(activeProducts, q, (p) => `${p.name} ${p.brand || ''} ${p.barcode || ''} ${p.sku || ''}`).slice(0, 8);
  };

  const addRecentLine = (p) => {
    const dupIdx = showForm.lines.findIndex((l) => l.productId === p.id);
    if (dupIdx >= 0) {
      const cur = parseFloat(showForm.lines[dupIdx].qty) || 0;
      patchLine(dupIdx, { qty: String(Math.round((cur + 1) * 100) / 100) });
      notify(`«${p.name}» موجود بالفعل — زادت كميته ١ في البند رقم ${dupIdx + 1}`);
      setTimeout(() => qtyRefs.current[dupIdx]?.focus(), 60);
      return;
    }
    const last = lastPurchaseCost(db, p.id);
    setShowForm((sf) => ({ ...sf, lines: [...sf.lines, { productId: p.id, name: p.name, pickQ: p.name, qty: '1', cost: last ? last.cost : (p.cost ?? ''), expiry: '' }] }));
  };

  const saveNewProductLine = () => {
    const i = newProdFor;
    const name = newProdF.name.trim();
    if (name.length < 2) return notify('اكتب اسم الصنف (حرفين على الأقل)', 'err');
    const price = parseFloat(newProdF.price);
    if (!(price > 0)) return notify('اكتب سعر بيع صحيح أكبر من صفر', 'err');
    const cost = parseFloat(newProdF.cost) || 0;
    if (cost < 0) return notify('سعر الشراء لا يمكن أن يكون سالباً', 'err');
    const barcode = String(newProdF.barcode || '').trim();
    if (barcode && db.products.some((x) => x.barcode === barcode)) return notify('هذا الباركود مسجل لصنف آخر بالفعل', 'err');
    const exact = findExactProductByName(db.products, name);
    if (exact) { setNewProdFor(null); selectProduct(i, exact); return notify(`الصنف «${exact.name}» موجود أصلاً — اخترته لك في البند بدل إنشاء مكرر`, 'err'); }
    const p = {
      id: uid('p'), name, barcode: barcode || genUniqueBarcode(db.products), sku: '',
      categoryId: newProdF.categoryId || '', brand: '', unit: newProdF.unit || 'قطعة',
      cost, price, wholesale: cost > 0 && price > cost ? Math.min(Math.round(cost * 1.08 * 100) / 100, price) : 0,
      stock: 0, minStock: 5, expiry: '', supplierId: '', icon: smartIcon(name), active: true,
    };
    mutate((d) => { d.products.push(p); });
    setNewProdFor(null);
    notify(`تم إنشاء الصنف «${name}» واختياره في البند ✅ — أكمل الكمية ثم احفظ الأمر`);
    // الاختيار مباشرة على الكائن الجديد (الـdb لم تُحدّث بعد)
    setShowForm((sf) => ({ ...sf, lines: sf.lines.map((l, j) => j === i ? { ...l, productId: p.id, name: p.name, pickQ: p.name, cost: cost || l.cost } : l) }));
    setTimeout(() => qtyRefs.current[i]?.focus(), 80);
  };

  const saveSupMini = () => {
    const name = supMiniF.name.trim();
    if (name.length < 2) return notify('اكتب اسم المورد', 'err');
    const id = uid('sup');
    mutate((d) => { d.suppliers.push({ id, name, phone: supMiniF.phone.trim(), company: '', address: '', email: '', balance: 0, active: true, notes: '' }); });
    notify(`تمت إضافة المورد «${name}» واختياره ✅`);
    setShowForm((sf) => ({ ...sf, supplierId: id }));
    setSupMini(false); setSupMiniF({ name: '', phone: '' });
  };

  const savePO = () => {
    const rawLines = showForm.lines.filter((l) => l.productId && parseFloat(l.qty) > 0);
    if (!showForm.supplierId) return notify('اختر المورد', 'err');
    if (!rawLines.length) return notify('أضف صنفاً واحداً على الأقل', 'err');
    // دمج أي تكرار متبقٍ (أمان إضافي) بمتوسط مرجّح للتكلفة
    const byId = new Map();
    for (const l of rawLines) {
      const q = parseFloat(l.qty), c = parseFloat(l.cost) || 0;
      if (byId.has(l.productId)) {
        const ex = byId.get(l.productId);
        const merged = { ...ex, cost: weightedAvgCost(ex.qty, ex.cost, q, c), qty: Math.round((ex.qty + q) * 100) / 100 };
        byId.set(l.productId, merged);
      } else byId.set(l.productId, { ...l, qty: q, cost: c });
    }
    const lines = [...byId.values()];
    if (lines.some((l) => !(parseFloat(l.cost) > 0))) return notify('أدخل تكلفة وحدة صحيحة أكبر من صفر لكل بند', 'err');
    const total = Math.round(lines.reduce((a, l) => a + parseFloat(l.qty) * parseFloat(l.cost), 0) * 100) / 100;
    const paid = Math.min(Math.max(0, parseFloat(showForm.paid) || 0), total);
    const apprThresh = Number(db.settings.poApprovalThreshold) || 0;
    const needsApproval = !!db.settings.requirePoApproval && !(apprThresh > 0 && total <= apprThresh);
    if (showForm.receiveNow && !needsApproval) {
      const missing = lines.filter((l) => !db.products.some((p) => p.id === l.productId));
      if (missing.length) return notify(`لا يمكن الاستلام — أصناف غير موجودة بالمخزون: ${missing.map((l) => l.name).join('، ')}`, 'err');
    }
    const po = {
      id: uid('po'), poNo: `PO-${db.settings.purchaseSeq}`, date: new Date().toISOString(),
      supplierId: showForm.supplierId, status: showForm.receiveNow && !needsApproval ? 'مستلم' : needsApproval ? 'بانتظار الاعتماد' : 'قيد الانتظار',
      paid: showForm.receiveNow && !needsApproval ? paid : 0, total, notes: showForm.notes || '',
      approvedBy: !needsApproval && db.settings.requirePoApproval && apprThresh > 0 ? 'اعتماد تلقائي — تحت حد القيمة 👨‍💼' : '',
      items: lines.map((l) => ({ productId: l.productId, name: l.name, qty: parseFloat(l.qty), cost: parseFloat(l.cost) || 0, expiry: l.expiry || '', returnedQty: 0 })),
    };
    mutate((d) => {
      d.settings.purchaseSeq += 1;
      d.purchases.push(po);
      if (po.status === 'مستلم') receiveInto(d, po, paid);
    });
    notify(needsApproval ? `تم إنشاء ${po.poNo} — بانتظار اعتماد المدير 👨‍💼` : showForm.receiveNow ? `تم استلام ${po.poNo} وتحديث المخزون 📥` : `تم إنشاء ${po.poNo} بانتظار التوصيل`);
    setShowForm(null);
  };

  const receiveInto = (d, po, paidNow = 0) => {
    if (!po.receivedAt) po.receivedAt = new Date().toISOString(); // زمن الاستلام الفعلي — أساس قياس أداء المورّد
    po.items.forEach((it) => {
      const p = d.products.find((x) => x.id === it.productId);
      if (p) {
        const oldStock = Number(p.stock) || 0;
        const oldCost = Number(p.cost) || 0;
        p.stock = Math.round((p.stock + it.qty) * 100) / 100;
        if (it.cost > 0) p.cost = weightedAvgCost(oldStock, oldCost, it.qty, it.cost);
        if (it.expiry) p.expiry = it.expiry;
        d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'IN', qty: it.qty, reason: `استلام ${po.poNo}`, balanceAfter: p.stock });
      }
    });
    const sup = d.suppliers.find((x) => x.id === po.supplierId);
    if (sup) sup.balance = Math.round(((sup.balance || 0) + (po.total - paidNow)) * 100) / 100;
    if (paidNow > 0) d.cashPayments.push({ id: uid('pay'), date: new Date().toISOString(), partyType: 'supplier', partyId: po.supplierId, amount: paidNow, method: 'من الخزنة', notes: `دفعة عند استلام ${po.poNo}` });
  };

  // استلام بكميات فعلية قابلة للتعديل (مطابقة ثلاثية: أمر الشراء ← فاتورة المورد ← العدّ الفعلي)
  // أي نقص توريد يُوثَّق على الأمر ويُعدَّل إجمالي المستحق للمورد بقيمة المستلم فقط.
  const approvePO = (po, forcePin = false) => {
    if (forcePin !== true && db.settings.managerPinHash) { setApproveFor(po); return; }
    mutate((d) => {
      const x = d.purchases.find((p) => p.id === po.id);
      if (!x || x.status !== 'بانتظار الاعتماد') return;
      x.status = 'قيد الانتظار';
      x.approvedAt = new Date().toISOString();
      x.approvedBy = forcePin === true ? 'اعتماد مدير برقم سري 👨‍💼' : 'اعتماد مدير 👨‍💼';
    });
    notify(`تم اعتماد ${po.poNo} — جاهز للاستلام 👨‍💼`);
  };

  const receivePO = (po, recvMap) => {
    const lines = po.items.map((it, i) => {
      const raw = recvMap && recvMap[i] !== undefined && recvMap[i] !== '' ? parseFloat(recvMap[i]) : it.qty;
      return { ...it, qty: Math.max(0, Math.round((Number.isFinite(raw) ? raw : it.qty) * 100) / 100) };
    });
    const overIdx = lines.findIndex((l, i) => l.qty > po.items[i].qty + 1e-9);
    if (overIdx >= 0) return notify(`المستلم من «${lines[overIdx].name}» أكبر من المطلوب — صحّح الكمية (الزيادة تُسجَّل بأمر شراء منفصل)`, 'err');
    const missing = lines.filter((it) => !db.products.some((p) => p.id === it.productId));
    if (missing.length) return notify(`لا يمكن الاستلام — أصناف محذوفة من المخزون: ${missing.map((m) => m.name).join('، ')}`, 'err');
    const recvTotal = Math.round(lines.reduce((a, l) => a + l.qty * l.cost, 0) * 100) / 100;
    const hasVar = lines.some((l, i) => Math.abs(l.qty - po.items[i].qty) > 1e-9);
    mutate((d) => {
      const x = d.purchases.find((p) => p.id === po.id); if (!x) return;
      x.status = 'مستلم';
      x.receivedItems = lines;
      if (hasVar) {
        x.orderedTotal = x.total; x.total = recvTotal;
        x.notes = [x.notes, `استُلمت كميات مختلفة عن المطلوب (الطلب ${po.total} ← المستلم ${recvTotal}) — طالِب المورد بالفرق`].filter(Boolean).join(' · ');
      }
      receiveInto(d, { ...x, items: lines }, 0);
    });
    notify(hasVar ? `تم استلام ${po.poNo} بالكميات الفعلية ووُثّق فرق التوريد على الأمر 📥` : `تم استلام ${po.poNo} وإضافة البضاعة للمخزون ✅`);
    setDetailId(null);
  };

  const payPO = (force = false) => {
    const amt = parseFloat(payAmt);
    if (!amt || amt <= 0) return notify('أدخل مبلغاً صحيحاً', 'err');
    if (force !== true && db.settings.managerPinHash && amt > (Number(db.settings.sensitiveReturnValue) || 5000)) { setPayPinGate(true); return; }
    mutate((d) => {
      const po = d.purchases.find((p) => p.id === payFor.id); if (!po) return;
      const real = Math.max(0, Math.min(amt, po.total - po.paid));
      if (real <= 0) return;
      po.paid = Math.round((po.paid + real) * 100) / 100;
      const sup = d.suppliers.find((x) => x.id === po.supplierId);
      if (sup) sup.balance = Math.round(((sup.balance || 0) - real) * 100) / 100;
      d.cashPayments.push({ id: uid('pay'), date: new Date().toISOString(), partyType: 'supplier', partyId: po.supplierId, amount: real, method: 'من الخزنة', notes: `سداد ${po.poNo}` });
    });
    notify('تم السداد ✅'); setPayFor(null); setPayAmt('');
  };

  const returnItem = (po, idx) => {
    const qty = parseFloat(retQty[idx]) || 0;
    const it = po.items[idx];
    const remaining = it.qty - (it.returnedQty || 0);
    if (qty <= 0 || qty > remaining) return notify(`كمية الإرجاع يجب أن تكون بين 0 و ${num(remaining, 1)}`, 'err');
    const prod = db.products.find((pr) => pr.id === it.productId);
    if (prod && qty > prod.stock) return notify(`لا يمكن إرجاع ${num(qty, 1)} — المتوفر بالمخزون ${num(prod.stock, 1)} فقط (الباقي بيعته)`, 'err');
    mutate((d) => {
      const x = d.purchases.find((p) => p.id === po.id); const item = x.items[idx];
      item.returnedQty = (item.returnedQty || 0) + qty;
      const p = d.products.find((pr) => pr.id === item.productId);
      if (p) { p.stock = Math.round((p.stock - qty) * 100) / 100; d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'ADJUST', qty: -qty, reason: `مرتجع شراء ${x.poNo}`, balanceAfter: p.stock }); }
      const sup = d.suppliers.find((s2) => s2.id === x.supplierId);
      const val = Math.round(qty * item.cost * 100) / 100;
      if (sup) sup.balance = Math.round(((sup.balance || 0) - val) * 100) / 100;
      x.total = Math.round((x.total - val) * 100) / 100;
      if (x.paid > x.total) x.paid = x.total;
    });
    notify('تم إرجاع الصنف للمورد ✅'); setRetQty({});
  };

  const sorted = useMemo(() => [...db.purchases].sort((a, b) => b.date.localeCompare(a.date)), [db.purchases]);
  const supName = (id) => db.suppliers.find((s) => s.id === id)?.name || '—';
  const scorecards = useMemo(() => supplierScorecards(db), [db]);

  return (
    <div>
      <div className="grid g3 stagger" style={{ marginBottom: 16 }}>
        <div className="stat riseIn"><div className="lbl">إجمالي أوامر الشراء</div><div className="val">{num(db.purchases.length, 0)}</div><div className="hint">بانتظار الاستلام: {db.purchases.filter((p) => p.status === 'قيد الانتظار').length}</div></div>
        <div className="stat gold riseIn"><div className="lbl">المتبقي للموردين (مستلم ولم يُسدد)</div><div className="val">{money(totalPayable)}</div><div className="big-ic">🚚</div></div>
        <div className="stat red riseIn"><div className="lbl">أصناف تحتاج إعادة طلب</div><div className="val">{num(lowProducts.length, 0)}</div><div className="hint">منخفضة أو نافدة بالمتجر</div></div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🏅 بطاقة أداء المورّدين — التوريد الفعلي والاستيفاء</h3>
        <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 0, lineHeight: 1.9 }}>
          متوسط زمن التوريد الفعلي يُقاس من تاريخ الأمر حتى الاستلام الفعلي المسجّل، ونسبة الاستيفاء = الكميات المستلمة ÷ المطلوبة بالأوامر المستلمة — المورّد المتأخر أو الناقص المتكرر يستحق التفاوض أو الاستبدال.
        </p>
        <div className="tbl-wrap" style={{ maxHeight: 300, overflowY: 'auto' }}>
          <table>
            <thead><tr><th>المورد</th><th>أوامر</th><th>مستلمة</th><th>بانتظار</th><th>متوسط التوريد الفعلي</th><th>نسبة الاستيفاء</th><th>إجمالي المشتريات</th></tr></thead>
            <tbody>
              {scorecards.map((s, i) => (
                <tr key={s.supplierId} style={{ animation: `riseIn .4s var(--ease-out) ${0.04 * i}s backwards` }}>
                  <td><b>{s.name}</b></td><td>{num(s.orders, 0)}</td><td>{num(s.received, 0)}</td><td>{s.pending ? <span className="badge gold">{num(s.pending, 0)}</span> : num(0, 0)}</td>
                  <td>{s.avgLeadDays == null ? '—' : `${num(s.avgLeadDays, 1)} يوم`}</td>
                  <td>{s.fillRate == null ? '—' : <span className={`badge ${s.fillRate >= 98 ? 'ok' : s.fillRate >= 90 ? 'warn' : 'red'}`}>{num(s.fillRate, 1)}٪</span>}</td>
                  <td>{money(s.total)}</td>
                </tr>
              ))}
              {scorecards.length === 0 && <tr><td colSpan={7}><Empty text="لا موردين بعد — ستظهر بطاقات أدائهم مع أول أوامر شراء" /></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <button type="button" className="btn" onClick={() => setShowForm({ supplierId: db.suppliers[0]?.id || '', lines: [emptyLine()], notes: '', paid: '', receiveNow: true })}>➕ أمر شراء جديد</button>
          <button type="button" className="btn gold" disabled={!lowProducts.length} onClick={openSuggested}>🤖 اقتراح شراء تلقائي ({lowProducts.length})</button>
        </div>
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>رقم الأمر</th><th>التاريخ</th><th>المورد</th><th>الأصناف</th><th>الإجمالي</th><th>المسدد</th><th>المتبقي</th><th>الحالة</th><th>إجراءات</th></tr></thead>
            <tbody>
              {sorted.slice(0, shown).map((po) => (
                <tr key={po.id}>
                  <td><b>{po.poNo}</b></td><td>{fmtDate(po.date)}</td><td>{supName(po.supplierId)}</td>
                  <td>{po.items.length} صنف</td><td><b>{money(po.total)}</b></td><td>{money(po.paid)}</td>
                  <td>{po.total - po.paid > 0 ? <span className="badge warn">{money(po.total - po.paid)}</span> : <span className="badge ok">خالص ✓</span>}</td>
                  <td><span className={`badge ${po.status === 'مستلم' ? 'ok' : 'gold'}`}>{po.status}</span></td>
                  <td>
                    <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                      <button type="button" className="btn ghost sm" onClick={() => openDetail(po)}>👁️ تفاصيل</button>
                      {po.status === 'بانتظار الاعتماد' && <button type="button" className="btn gold sm" onClick={() => approvePO(po)}>👨‍💼 اعتماد</button>}
                      {po.status === 'قيد الانتظار' && <button type="button" className="btn sm" onClick={() => receivePO(po)}>📥 استلام</button>}
                      {po.status === 'مستلم' && po.total > po.paid && <button type="button" className="btn gold sm" onClick={() => { setPayFor(po); setPayAmt(String(po.total - po.paid)); }}>💸 سداد</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {sorted.length > shown && <tr><td colSpan={9}><button type="button" className="btn ghost block" onClick={() => setShown((v) => v + 120)}>عرض المزيد — باقي {sorted.length - shown} أمر</button></td></tr>}
              {sorted.length === 0 && <tr><td colSpan={9}><Empty icon="🚚" text="لا أوامر شراء بعد — أنشئ أول أمر من زر «أمر شراء جديد»" /></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {showForm && (
        <Modal title="➕ أمر شراء / استلام بضاعة" sub="ابحث بالاسم أو الباركود أو امسح الكاميرا — التكلفة تُملأ من آخر شراء، وأي صنف جديد يُنشأ هنا مباشرة" onClose={() => setShowForm(null)} wide>
          <div className="form-grid">
            <Field label="المورد *">
              <div className="row" style={{ gap: 6, flexWrap: 'nowrap', alignItems: 'stretch' }}>
                <select className="select" style={{ flex: 1 }} value={showForm.supplierId} onChange={(e) => setShowForm({ ...showForm, supplierId: e.target.value })}><option value="">— اختر المورد —</option>{db.suppliers.filter((s) => s.active !== false).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                <button type="button" className="btn gold sm" onClick={() => setSupMini(true)}>➕ جديد</button>
              </div>
            </Field>
            <Field label="ملاحظات"><input className="input" value={showForm.notes} onChange={(e) => setShowForm({ ...showForm, notes: e.target.value })} placeholder="ملاحظات" /></Field>
            <Field label="مدفوع مقدماً عند الاستلام (ج.م)"><input className="input" type="number" value={showForm.paid} onChange={(e) => setShowForm({ ...showForm, paid: e.target.value })} /></Field>
            <Field label="حالة الأمر"><select className="select" disabled={!!db.settings.requirePoApproval} value={showForm.receiveNow ? '1' : '0'} onChange={(e) => setShowForm({ ...showForm, receiveNow: e.target.value === '1' })}><option value="1">{db.settings.requirePoApproval ? `استلام فوري (يخضع لحد الاعتماد ${Number(db.settings.poApprovalThreshold) > 0 ? money(Number(db.settings.poApprovalThreshold)) : ''})` : 'استلام فوري (يحدّث المخزون)'}</option><option value="0">طلب معلّق (بانتظار الوصول)</option></select></Field>
          </div>

          {recentPurchased.length > 0 && (
            <div style={{ margin: '4px 0 10px' }}>
              <span style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 700 }}>🔁 تكرار سريع — آخر ما اشتريته:</span>
              <div className="chips" style={{ marginTop: 5 }}>
                {recentPurchased.map((p) => (
                  <button key={p.id} type="button" onClick={() => addRecentLine(p)}>{p.icon || '📦'} {p.name}</button>
                ))}
              </div>
            </div>
          )}

          <div className="tbl-wrap po-lines-wrap">
          <table className="stack-table">
            <thead><tr><th>الصنف (ابحث / امسح / جديد)</th><th style={{ width: 100 }}>الكمية</th><th style={{ width: 120 }}>تكلفة الوحدة</th><th style={{ width: 180 }}>تاريخ انتهاء (اختياري)</th><th>الإجمالي</th><th></th></tr></thead>
            <tbody>
              {showForm.lines.map((l, i) => {
                const results = openLine === i ? pickerResults(l) : [];
                const last = l.productId ? lastPurchaseCost(db, l.productId) : null;
                const prod = l.productId ? db.products.find((p) => p.id === l.productId) : null;
                return (
                  <tr key={i}>
                    <td>
                      <div className="pick-wrap">
                        <input
                          ref={(el) => { pickRefs.current[i] = el; }}
                          className="input"
                          value={l.pickQ}
                          placeholder="🔍 اكتب اسم الصنف أو الباركود..."
                          autoComplete="off"
                          onFocus={() => setOpenLine(i)}
                          onChange={(e) => { setOpenLine(i); patchLine(i, { pickQ: e.target.value, productId: '', name: '', cost: '' }); }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { e.preventDefault(); if (results[0]) selectProduct(i, results[0]); }
                            if (e.key === 'Escape') setOpenLine(null);
                          }}
                        />
                        {openLine === i && (
                          <div className="pick-list">
                            {results.length === 0 && <div className="pick-empty">لا نتائج — جرّب كلمة أخرى أو أنشئ صنفاً جديداً بالأسفل</div>}
                            {results.map((p) => (
                              <button key={p.id} type="button" className="pick-item" onMouseDown={(e) => { e.preventDefault(); selectProduct(i, p); }}>
                                <span>{p.icon || '📦'} <b>{p.name}</b>{p.brand ? <span style={{ color: 'var(--muted)', fontSize: 11.5 }}> · {p.brand}</span> : ''}</span>
                                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>مخزون {num(p.stock, 1)} · شراء {money(p.cost)}{lastPurchaseCost(db, p.id) ? ` · آخر ${money(lastPurchaseCost(db, p.id).cost)}` : ''}</span>
                              </button>
                            ))}
                            <div className="pick-actions">
                              <button type="button" className="btn ghost sm" onMouseDown={(e) => { e.preventDefault(); setScanLine(i); }}>📷 مسح بالكاميرا</button>
                              <button type="button" className="btn gold sm" onMouseDown={(e) => { e.preventDefault(); setNewProdFor(i); setNewProdF({ name: String(l.pickQ || '').trim(), barcode: '', cost: '', price: '', qty: l.qty || '', unit: 'قطعة', categoryId: '' }); }}>➕ صنف جديد</button>
                            </div>
                          </div>
                        )}
                      </div>
                      {prod && last && <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>آخر شراء: {money(last.cost)} ({last.poNo || '—'} · {last.date ? fmtDate(last.date) : '—'})</div>}
                    </td>
                    <td><input ref={(el) => { qtyRefs.current[i] = el; }} className="input" type="number" step="0.25" value={l.qty} onChange={(e) => patchLine(i, { qty: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const ni = i + 1; if (showForm.lines[ni]) setTimeout(() => pickRefs.current[ni]?.focus(), 40); else setShowForm((sf) => ({ ...sf, lines: [...sf.lines, emptyLine()] })); } }} /></td>
                    <td><input className="input" type="number" step="0.01" value={l.cost} onChange={(e) => patchLine(i, { cost: e.target.value })} /></td>
                    <td>
                      <input className="input" type="date" value={l.expiry} onChange={(e) => patchLine(i, { expiry: e.target.value })} />
                      <div className="chips" style={{ marginTop: 4, gap: 4 }}>
                        <button type="button" className="btn ghost sm pick-chip" onClick={() => patchLine(i, { expiry: addDays(todayStr(), 90) })}>+٣ شهور</button>
                        <button type="button" className="btn ghost sm pick-chip" onClick={() => patchLine(i, { expiry: addDays(todayStr(), 180) })}>+٦ شهور</button>
                        <button type="button" className="btn ghost sm pick-chip" onClick={() => patchLine(i, { expiry: addDays(todayStr(), 365) })}>+سنة</button>
                        {l.expiry && <button type="button" className="btn ghost sm pick-chip" onClick={() => patchLine(i, { expiry: '' })}>مسح</button>}
                      </div>
                    </td>
                    <td><b>{money((parseFloat(l.qty) || 0) * (parseFloat(l.cost) || 0))}</b></td>
                    <td><button type="button" className="btn danger sm" onClick={() => setShowForm({ ...showForm, lines: showForm.lines.filter((_, j) => j !== i) })}>🗑</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <button type="button" className="btn ghost sm" style={{ margin: '10px 0' }} onClick={() => setShowForm({ ...showForm, lines: [...showForm.lines, emptyLine()] })}>➕ إضافة بند</button>
          <div className="spread" style={{ fontWeight: 900, fontSize: 17 }}>
            <span>إجمالي الأمر: {money(formTotal)}</span>
            <span className="row">
              <button type="button" className="btn ghost" onClick={() => setShowForm(null)}>إلغاء</button>
              <button type="button" className="btn" onClick={savePO}>💾 حفظ {showForm.receiveNow ? 'واستلام البضاعة' : 'أمر الشراء'}</button>
            </span>
          </div>
        </Modal>
      )}

      {scanLine !== null && (
        <CameraScanModal
          title="📷 مسح باركود الصنف للبند"
          sub="وجّه الكاميرا نحو باركود الصنف — سيمتلئ البند فوراً، أو افتح إنشاء صنف جديد لو غير مسجل"
          onClose={() => setScanLine(null)}
          onCode={(raw) => {
            const p = resolveProductByCode(raw, db.products);
            setScanLine(null);
            if (p) { selectProduct(scanLine, p); notify(`تم مسح: ${p.name} ✅`); }
            else { setNewProdFor(scanLine); setNewProdF({ name: '', barcode: String(raw || '').trim(), cost: '', price: '', qty: '', unit: 'قطعة', categoryId: '' }); notify('الباركود غير مسجل — أكمل بيانات الصنف الجديد', 'err'); }
          }}
        />
      )}

      {newProdFor !== null && (
        <Modal title="➕ صنف جديد داخل أمر الشراء" sub="سيُنشأ في المخزون ويُختار في البند الحالي مباشرة" onClose={() => setNewProdFor(null)}>
          <div className="form-grid">
            <Field label="اسم الصنف *"><input className="input" autoFocus value={newProdF.name} onChange={(e) => setNewProdF({ ...newProdF, name: e.target.value })} placeholder="اسم الصنف" /></Field>
            <Field label="الباركود"><input className="input" value={newProdF.barcode} onChange={(e) => setNewProdF({ ...newProdF, barcode: e.target.value })} placeholder="اتركه فارغاً ليتولد تلقائياً" /></Field>
            <Field label="سعر الشراء (تكلفة البند)"><input className="input" type="number" min="0" step="0.01" value={newProdF.cost} onChange={(e) => setNewProdF({ ...newProdF, cost: e.target.value })} /></Field>
            <Field label="سعر البيع *"><input className="input" type="number" min="0" step="0.01" value={newProdF.price} onChange={(e) => setNewProdF({ ...newProdF, price: e.target.value })} /></Field>
            <Field label="الوحدة"><select className="select" value={newProdF.unit} onChange={(e) => setNewProdF({ ...newProdF, unit: e.target.value })}>{['قطعة', 'علبة', 'كيس', 'زجاجة', 'كانز', 'كجم', 'لتر', 'طبق', 'ربطة', 'برطمان'].map((u) => <option key={u}>{u}</option>)}</select></Field>
            <Field label="التصنيف"><select className="select" value={newProdF.categoryId} onChange={(e) => setNewProdF({ ...newProdF, categoryId: e.target.value })}><option value="">— بدون تصنيف —</option>{db.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}</select></Field>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            <button type="button" className="btn ghost" onClick={() => setNewProdFor(null)}>إلغاء</button>
            <button type="button" className="btn" onClick={saveNewProductLine}>➕ إنشاء واختيار في البند</button>
          </div>
        </Modal>
      )}

      {supMini && (
        <Modal title="➕ مورد جديد سريع" sub="سيظهر في قائمة موردي الأمر فوراً" onClose={() => setSupMini(false)}>
          <div className="form-grid">
            <Field label="اسم المورد *"><input className="input" autoFocus value={supMiniF.name} onChange={(e) => setSupMiniF({ ...supMiniF, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') saveSupMini(); }} /></Field>
            <Field label="الموبايل"><input className="input" value={supMiniF.phone} onChange={(e) => setSupMiniF({ ...supMiniF, phone: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') saveSupMini(); }} /></Field>
          </div>
          <button type="button" className="btn block" style={{ marginTop: 10 }} onClick={saveSupMini}>➕ إضافة واختيار</button>
        </Modal>
      )}

      {detail && (
        <Modal title={`${detail.poNo} — ${supName(detail.supplierId)}`} sub={`${fmtDate(detail.date)} · الحالة: ${detail.status}${detail.notes ? ` · ${detail.notes}` : ''}`} onClose={() => setDetailId(null)} wide>
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>الصنف</th><th>الكمية</th><th>التكلفة</th><th>الإجمالي</th>{detail.status === 'مستلم' && <th>مرتجع شراء</th>}</tr></thead>
              <tbody>
                {detail.items.map((it, i) => (
                  <tr key={i}>
                    <td><b>{it.name}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>مرتجع سابقاً: {num(it.returnedQty || 0, 1)} · الصلاحية: {it.expiry || '—'}</span></td>
                    <td>{detail.status === 'قيد الانتظار' ? (
                      <span className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                        <input className="input" style={{ width: 84 }} type="number" step="0.25" min="0" value={recvQty[i] ?? String(it.qty)} onChange={(e) => setRecvQty({ ...recvQty, [i]: e.target.value })} aria-label={`المستلم فعلياً من ${it.name}`} />
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>/ {num(it.qty, 1)}</span>
                      </span>
                    ) : detail.receivedItems?.[i] ? <span>{num(detail.receivedItems[i].qty, 1)} <span style={{ fontSize: 12, color: 'var(--muted)' }}>(وصل فعلياً من {num(it.qty, 1)})</span></span> : num(it.qty, 1)}</td><td>{money(it.cost)}</td><td><b>{money(it.qty * it.cost)}</b></td>
                    {detail.status === 'مستلم' && (
                      <td>
                        <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                          <input className="input" style={{ width: 80 }} type="number" step="0.25" placeholder={String(it.qty - (it.returnedQty || 0))} value={retQty[i] || ''} onChange={(e) => setRetQty({ ...retQty, [i]: e.target.value })} />
                          <button type="button" className="btn danger sm" onClick={() => returnItem(detail, i)}>إرجاع</button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {detail.status === 'قيد الانتظار' && <div className="alertbox warn" style={{ marginTop: 10 }}>📥 عدّل «المستلم فعلياً» عند أي نقص توريد قبل التأكيد — سيُوثَّق الفرق على الأمر ويُحاسَب المورد على المستلم فقط (مطابقة ثلاثية).</div>}
          <div className="spread" style={{ marginTop: 12, fontWeight: 800 }}>
            <span>الإجمالي: {money(detail.total)} · المسدد: {money(detail.paid)} · المتبقي: {money(detail.total - detail.paid)}</span>
            <span className="row">
              {detail.status === 'قيد الانتظار' && <button type="button" className="btn" onClick={() => receivePO(detail, recvQty)}>📥 تأكيد الاستلام بالكميات الفعلية</button>}
              <button type="button" className="btn ghost" onClick={() => setDetailId(null)}>إغلاق</button>
            </span>
          </div>
        </Modal>
      )}

      {payFor && (
        <Modal title={`سداد ${payFor.poNo}`} sub={`المورد: ${supName(payFor.supplierId)} · المتبقي: ${money(payFor.total - payFor.paid)}`} onClose={() => setPayFor(null)}>
          <Field label="المبلغ المدفوع من الخزنة (ج.م)"><input className="input" type="number" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} autoFocus /></Field>
          <button type="button" className="btn block" onClick={payPO}>💸 تأكيد السداد</button>
        </Modal>
      )}
      {approveFor && <PinPromptModal hash={db.settings.managerPinHash} title="👨‍💼 اعتماد المدير — أمر شراء" sub={`اعتماد أمر الشراء ${approveFor.poNo} بقيمة ${money(approveFor.total)} يتطلب رقم المدير السري.`} onClose={() => setApproveFor(null)} onUpgrade={upgradeManagerPin(mutate)} onSuccess={() => { const po = approveFor; setApproveFor(null); approvePO(po, true); }} />}
      {payPinGate && payFor && <PinPromptModal hash={db.settings.managerPinHash} title="👨‍💼 اعتماد المدير — سداد كبير" sub={`هذا السداد يتجاوز حد الاعتماد (${money(Number(db.settings.sensitiveReturnValue) || 5000)}) — أدخل رقم المدير للتنفيذ.`} onClose={() => setPayPinGate(false)} onUpgrade={upgradeManagerPin(mutate)} onSuccess={() => { setPayPinGate(false); payPO(true); }} />}
    </div>
  );
}
