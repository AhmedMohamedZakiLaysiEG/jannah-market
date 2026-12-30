import { useMemo, useRef, useState } from 'react';
import { money, num, uid, fmtDate, productAlerts, exportCSV, parseCSVProducts, daysUntil, todayStr, addDays } from '../lib/utils.js';
import { pricingSuggestions, productCard } from '../lib/science.js';
import { Modal, Empty, ConfirmButton, Field, Barcode, CameraScanModal, SmartEntry, LiveScanModal, compressImageToBase64 } from '../components/ui.jsx';
import { parseCloudActions, matchProductByName, normalizeArabic } from '../lib/assistant.js';
import { SYNC_API_URL } from '../lib/sync.js';
import { parseSmartProduct, parseScanPayload, smartIcon, suggestCategoryName } from '../lib/smart.js';
import { smartFilter, findSimilarProducts, findExactProductByName, parseQuickList, genUniqueBarcode } from '../lib/smartEntry.js';
import { searchCatalog, CATALOG, CATALOG_CATEGORIES, normalizeCatalogText, catalogByBarcode } from '../lib/catalog.js';

const UNITS = ['قطعة', 'علبة', 'كيس', 'زجاجة', 'كانز', 'كجم', 'لتر', 'طبق', 'ربطة', 'برطمان'];
const ICONS = ['📦', '🥛', '🧀', '🍚', '🫒', '🥤', '🍫', '🧹', '🧴', '🥦', '🍅', '🥩', '🍗', '🥖', '🥚', '🍯', '☕', '🍵', '🧼', '🥔'];

const emptyForm = (cats) => ({ name: '', barcode: '', sku: '', categoryId: cats[0]?.id || '', brand: '', unit: 'قطعة', cost: '', price: '', wholesale: '', stock: '', minStock: 5, expiry: '', supplierId: '', icon: '📦', active: true, promoPrice: '', promoFrom: '', promoTo: '' });

export default function Products({ db, mutate, notify, printDoc }) {
  const [tab, setTab] = useState('products');
  const [cardFor, setCardFor] = useState(null);
  const card360 = useMemo(() => (cardFor ? productCard(db, cardFor) : null), [db, cardFor]);
  const pricing = useMemo(() => pricingSuggestions(db), [db]);
  const applyPricing = (s) => mutate((d) => {
    const pr = d.products.find((x) => x.id === s.productId);
    if (!pr) return;
    if (s.type === 'raise') pr.price = s.suggested;
    else { pr.promoPrice = s.suggested; pr.promoFrom = todayStr(); pr.promoTo = addDays(todayStr(), 14); }
  });
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(120);
  const [catF, setCatF] = useState('all');
  const [statusF, setStatusF] = useState('all');
  const [form, setForm] = useState(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catScan, setCatScan] = useState(false);
  const [catUsage, setCatUsage] = useState(() => { try { return JSON.parse(localStorage.getItem('jannah-catalog-usage-v1') || '{}'); } catch { return {}; } });
  const [catQ, setCatQ] = useState('');
  const [catFilter, setCatFilter] = useState('الكل');
  const [catShown, setCatShown] = useState(60);
  const [labelOpen, setLabelOpen] = useState(false);
  const [catForm, setCatForm] = useState(null);
  const [scanMode, setScanMode] = useState(null);
  const [recognizing, setRecognizing] = useState(false);
  const [liveKind, setLiveKind] = useState(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickF, setQuickF] = useState({ name: '', cost: '', price: '', qty: '' });
  const quickNameRef = useRef(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkRows, setBulkRows] = useState(null);
  const [csvPreview, setCsvPreview] = useState(null);
  const imgRef = useRef(null);
  const imgKindRef = useRef('product');
  const fileRef = useRef(null);

  const filtered = useMemo(() => smartFilter(db.products.filter((p) => {
    if (catF !== 'all' && p.categoryId !== catF) return false;
    if (statusF === 'low' && !(p.stock <= (p.minStock || 5) && p.stock > 0)) return false;
    if (statusF === 'out' && p.stock > 0) return false;
    if (statusF === 'expiry' && !(daysUntil(p.expiry) <= 30)) return false;
    if (statusF === 'inactive' && p.active !== false) return false;
    return true;
  }), q, (p) => `${p.name} ${p.brand || ''} ${p.barcode || ''} ${p.sku || ''}`), [db.products, q, catF, statusF]);

  const ensureCatalogCategory = (catName, icon) => {
    const found = db.categories.find((c) => c.name === catName);
    if (found) return found.id;
    const id = uid('cat');
    mutate((d) => { if (!(d.categories || []).some((c) => c.name === catName)) d.categories.push({ id, name: catName, icon: icon || '📦', code: '', color: '#0b6b3a' }); });
    return id;
  };
  const catalogPatch = (item) => {
    const categoryId = item.cat ? ensureCatalogCategory(item.cat, item.icon) : '';
    const w = Number(item.wholesale) || 0;
    const r = Number(item.retail) || 0;
    const suggestedWholesale = w > 0 ? Math.round(w * 1.08 * 100) / 100 : '';
    const patch = {
      name: item.name, brand: item.brand || '', unit: item.unit || 'قطعة',
      cost: w || '', price: r || '', wholesale: suggestedWholesale && suggestedWholesale < r ? suggestedWholesale : '', icon: item.icon || '📦',
    };
    if (categoryId) patch.categoryId = categoryId;
    if (item.shelf) patch.expiry = addDays(todayStr(), item.shelf);
    return patch;
  };
  const applyCatalogItem = (item) => {
    setCatalogOpen(false);
    setCatUsage((u) => { const nu = { ...u, [`${item.name}|${item.brand}`]: (u[`${item.name}|${item.brand}`] || 0) + 1 }; try { localStorage.setItem('jannah-catalog-usage-v1', JSON.stringify(nu)); } catch { } return nu; });
    setForm(applyProductPatch(emptyForm(db.categories), catalogPatch(item)));
    notify('📚 تمت التعبئة من كتالوج المنتجات — راجِع الأسعار والكمية ثم احفظ ✨');
  };
  const similarProducts = form && !form.id && form.name && form.name.trim().length >= 2 ? findSimilarProducts(db.products, form.name, '', 3) : [];
  const nameHints = form && !form.id && form.name && form.name.trim().length >= 2
    ? searchCatalog(form.name, { limit: 5 }).filter((it) => normalizeCatalogText(it.name) !== normalizeCatalogText(form.name))
    : [];
  const catalogResults = useMemo(() => searchCatalog(catQ, { category: catFilter, limit: 600, boost: catUsage }), [catQ, catFilter, catUsage]);

  const save = () => {
    if (!form.name.trim()) return notify('اكتب اسم الصنف', 'err');
    const price = parseFloat(form.price);
    if (!(price > 0)) return notify('اكتب سعر بيع صحيح أكبر من صفر', 'err');
    const cost = parseFloat(form.cost) || 0;
    const wholesale = parseFloat(form.wholesale) || 0;
    const stock = parseFloat(form.stock) || 0;
    const minStock = parseFloat(form.minStock) || 0;
    if (cost < 0 || wholesale < 0 || stock < 0 || minStock < 0) return notify('الأسعار والكميات لا يمكن أن تكون سالبة', 'err');
    if (wholesale > 0 && wholesale > price) return notify('سعر الجملة أكبر من سعر البيع — راجع الأسعار', 'err');
    const promoP = parseFloat(form.promoPrice) || 0;
    if (promoP < 0) return notify('سعر العرض لا يمكن أن يكون سالباً', 'err');
    if (promoP > 0 && promoP >= price) return notify('سعر العرض يجب أن يكون أقل من سعر البيع — أو امسحه لتعطيل العرض', 'err');
    if (form.promoFrom && form.promoTo && form.promoFrom > form.promoTo) return notify('تاريخ بداية العرض بعد تاريخ نهايته — راجع التواريخ', 'err');
    const barcode = String(form.barcode || '').trim();
    if (barcode && db.products.some((x) => x.barcode === barcode && x.id !== form.id)) return notify('هذا الباركود مسجل لصنف آخر بالفعل', 'err');
    const sku = String(form.sku || '').trim();
    if (sku && db.products.some((x) => (x.sku || '').toLowerCase() === sku.toLowerCase() && x.id !== form.id)) return notify('هذا الـSKU مسجل لصنف آخر بالفعل', 'err');
    const payload = { ...form, name: form.name.trim(), barcode, sku, cost, price, wholesale, stock, minStock };
    if (form.id) {
      mutate((d) => {
        const p = d.products.find((x) => x.id === form.id);
        if (!p) return;
        const before = Number(p.stock) || 0;
        const hist = Array.isArray(p.priceHistory) ? [...p.priceHistory] : [];
        if (Number(p.price) !== price) hist.push({ at: new Date().toISOString(), field: 'price', from: Number(p.price) || 0, to: price });
        if (Number(p.cost) !== cost) hist.push({ at: new Date().toISOString(), field: 'cost', from: Number(p.cost) || 0, to: cost });
        Object.assign(p, payload);
        if (hist.length) p.priceHistory = hist.slice(-24);
        if (stock !== before) d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'ADJUST', qty: Math.round((stock - before) * 100) / 100, reason: 'تعديل كمية من شاشة الأصناف', balanceAfter: stock });
      });
      notify('تم تحديث الصنف ✅');
    } else {
      const p = { ...payload, id: uid('p') };
      mutate((d) => {
        d.products.push(p);
        if (stock > 0) d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'IN', qty: stock, reason: 'كمية افتتاحية عند إضافة الصنف', balanceAfter: stock });
      });
      notify('تمت إضافة الصنف ✅');
    }
    setForm(null);
  };


  const applyProductPatch = (base, patch) => {
    const next = { ...(base || {}) };
    for (const [k, v] of Object.entries(patch || {})) {
      if (v === undefined || v === null || v === '' || k.startsWith('_')) continue;
      if (k === 'categoryName' || k === 'supplierName' || k === 'suggestedCategory') continue;
      next[k] = v;
    }
    if (patch && patch.categoryId) next.categoryId = patch.categoryId;
    if (patch && patch.supplierId) next.supplierId = patch.supplierId;
    return next;
  };

  const handleScan = (raw) => {
    const res = parseScanPayload(raw, db);
    if (scanMode === 'newProduct' || scanMode === 'formProduct') {
      if (res.kind === 'invoice') { notify('هذا QR فاتورة إلكترونية وليس كود صنف', 'err'); return; }
      if (res.fields.existingId) {
        const p = db.products.find((x) => x.id === res.fields.existingId);
        notify(`الصنف مسجل أصلاً: ${p.name} — فتحته للتعديل`);
        setForm({ ...p });
        return;
      }
      if (res.kind === 'person') { notify('هذا QR لجهة اتصال — بياناته تُضاف من «الأشخاص»', 'err'); return; }
      const base = scanMode === 'newProduct' ? emptyForm(db.categories) : form;
      setForm(applyProductPatch(base, res.fields));
      notify((res.fields.barcode || res.fields.name) ? 'تمت تعبئة بيانات الصنف من المسح — راجع الأسعار ثم احفظ ✅' : 'تم المسح — أكمل اسم الصنف وسعر البيع');
      return;
    }
    if (scanMode === 'newCategory' || scanMode === 'formCategory') {
      const base = scanMode === 'newCategory' ? { name: '', icon: '📦', color: '#0b6b3a', code: '' } : (catForm || { name: '', icon: '📦', color: '#0b6b3a', code: '' });
      const next = { ...base };
      const codeVal = res.fields.code || res.fields.barcode || (/^\d{4,}$/.test(String(raw).trim()) ? String(raw).trim() : '');
      if (codeVal) next.code = String(codeVal);
      if (res.fields.name) next.name = res.fields.name;
      if (res.fields.categoryName) next.name = res.fields.categoryName;
      if (next.name) next.icon = smartIcon(next.name);
      setCatForm(next);
      notify(next.name ? 'تمت تعبئة التصنيف من المسح — راجع ثم احفظ ✅' : 'تم مسح كود التصنيف — اكتب اسم التصنيف ثم احفظ');
    }
  };


  const buildAIContext = (kind) => {
    const base = {
      store: db.settings.storeName,
      categories: db.categories.map((c) => ({ name: c.name, code: c.code || '' })),
      suppliers: db.suppliers.map((x) => x.name),
    };
    if (kind === 'category') return base;
    let prods = db.products.map((p) => ({ name: p.name, barcode: p.barcode || '', price: p.price, cost: p.cost, stock: p.stock, unit: p.unit || 'قطعة' }));
    if (prods.length > 250) base.productsNote = `القائمة مختصرة: أول 250 صنفاً من أصل ${prods.length}`;
    base.products = prods.slice(0, 250);
    return base;
  };

  const payloadToPatch = (pl) => {
    const patch = { ...(pl || {}) };
    if (pl && !patch.categoryId && patch.category) {
      const want = normalizeArabic(patch.category);
      const hit = db.categories.find((c) => { const cn = normalizeArabic(c.name); return cn && (cn === want || cn.includes(want) || want.includes(cn)); });
      if (hit) patch.categoryId = hit.id;
      patch.categoryName = patch.category;
    }
    if (pl && !patch.supplierId && patch.supplierName) {
      const sn = normalizeArabic(patch.supplierName);
      const sup = db.suppliers.find((x) => { const n = normalizeArabic(x.name); return n && (n === sn || n.includes(sn) || sn.includes(n)); });
      if (sup) patch.supplierId = sup.id;
    }
    return patch;
  };

  const handleRecognition = (text, actions, kind) => {
    const acts = actions || [];
    if (kind === 'category') {
      const catA = acts.find((a) => a.type === 'addCategory');
      if (catA) {
        setCatForm({ name: catA.payload.name, code: catA.payload.code || '', icon: catA.payload.icon || smartIcon(catA.payload.name), color: '#0b6b3a' });
        notify('🤖 تعرفت على القسم من شكله ✨ راجِعه ثم احفظ');
        return;
      }
      const m = String(text || '').match(/(?:قسم|تصنيف)[:\s]*([^\n،]{2,40})/);
      const nm = (m?.[1] || '').trim();
      if (nm) {
        setCatForm({ name: nm, code: '', icon: smartIcon(nm), color: '#0b6b3a' });
        notify('🤖 تعرفت على القسم من شكله ✨ راجِعه ثم احفظ');
        return;
      }
      notify('لم أتعرف على قسم واضح من الصورة — جرّب صورة أوضح أو المسح الحي بالشكل', 'err');
      return;
    }
    const addA = acts.find((a) => a.type === 'addProduct');
    if (addA) {
      setForm(applyProductPatch(emptyForm(db.categories), payloadToPatch(addA.payload)));
      notify('🤖 تعرفت على المنتج من شكله ✨ راجِع البيانات ثم احفظ');
      return;
    }
    const updA = acts.find((a) => a.type === 'updateProduct' || a.type === 'adjustStock');
    const existing = (updA?.payload?.productId && db.products.find((p) => p.id === updA.payload.productId))
      || (updA?.payload?.productName && matchProductByName(db.products, updA.payload.productName))
      || matchProductByName(db.products, text);
    if (existing) {
      setForm({ ...existing });
      notify(`المنتج موجود أصلاً: «${existing.name}» — فتحته للتعديل`);
      return;
    }
    const patch = parseSmartProduct(text, db);
    if (patch.name || patch.price) {
      setForm(applyProductPatch(emptyForm(db.categories), patch));
      notify('🤖 استخرجت بيانات المنتج من الصورة ✨ راجِع الأسعار ثم احفظ');
      return;
    }
    setForm(emptyForm(db.categories));
    notify('لم أتعرف على بيانات كافية من الصورة — صوّر المنتج بوضوح أو جرّب المسح الحي بالشكل', 'err');
  };

  const LIVE_PROD_PROMPT = 'أنتِ تنظرين عبر كاميرا حية إلى منتج داخل سوبر ماركت مصري. تعرّفي على المنتج الظاهر من شكله وعبوته وكتابته الظاهرة (الاسم والماركة والحجم) وقارنيه بسياق المتجر: لو موجود أصلاً اذكري اسمه وسعره ومخزونه، ولو جديد اقترحي بيانات إضافته. ردّي بالمصرية باختصار واختمي بكتلة JSON واحدة فقط فيها addProduct أو updateProduct أو adjustStock. لو المنتج غير واضح أو الكاميرا لا تُظهر منتجاً محدداً ردّي بكلمة: غير واضح فقط.';
  const LIVE_CAT_PROMPT = 'أنتِ تنظرين عبر كاميرا حية إلى ركن أو لافتة قسم داخل سوبر ماركت مصري. تعرّفي على اسم القسم من اللافتة أو طبيعة البضاعة الظاهرة وقارنيه بتصنيفات السياق. ردّي بالمصرية باختصار واختمي بكتلة JSON واحدة فقط فيها addCategory بالاسم المقترح. لو القسم غير واضح ردّي بكلمة: غير واضح فقط.';

  const recognizeFile = async (file, kind) => {
    if (!file || recognizing) return;
    setRecognizing(true);
    try {
      const img = await compressImageToBase64(file);
      const prompt = kind === 'category'
        ? 'هذه صورة ركن أو لافتة قسم في سوبر ماركت مصري. تعرّفي على اسم القسم/التصنيف الظاهر من الصورة (لافتة أو طبيعة البضاعة المعروضة) واقترحي كوداً قصيراً إن أمكن، وقارنيه بأسماء التصنيفات في السياق. ردّي بالمصرية باختصار ثم اختمي بكتلة JSON واحدة فقط فيها addCategory بالاسم المقترح. لو الصورة غير واضحة قل: غير واضح.'
        : 'هذه صورة منتج أو فاتورة مورد لسوبر ماركت مصري. تعرّفي على المنتج الظاهر من شكله وعبوته وبياناته (الاسم كما يظهر، الشركة/الماركة، الوزن أو الحجم، أي باركود أو سعر ظاهر، وأصناف الفاتورة وكمياتها وأسعارها إن كانت فاتورة) وقارنيه بسياق المتجر: لو موجود أصلاً قولي ذلك واذكري سعره ومخزونه الحاليين، ولو جديد اقترحي بيانات إضافة عملية. ردّي بالمصرية واختمي بكتلة JSON واحدة فقط فيها addProduct (لصنف جديد) أو updateProduct/adjustStock (لو موجود). لو الصورة غير واضحة قل: غير واضح.';
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 55000);
      let res; let json;
      try {
        res = await fetch(`${SYNC_API_URL}/api/assistant`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          signal: ctl.signal,
          body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], context: buildAIContext(kind), mode: 'strong', image: { data: img.base64, mimeType: img.mimeType } }),
        });
        json = await res.json().catch(() => null);
      } finally { clearTimeout(timer); }
      if (!res.ok || !json?.text) throw new Error('vision unavailable');
      const parsed = parseCloudActions(json.text);
      handleRecognition(parsed.cleanText || json.text, parsed.actions, kind);
    } catch {
      notify('تعذّر التعرف على الصورة — يلزمه نموذج بصري سحابي مجاني مفعّل (Gemini) واتصال بالإنترنت، أو جرّب المسح الحي بالشكل', 'err');
    } finally { setRecognizing(false); }
  };

  const inferUnit = (nm) => {
    const t = String(nm || '');
    if (/كجم|كيلو/.test(t)) return 'كجم';
    if (/لتر/.test(t)) return 'لتر';
    if (/ازازة|زجاجة/.test(t)) return 'زجاجة';
    if (/كرتونة|كرتونه/.test(t)) return 'علبة';
    if (/علبة|علبه/.test(t)) return 'علبة';
    if (/كانز/.test(t)) return 'كانز';
    if (/كيس/.test(t)) return 'كيس';
    return 'قطعة';
  };
  const inferCategoryId = (nm) => {
    const sug = suggestCategoryName(nm);
    if (!sug) return '';
    const hit = db.categories.find((c) => normalizeCatalogText(c.name) === normalizeCatalogText(sug));
    return hit ? hit.id : '';
  };
  const buildQuickProduct = (row, pool) => {
    const cost = Math.max(0, row.cost || 0);
    const price = row.price || 0;
    const qty = Math.max(0, row.qty || 0);
    const wsIn = row.wholesale || 0;
    const wholesale = wsIn > 0 && wsIn < price ? wsIn : (cost > 0 && price > cost ? Math.round(cost * 1.08 * 100) / 100 : 0);
    return {
      id: uid('p'), name: row.name, barcode: String(row.barcode || '').trim() || genUniqueBarcode(pool),
      sku: row.sku || '', categoryId: row.categoryId || inferCategoryId(row.name),
      brand: row.brand || '', unit: UNITS.includes(row.unit) ? row.unit : inferUnit(row.name),
      cost, price, wholesale: wholesale < price ? wholesale : 0,
      stock: qty, minStock: 5, expiry: row.expiry || '', supplierId: '', icon: smartIcon(row.name), active: true,
    };
  };
  const addQuick = () => {
    const name = quickF.name.trim();
    if (name.length < 2) return notify('اكتب اسم الصنف (حرفين على الأقل)', 'err');
    const price = parseFloat(quickF.price);
    if (!(price > 0)) return notify('اكتب سعر بيع صحيح أكبر من صفر', 'err');
    const cost = parseFloat(quickF.cost) || 0;
    const qty = parseFloat(quickF.qty) || 0;
    if (cost < 0 || qty < 0) return notify('سعر الشراء والكمية لا يمكن أن يكونا سالبين', 'err');
    const exact = findExactProductByName(db.products, name);
    if (exact) { setForm({ ...exact }); return notify(`الصنف «${exact.name}» موجود أصلاً — فتحته لك للتعديل بدل التكرار`, 'err'); }
    const p = buildQuickProduct({ name, cost, price, qty }, db.products);
    mutate((d) => {
      d.products.push(p);
      if (p.stock > 0) d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'IN', qty: p.stock, reason: 'كمية افتتاحية — إدخال سريع', balanceAfter: p.stock });
    });
    notify(`تمت إضافة «${p.name}» ✅ — الصنف التالي جاهز`);
    setQuickF({ name: '', cost: '', price: '', qty: '' });
    setTimeout(() => quickNameRef.current?.focus(), 60);
  };
  const analyzeBulk = () => {
    const seen = new Set();
    const rows = parseQuickList(bulkText).map((r) => {
      const row = { ...r, status: 'ok', reason: 'جديد ✓' };
      if (!r.name || r.name.length < 2) { row.status = 'bad'; row.reason = 'اسم ناقص'; return row; }
      if (!(r.price > 0)) { row.status = 'bad'; row.reason = 'بدون سعر بيع'; return row; }
      if ((r.cost || 0) < 0 || (r.qty || 0) < 0 || (r.wholesale || 0) < 0) { row.status = 'bad'; row.reason = 'قيم سالبة'; return row; }
      const exact = findExactProductByName(db.products, r.name);
      if (exact) { row.status = 'dup'; row.reason = `موجود أصلاً: ${exact.name}`; return row; }
      const key = normalizeCatalogText(r.name);
      if (seen.has(key)) { row.status = 'dup'; row.reason = 'مكرر داخل القائمة'; return row; }
      seen.add(key);
      return row;
    });
    setBulkRows(rows);
    if (!rows.length) notify('الصق سطوراً أولاً — كل سطر صنف', 'err');
  };
  const applyBulk = () => {
    const okRows = (bulkRows || []).filter((r) => r.status === 'ok');
    if (!okRows.length) return notify('لا توجد أصناف جديدة صالحة للإضافة', 'err');
    const pool = [...db.products];
    const items = okRows.map((r) => { const p = buildQuickProduct(r, pool); pool.push(p); return p; });
    mutate((d) => {
      items.forEach((p) => {
        if (!d.products.some((x) => x.id === p.id)) d.products.push(p);
        if (p.stock > 0) d.movements.push({ id: uid('mov'), date: new Date().toISOString(), productId: p.id, productName: p.name, type: 'IN', qty: p.stock, reason: 'كمية افتتاحية — لصق جماعي', balanceAfter: p.stock });
      });
    });
    notify(`تمت إضافة ${items.length} صنف دفعة واحدة 📋✨`);
    setBulkOpen(false); setBulkText(''); setBulkRows(null);
  };

  const onImport = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    if (file.size > 15 * 1024 * 1024) { notify('الملف كبير جداً (أكبر من ١٥MB) — قسّمه أو قلّصه ثم حاول مجدداً', 'err'); e.target.value = ''; return; }
    file.text().then((text) => {
      const rows = parseCSVProducts(text);
      if (!rows.length) return notify('لم يتم العثور على صفوف صالحة في الملف', 'err');
      const existingBarcodes = new Set(db.products.map((p) => p.barcode).filter(Boolean));
      const seen = new Set();
      const items = rows.map((r) => {
        const bc = String(r.barcode || '').trim();
        const base = { ...r, barcode: bc, stock: Math.max(0, r.stock || 0), minStock: Math.max(0, r.minStock || 0), cost: Math.max(0, r.cost || 0) };
        if (!(Number(r.price) > 0)) return { ...base, status: 'skip', reason: 'بدون سعر بيع' };
        if (bc && (existingBarcodes.has(bc) || seen.has(bc))) return { ...base, status: 'skip', reason: 'باركود مكرر' };
        if (bc) seen.add(bc);
        const ws = Math.max(0, r.wholesale || 0);
        return { ...base, status: 'ok', reason: ws >= r.price && ws > 0 ? 'الجملة ستُلغى (≥ البيع)' : 'جديد ✓', wholesale: ws >= r.price ? 0 : ws };
      });
      const okCount = items.filter((i) => i.status === 'ok').length;
      if (!okCount) return notify('لم يُستورد شيء — كل الصفوف مكررة أو بدون سعر بيع صحيح', 'err');
      setCsvPreview({ items });
    }).catch(() => notify('تعذّرت قراءة الملف — تأكد أنه CSV صالح', 'err')).finally(() => { e.target.value = ''; });
  };

  const applyCsvPreview = () => {
    if (!csvPreview) return;
    const okItems = csvPreview.items.filter((i) => i.status === 'ok');
    const pool = [...db.products];
    const newCats = [];
    const catIdFor = (catName) => {
      const t = String(catName || '').trim();
      if (!t) return db.categories[0]?.id || '';
      const hit = pool && db.categories.find((c) => normalizeCatalogText(c.name) === normalizeCatalogText(t));
      if (hit) return hit.id;
      const pending = newCats.find((c) => normalizeCatalogText(c.name) === normalizeCatalogText(t));
      if (pending) return pending.id;
      const nc = { id: uid('cat'), name: t, icon: smartIcon(t), code: '', color: '#0b6b3a' };
      newCats.push(nc);
      return nc.id;
    };
    const items = okItems.map((r) => { const p = buildQuickProduct({ ...r, categoryId: catIdFor(r.category) }, pool); pool.push(p); return p; });
    mutate((d) => {
      newCats.forEach((c) => { if (!d.categories.some((x) => x.id === c.id)) d.categories.push(c); });
      items.forEach((p) => { if (!d.products.some((x) => x.id === p.id)) d.products.push(p); });
    });
    const skipped = csvPreview.items.length - okItems.length;
    notify(`تم استيراد ${items.length} صنف بنجاح 📥${newCats.length ? ` + إنشاء ${newCats.length} تصنيف جديد` : ''}${skipped ? ` — تم تخطي ${skipped} (مكرر/بدون سعر)` : ''}`);
    setCsvPreview(null);
  };

  const exportProducts = () => exportCSV('products.csv',
    ['الاسم', 'الباركود', 'SKU', 'التصنيف', 'الماركة', 'الوحدة', 'سعر الشراء', 'سعر البيع', 'سعر الجملة', 'المخزون', 'حد الطلب', 'تاريخ الانتهاء'],
    filtered.map((p) => [p.name, p.barcode, p.sku, db.categories.find((c) => c.id === p.categoryId)?.name || '', p.brand, p.unit, p.cost, p.price, p.wholesale, p.stock, p.minStock, p.expiry || '']));

  return (
    <div>
      <div className="tabs">
        <button type="button" className={tab === 'products' ? 'on' : ''} onClick={() => setTab('products')}>📦 الأصناف ({num(db.products.length, 0)})</button>
        <button type="button" className={tab === 'cats' ? 'on' : ''} onClick={() => setTab('cats')}>🗂️ التصنيفات ({db.categories.length})</button>
      </div>

      {tab === 'products' && pricing.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>🧠 مقترحات تسعير ذكية — للمراجعة والتطبيق بنقرة</h3>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 0, lineHeight: 1.9 }}>
            قواعد شفافة من دوران مخزونك وغطائه وهامشك: رفع طفيف لما يوشك على النفاد بطلب مرتفع أو بهامش ضعيف رغم الدوران، وعرض مؤقت ١٤ يوماً لما تجمّد بلا دوران. راجع السبب قبل التطبيق.
          </p>
          <div className="tbl-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>الصنف</th><th>الإجراء المقترح</th><th>الحالي</th><th>المقترح</th><th>البيانات</th><th>السبب</th><th></th></tr></thead>
              <tbody>
                {pricing.map((s, i) => (
                  <tr key={s.productId} style={{ animation: `riseIn .4s var(--ease-out) ${0.04 * i}s backwards` }}>
                    <td><b>{s.icon} {s.name}</b></td>
                    <td><span className={`badge ${s.type === 'raise' ? 'gold' : 'red'}`}>{s.type === 'raise' ? 'رفع السعر' : 'عرض مؤقت ١٤ يوم'}</span></td>
                    <td>{money(s.current)}</td><td><b>{money(s.suggested)}</b></td>
                    <td style={{ fontSize: 12.5 }}>مباع ٣٠ يوم: {num(s.velocity30, 0)}{s.coverDays != null ? ` · غطاء ${num(s.coverDays, 0)} يوم` : ''}</td>
                    <td style={{ fontSize: 12.5 }}>{s.reason}</td>
                    <td><button type="button" className="btn gold sm" onClick={() => { applyPricing(s); notify(s.type === 'raise' ? 'تم رفع السعر المقترح ✅' : 'تم تفعيل العرض المؤقت ١٤ يوماً ✅'); }}>تطبيق</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {card360 && (
        <Modal title={`📋 كارت الصنف — ${card360.product.icon || '📦'} ${card360.product.name}`} sub="الخط الزمني الموحد من كل مستندات المتجر: فواتير بيع ومرتجعات، أوامر شراء، وتسويات مخزون" onClose={() => setCardFor(null)} wide>
          <div className="grid g4 stagger" style={{ marginBottom: 12 }}>
            <div className="stat riseIn"><div className="lbl">إجمالي المبيعات</div><div className="val">{num(card360.soldQty, 1)}</div><div className="hint">وحدة عبر كل الفواتير</div></div>
            <div className="stat riseIn"><div className="lbl">إجمالي المشتريات</div><div className="val">{num(card360.boughtQty, 1)}</div><div className="hint">وحدة عبر أوامر الشراء</div></div>
            <div className="stat gold riseIn"><div className="lbl">المخزون الحالي</div><div className="val">{num(card360.product.stock, 1)}</div><div className="hint">بالتكلفة {money((Number(card360.product.stock) || 0) * (Number(card360.product.cost) || 0))}</div></div>
            <div className="stat riseIn"><div className="lbl">أحداث بالكارت</div><div className="val">{num(card360.events, 0)}</div><div className="hint">يُعرض آخر ٦٠ حدثاً بالجدول</div></div>
          </div>
          {card360.priceHistory.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <b>🏷️ سجل تغيّرات الأسعار والتكاليف (حوكمة تسعير)</b>
              <div className="tbl-wrap" style={{ marginTop: 6 }}>
                <table>
                  <thead><tr><th>التاريخ</th><th>الحقل</th><th>من</th><th>إلى</th></tr></thead>
                  <tbody>
                    {card360.priceHistory.slice(0, 8).map((h, i) => (
                      <tr key={i}><td style={{ fontSize: 12.5 }}>{fmtDate(h.at)}</td><td>{h.field === 'price' ? 'سعر البيع' : 'التكلفة'}</td><td>{money(h.from)}</td><td><b>{money(h.to)}</b></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {card360.timeline.length === 0 ? <Empty icon="📋" text="لا حركات مسجلة لهذا الصنف بعد" /> : (
            <div className="tbl-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>التاريخ</th><th>النوع</th><th>المرجع</th><th>الكمية</th><th>السعر / التكلفة</th></tr></thead>
                <tbody>
                  {card360.timeline.map((row, i) => (
                    <tr key={i}>
                      <td style={{ fontSize: 12.5 }}>{fmtDate(row.date)}</td>
                      <td><span className={`badge ${row.kind === 'sale' ? 'ok' : row.kind === 'purchase' ? 'gold' : row.kind === 'return' ? 'red' : 'grey'}`}>{row.kind === 'sale' ? 'بيع' : row.kind === 'purchase' ? 'شراء' : row.kind === 'return' ? 'مرتجع' : 'تسوية'}</span></td>
                      <td>{row.ref}</td><td>{num(row.qty, 1)}</td><td>{money(row.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {tab === 'cats' ? (
        <div className="card">
          <div className="spread" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>تصنيفات الأقسام</h3>
            <button type="button" className="btn sm" onClick={() => setCatForm({ name: '', icon: '📦', color: '#0b6b3a', code: '' })}>➕ تصنيف جديد</button>
            <button type="button" className="btn gold sm" onClick={() => setScanMode('newCategory')}>📷 مسح لإضافة تصنيف</button>
            <button type="button" className="btn ghost sm" disabled={recognizing} onClick={() => setLiveKind('category')}>🎥 مسح حي للقسم بالشكل</button>
            <button type="button" className="btn ghost sm" disabled={recognizing} onClick={() => { imgKindRef.current = 'category'; imgRef.current?.click(); }}>{recognizing ? '🤖 جاري التعرف…' : '🖼️ قسم من صورة'}</button>
          </div>
          <div className="grid g3">
            {db.categories.map((c) => (
              <div key={c.id} className="stat" style={{ padding: 14 }}>
                <div className="spread">
                  <b><span style={{ fontSize: 22 }}>{c.icon}</span> {c.name}</b>
                  <span className="badge" style={{ background: c.color + '22', color: c.color }}>{db.products.filter((p) => p.categoryId === c.id).length} صنف</span>
                  {c.code ? <span className="badge">🔖 {c.code}</span> : ''}
                </div>
                <div className="row" style={{ marginTop: 10 }}>
                  <button type="button" className="btn ghost sm" onClick={() => setCatForm({ ...c })}>تعديل</button>
                  <ConfirmButton label="حذف" title={`حذف تصنيف «${c.name}»؟`} text="ستبقى الأصناف التابعة له دون تصنيف." onConfirm={() => { mutate((d) => { d.categories = d.categories.filter((x) => x.id !== c.id); d.products.forEach((p) => { if (p.categoryId === c.id) p.categoryId = ''; }); }); notify('تم حذف التصنيف'); }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="row" style={{ marginBottom: 12 }}>
            <div className="search"><span className="sic">🔍</span><input placeholder="بحث بالاسم أو الباركود أو SKU..." value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <select className="select" style={{ width: 175 }} value={catF} onChange={(e) => setCatF(e.target.value)}>
              <option value="all">كل التصنيفات</option>
              {db.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
            <select className="select" style={{ width: 160 }} value={statusF} onChange={(e) => setStatusF(e.target.value)}>
              <option value="all">كل الحالات</option><option value="low">مخزون منخفض</option><option value="out">نافد</option><option value="expiry">قرب انتهاء الصلاحية</option><option value="inactive">غير مفعّل</option>
            </select>
          </div>
          <div className="row" style={{ marginBottom: 12 }}>
            <button type="button" className="btn" onClick={() => setForm(emptyForm(db.categories))}>➕ إضافة صنف</button>
            <button type="button" className={`btn ${quickOpen ? 'gold' : 'ghost'}`} onClick={() => { setQuickOpen((v) => !v); setTimeout(() => quickNameRef.current?.focus(), 80); }}>⚡ إدخال سريع متتالٍ</button>
            <button type="button" className="btn ghost" onClick={() => { setBulkOpen(true); setBulkRows(null); }}>📋 لصق جماعي</button>
            <button type="button" className="btn gold" onClick={() => { setCatalogOpen(true); setCatQ(''); setCatFilter('الكل'); setCatShown(60); }}>📚 كتالوج المنتجات الجاهز</button>
            <button type="button" className="btn gold" onClick={() => setScanMode('newProduct')}>📷 مسح باركود/QR وإضافة صنف</button>
            <button type="button" className="btn ghost" disabled={recognizing} onClick={() => setLiveKind('product')}>🎥 مسح حي بالشكل</button>
            <button type="button" className="btn ghost" disabled={recognizing} onClick={() => { imgKindRef.current = 'product'; imgRef.current?.click(); }}>{recognizing ? '🤖 جاري التعرف…' : '🖼️ منتج من صورة'}</button>
            <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>📥 استيراد CSV</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={onImport} />
            <button type="button" className="btn ghost" onClick={exportProducts}>📤 تصدير CSV</button>
            <button type="button" className="btn gold" onClick={() => setLabelOpen(true)}>🏷️ طباعة ملصقات باركود</button>
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>النتائج: {filtered.length} صنف</span>
          </div>
          {quickOpen && (
            <div className="quick-add">
              <div className="quick-add-title">⚡ إدخال سريع متتالٍ — الاسم وسعر البيع فقط يكفيان، واضغط Enter للصنف التالي</div>
              <div className="quick-add-grid">
                <div className="field"><label className="fl">اسم الصنف *</label><input ref={quickNameRef} className="input" value={quickF.name} onChange={(e) => setQuickF({ ...quickF, name: e.target.value })} placeholder="مثال: سكر ناعم ١ كجم" /></div>
                <div className="field"><label className="fl">سعر الشراء</label><input className="input" type="number" min="0" step="0.01" value={quickF.cost} onChange={(e) => setQuickF({ ...quickF, cost: e.target.value })} placeholder="اختياري" /></div>
                <div className="field"><label className="fl">سعر البيع *</label><input className="input" type="number" min="0" step="0.01" value={quickF.price} onChange={(e) => setQuickF({ ...quickF, price: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') addQuick(); }} placeholder="ج.م" /></div>
                <div className="field"><label className="fl">الكمية الافتتاحية</label><input className="input" type="number" min="0" step="0.25" value={quickF.qty} onChange={(e) => setQuickF({ ...quickF, qty: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') addQuick(); }} placeholder="0" /></div>
                <button type="button" className="btn quick-add-btn" onClick={addQuick}>➕ إضافة ومتابعة</button>
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>التصنيف والأيقونة والوحدة والجملة والباركود الداخلي تُستنتج تلقائياً من الاسم — ويمكنك تعديل أي صنف لاحقاً من ✏️</div>
            </div>
          )}
          <div className="tbl-wrap">
            <table>
              <thead><tr><th>الصنف</th><th>التصنيف</th><th>الشراء</th><th>البيع</th><th>الجملة</th><th>هامش الربح</th><th>المخزون</th><th>الصلاحية</th><th>تنبيهات</th><th>إجراءات</th></tr></thead>
              <tbody>
                {filtered.slice(0, shown).map((p) => {
                  const cat = db.categories.find((c) => c.id === p.categoryId);
                  const margin = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
                  const alerts = p.active === false ? [{ type: 'grey', label: 'غير مفعّل' }] : productAlerts(p);
                  return (
                    <tr key={p.id} style={p.active === false ? { opacity: .55 } : undefined}>
                      <td><b style={{ fontSize: 18 }}>{p.icon || '📦'}</b> <b>{p.name}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{p.brand ? `${p.brand} · ` : ''}{p.barcode || 'بدون باركود'} · {p.unit}</span></td>
                      <td>{cat ? `${cat.icon} ${cat.name}` : '—'}</td>
                      <td>{money(p.cost)}</td>
                      <td><b>{money(p.price)}</b></td>
                      <td>{p.wholesale > 0 ? money(p.wholesale) : '—'}</td>
                      <td><span className={`badge ${margin < 5 ? 'red' : margin < 15 ? 'warn' : 'ok'}`}>{num(margin, 0)}٪</span></td>
                      <td><b>{num(p.stock, 1)}</b> <span style={{ color: 'var(--muted)', fontSize: 12 }}>(حد {num(p.minStock, 0)})</span></td>
                      <td>{p.expiry ? fmtDate(p.expiry) : '—'}</td>
                      <td>{alerts.map((a, i) => <span key={i} className={`badge ${a.type === 'out' || a.type === 'expired' ? 'red' : a.type === 'expiry' ? 'gold' : a.type === 'grey' ? 'grey' : 'warn'}`}>{a.label}</span>)}</td>
                      <td>
                        <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                          <button type="button" className="btn ghost sm" title="كارت الصنف ٣٦٠" onClick={() => setCardFor(p.id)}>📋</button>
                          <button type="button" className="btn ghost sm" aria-label={`تعديل الصنف ${p.name}`} onClick={() => setForm({ ...p })}>✏️</button>
                          <button type="button" className="btn ghost sm" title="طباعة ملصق" onClick={() => printDoc('labels', [{ product: p, qty: 1 }])}>🏷️</button>
                          <ConfirmButton label="🗑" className="btn danger sm" title={`حذف «${p.name}»؟`} onConfirm={() => {
                            if (db.purchases.some((po) => po.status === 'قيد الانتظار' && po.items.some((it) => it.productId === p.id))) return notify('لا يمكن حذف صنف مطلوب في أمر شراء لم يُستلم بعد — احذف البند من الأمر أولاً أو استلمه ثم احذف', 'err');
                            mutate((d) => { d.products = d.products.filter((x) => x.id !== p.id); }); notify('تم حذف الصنف');
                          }} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length > shown && <tr><td colSpan={10}><button type="button" className="btn ghost block" onClick={() => setShown((v) => v + 120)}>عرض المزيد — باقي {filtered.length - shown} صنف</button></td></tr>}
                {filtered.length === 0 && <tr><td colSpan={10}><Empty icon="📦" text="لا توجد أصناف مطابقة — أضف صنفاً جديداً أو استورد CSV" /></td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {form && (
        <Modal title={form.id ? 'تعديل صنف' : '➕ إضافة صنف جديد'} sub="سعر الشراء ضروري لحساب الأرباح بدقة" onClose={() => setForm(null)} wide>
          <SmartEntry
            hint="مثال: زيت عافية 750 مللي — باركود 6223001234567 — شراء 95 بيع 110 جملة 105 — كمية 24 — حد 5 — صلاحية 2027-01-15 — تصنيف زيوت — المورد شركة النيل"
            placeholder="اكتب بيانات الصنف في جملة واحدة أو امسح الباركود..."
            onScan={() => setScanMode('formProduct')}
            onImage={() => { imgKindRef.current = 'product'; imgRef.current?.click(); }}
            onApply={(txt) => {
              const patch = parseSmartProduct(txt, db);
              setForm(applyProductPatch(form, patch));
              notify(patch._filled && patch._filled.length ? `تمت تعبئة: ${patch._filled.join('، ')} ✨ راجع البيانات ثم احفظ` : 'لم أتعرف على بيانات كافية — جرّب صيغة أوضح مثل: الاسم شراء 10 بيع 12 كمية 5', patch._filled && patch._filled.length ? 'ok' : 'err');
            }}
          />
          <div className="form-grid">
            <Field label="اسم الصنف *"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="اسم الصنف" /></Field>
            {similarProducts.length > 0 && (
              <div style={{ gridColumn: '1 / -1' }}>
                <div className="alertbox warn" style={{ marginBottom: 0 }}>
                  ⚠️ يبدو أن هذا الصنف موجود أصلاً — راجِع قبل إنشاء مكرر:
                  <div className="chips" style={{ marginTop: 8 }}>
                    {similarProducts.map((sp) => (
                      <button key={sp.id} type="button" onClick={() => { setForm({ ...sp }); notify(`فتحت «${sp.name}» الموجود أصلاً للتعديل`); }}>{sp.icon || '📦'} {sp.name} — بيع {money(sp.price)} · مخزون {num(sp.stock, 1)} (فتح الموجود)</button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {nameHints.length > 0 && (
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>💡 من كتالوج المنتجات — اضغط للتعبئة التلقائية:</div>
                <div className="chips">
                  {nameHints.map((it) => (
                    <button key={it.name} type="button" onClick={() => { setForm(applyProductPatch(form, catalogPatch(it))); notify('📚 تمت التعبئة من الكتالوج ✨ راجِع البيانات ثم احفظ'); }}>{it.icon} {it.name} — بيع {money(it.retail)}</button>
                  ))}
                </div>
              </div>
            )}
            <Field label="الماركة"><input className="input" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></Field>
            <Field label="الباركود"><input className="input" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="الباركود" /></Field>
            <Field label="SKU / كود داخلي"><input className="input" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
            <Field label="التصنيف"><select className="select" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}><option value="">— بدون تصنيف —</option>{db.categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}</select></Field>
            <Field label="الوحدة"><select className="select" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
            <Field label="سعر الشراء (ج.م)"><input className="input" type="number" step="0.01" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></Field>
            <Field label="سعر البيع (ج.م) *"><input className="input" type="number" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
            <Field label="🏷️ سعر العرض الترويجي (ج.م) — فارغ = بلا عرض"><input className="input" type="number" step="0.01" value={form.promoPrice ?? ''} onChange={(e) => setForm({ ...form, promoPrice: e.target.value })} /></Field>
            <Field label="بداية العرض"><input className="input" type="date" value={form.promoFrom ?? ''} onChange={(e) => setForm({ ...form, promoFrom: e.target.value })} /></Field>
            <Field label="نهاية العرض"><input className="input" type="date" value={form.promoTo ?? ''} onChange={(e) => setForm({ ...form, promoTo: e.target.value })} /></Field>
            <Field label="سعر الجملة (اختياري)"><input className="input" type="number" step="0.01" value={form.wholesale} onChange={(e) => setForm({ ...form, wholesale: e.target.value })} /></Field>
            <Field label="الكمية الحالية (المخزون)"><input className="input" type="number" step="0.25" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></Field>
            <Field label="حد إعادة الطلب (تنبيه)"><input className="input" type="number" value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })} /></Field>
            <Field label="تاريخ انتهاء الصلاحية"><input className="input" type="date" value={form.expiry || ''} onChange={(e) => setForm({ ...form, expiry: e.target.value })} /></Field>
            <Field label="المورد الافتراضي"><select className="select" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">— اختياري —</option>{db.suppliers.map((s2) => <option key={s2.id} value={s2.id}>{s2.name}</option>)}</select></Field>
            <Field label="الأيقونة">
              <div className="chips">{ICONS.map((ic) => <button key={ic} className={form.icon === ic ? 'on' : ''} onClick={() => setForm({ ...form, icon: ic })}>{ic}</button>)}</div>
            </Field>
            <Field label="الحالة"><select className="select" value={form.active === false ? '0' : '1'} onChange={(e) => setForm({ ...form, active: e.target.value === '1' })}><option value="1">مفعّل — يظهر بالكاشير</option><option value="0">غير مفعّل</option></select></Field>
          </div>
          {Number(form.price) > 0 && form.cost !== '' && form.cost != null && <div className="alertbox ok">هامش الربح الحالي: <b>{num(((parseFloat(form.price) - parseFloat(form.cost)) / parseFloat(form.price)) * 100, 1)}٪</b> ({money(Math.max(0, (parseFloat(form.price) || 0) - (parseFloat(form.cost) || 0)))} للوحدة)</div>}
          {form.barcode && <div style={{ textAlign: 'center', margin: '8px 0' }}><Barcode code={form.barcode} height={52} /><div style={{ fontSize: 12, letterSpacing: 2 }}>{form.barcode}</div></div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" onClick={() => setForm(null)}>إلغاء</button>
            <button type="button" className="btn" onClick={save}>💾 حفظ الصنف</button>
          </div>
        </Modal>
      )}

      {catForm && (
        <Modal title={catForm.id ? 'تعديل تصنيف' : 'تصنيف جديد'} onClose={() => setCatForm(null)}>
          <SmartEntry
            hint="مثال: ألبان وأجبان — أو امسح باركود/QR التصنيف وسيتم ملء الكود والاسم تلقائياً"
            placeholder="اسم التصنيف أو كوده..."
            scanLabel="📷 امسح كود التصنيف"
            onScan={() => setScanMode('formCategory')}
            onImage={() => { imgKindRef.current = 'category'; imgRef.current?.click(); }}
            onApply={(txt) => {
              const codeM = txt.match(/\d{4,}/);
              const nm = txt.replace(/\d{4,}/g, '').replace(/[،:؛\-–—|]/g, ' ').replace(/تصنيف|قسم|جديد|أضف|اضف/g, ' ').replace(/\s+/g, ' ').trim();
              setCatForm((cf) => ({ ...cf, name: nm || cf.name, code: codeM ? codeM[0] : (cf.code || ''), icon: smartIcon(nm || txt) }));
              notify('تمت تعبئة التصنيف ✨ راجع ثم احفظ');
            }}
          />
          <div className="form-grid">
            <Field label="كود التصنيف (من الباركود/QR)"><input className="input" value={catForm.code || ''} onChange={(e) => setCatForm({ ...catForm, code: e.target.value })} placeholder="يُملأ تلقائياً عند المسح" /></Field>
            <Field label="اسم التصنيف *"><input className="input" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} /></Field>
            <Field label="الأيقونة"><div className="chips">{ICONS.map((ic) => <button key={ic} className={catForm.icon === ic ? 'on' : ''} onClick={() => setCatForm({ ...catForm, icon: ic })}>{ic}</button>)}</div></Field>
          </div>
          <button type="button" className="btn block" onClick={() => {
            if (!catForm.name.trim()) return notify('اكتب اسم التصنيف', 'err');
            if (catForm.id) mutate((d) => { const c = d.categories.find((x) => x.id === catForm.id); if (c) Object.assign(c, catForm); });
            else mutate((d) => d.categories.push({ ...catForm, id: uid('cat') }));
            notify('تم حفظ التصنيف ✅'); setCatForm(null);
          }}>💾 حفظ التصنيف</button>
        </Modal>
      )}

      {catalogOpen && (
        <Modal title="📚 كتالوج منتجات السوبر ماركت الجاهز" sub={`${CATALOG.length} منتجاً في ${CATALOG_CATEGORIES.length} قسماً — ابحث بالاسم أو الماركة أو التصنيف، أو امسح باركوداً ليُعثر عليه فوراً. الأسعار استرشادية، راجِعها قبل الحفظ`} onClose={() => setCatalogOpen(false)} wide>
          <div className="row" style={{ marginBottom: 10, flexWrap: 'nowrap' }}>
            <input className="input" autoFocus value={catQ} onChange={(e) => { setCatQ(e.target.value); setCatShown(60); }} placeholder="ابحث: زيت، لبن، شيبسي، كوكاكولا..." style={{ flex: 1 }} />
            <button type="button" className="btn gold sm" onClick={() => setCatScan(true)}>📷 امسح باركود</button>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 8 }}>النتائج هنا: <b>{catalogResults.length}</b> — الأكثر استخداماً عندك يتصدّر البحث تلقائياً ⭐</div>
          <div className="chips cat-chips" style={{ marginBottom: 12 }}>
            <button type="button" className={catFilter === 'الكل' ? 'on' : ''} onClick={() => { setCatFilter('الكل'); setCatShown(60); }}>الكل</button>
            {CATALOG_CATEGORIES.map((c) => <button key={c.name} type="button" className={catFilter === c.name ? 'on' : ''} onClick={() => { setCatFilter(c.name); setCatShown(60); }}>{c.icon} {c.name}</button>)}
          </div>
          <div className="catalog-list" style={{ maxHeight: '52vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {catalogResults.length === 0 && <Empty icon="🔍" text={catQ ? `لا نتائج عن «${catQ}» في الكتالوج — يمكنك إضافة الصنف يدوياً` : 'لا توجد أصناف في هذا التصنيف'} />}
            {catalogResults.slice(0, catShown).map((it) => (
              <div key={it.name + it.brand} className="spread" style={{ border: '1px solid var(--line)', borderRadius: 13, padding: '9px 12px', background: 'var(--card)' }}>
                <span><span style={{ fontSize: 20, marginInlineEnd: 6 }}>{it.icon}</span><b style={{ fontSize: 14 }}>{it.name}</b>{it.brand && <span style={{ color: 'var(--muted)', fontSize: 12 }}> · {it.brand}</span>}<br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{it.cat} · شراء {money(it.wholesale)} · بيع {money(it.retail)}{it.wholesale > 0 && it.retail > it.wholesale ? ` · هامش ~${num(((it.retail - it.wholesale) / it.retail) * 100, 0)}٪` : ''}{it.shelf ? ` · صلاحية مقترحة ~${it.shelf} يوم` : ''}{it.bc ? ' · 🔢 باركود موثّق' : ''}</span></span>
                <button type="button" className="btn gold sm" onClick={() => applyCatalogItem(it)}>استخدام ➕</button>
              </div>
            ))}
          </div>
          {catalogResults.length > catShown && <button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCatShown((v) => v + 60)}>عرض المزيد — باقي {catalogResults.length - catShown} صنف</button>}
          <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>الكتالوج يعمل دون إنترنت تماماً، ويُستخدم لتعبئة البيانات فقط — لا يُحفظ شيء في أصنافك إلا بعد مراجعتك وحفظك من نموذج الصنف.</p>
        </Modal>
      )}

      {bulkOpen && (
        <Modal title="📋 إدخال جماعي باللصق" sub="كل سطر صنف: الاسم | الشراء | البيع | الكمية (| الجملة) — الفواصل | أو Tab أو , — راجِع المعاينة ثم أضِف" onClose={() => setBulkOpen(false)} wide>
          <textarea className="input" rows={7} value={bulkText} onChange={(e) => { setBulkText(e.target.value); setBulkRows(null); }} placeholder={'سكر ناعم ١ كجم | 38 | 45 | 24\nرز الشعلان | 50 | 58 | 10\nشاي العروسة | 22 | 26 | 5'} />
          <div className="row" style={{ margin: '10px 0' }}>
            <button type="button" className="btn gold sm" onClick={analyzeBulk}>🔍 تحليل ومعاينة</button>
            <button type="button" className="btn ghost sm" onClick={() => setBulkText('سكر ناعم ١ كجم | 38 | 45 | 24\nرز الشعلان | 50 | 58 | 10')} >مثال جاهز</button>
          </div>
          {bulkRows && (
            <>
              <div className="tbl-wrap" style={{ maxHeight: 300, overflowY: 'auto' }}>
                <table className="stack-table">
                  <thead><tr><th>الصنف</th><th>الشراء</th><th>البيع</th><th>الكمية</th><th>الحالة</th><th></th></tr></thead>
                  <tbody>
                    {bulkRows.map((r, i) => (
                      <tr key={i} style={r.status !== 'ok' ? { opacity: .65 } : undefined}>
                        <td><b>{r.name || '—'}</b></td>
                        <td>{r.cost != null ? money(r.cost) : '—'}</td>
                        <td>{r.price != null ? money(r.price) : '—'}</td>
                        <td>{r.qty != null ? num(r.qty, 1) : '—'}</td>
                        <td><span className={`badge ${r.status === 'ok' ? 'ok' : r.status === 'dup' ? 'warn' : 'red'}`}>{r.reason}</span></td>
                        <td><button type="button" className="btn danger sm" onClick={() => setBulkRows(bulkRows.filter((_, j) => j !== i))}>🗑</button></td>
                      </tr>
                    ))}
                    {bulkRows.length === 0 && <tr><td colSpan={6}><Empty icon="📋" text="لا سطور بعد — الصق القائمة ثم اضغط تحليل" /></td></tr>}
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize: 13, color: 'var(--muted)', margin: '8px 0' }}>جديد وقابل للإضافة: <b>{bulkRows.filter((r) => r.status === 'ok').length}</b> من {bulkRows.length} سطر — الموجود/الناقص لن يُضاف</div>
            </>
          )}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" onClick={() => setBulkOpen(false)}>إغلاق</button>
            <button type="button" className="btn" disabled={!bulkRows || !bulkRows.some((r) => r.status === 'ok')} onClick={applyBulk}>📋 إضافة الأصناف الجديدة ({bulkRows ? bulkRows.filter((r) => r.status === 'ok').length : 0})</button>
          </div>
        </Modal>
      )}

      {csvPreview && (
        <Modal title="📥 معاينة استيراد CSV" sub="راجِع الصفوف وحالاتها قبل الاعتماد — لن يُحفظ شيء إلا بضغطك زر الاعتماد" onClose={() => setCsvPreview(null)} wide>
          <div style={{ fontSize: 13.5, marginBottom: 8 }}>
            سيُستورد <b>{csvPreview.items.filter((i) => i.status === 'ok').length}</b> صنف — وسيُتخطى <b>{csvPreview.items.filter((i) => i.status !== 'ok').length}</b>
            {(() => { const names = [...new Set(csvPreview.items.filter((i) => i.status === 'ok' && i.category && !db.categories.some((c) => normalizeCatalogText(c.name) === normalizeCatalogText(i.category))).map((i) => i.category))]; return names.length ? ` · تصنيفات جديدة ستُنشأ: ${names.join('، ')}` : ''; })()}
          </div>
          <div className="tbl-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
            <table className="stack-table">
              <thead><tr><th>الصنف</th><th>الباركود</th><th>الشراء</th><th>البيع</th><th>التصنيف</th><th>المخزون</th><th>الحالة</th></tr></thead>
              <tbody>
                {csvPreview.items.slice(0, 100).map((r, i) => (
                  <tr key={i} style={r.status !== 'ok' ? { opacity: .6 } : undefined}>
                    <td><b>{r.name}</b></td><td>{r.barcode || '—'}</td><td>{r.cost ? money(r.cost) : '—'}</td><td><b>{r.price ? money(r.price) : '—'}</b></td>
                    <td>{r.category || '—'}</td><td>{num(r.stock || 0, 1)}</td>
                    <td><span className={`badge ${r.status === 'ok' ? 'ok' : 'red'}`}>{r.reason}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {csvPreview.items.length > 100 && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>…وباقي {csvPreview.items.length - 100} صف (تُطبق نفس القواعد)</div>}
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button type="button" className="btn ghost" onClick={() => setCsvPreview(null)}>إلغاء الاستيراد</button>
            <button type="button" className="btn" onClick={applyCsvPreview}>📥 اعتماد الاستيراد ({csvPreview.items.filter((i) => i.status === 'ok').length})</button>
          </div>
        </Modal>
      )}

      {catScan && (
        <CameraScanModal
          title="📷 مسح باركود للبحث في الكتالوج"
          sub="وجّه الكاميرا نحو باركود المنتج — لو في الكتالوج سيُفتح نموذج إضافته مملوءاً فوراً"
          onClose={() => setCatScan(false)}
          onCode={(raw) => {
            const hit = catalogByBarcode(String(raw || '').trim());
            setCatScan(false);
            if (hit) { applyCatalogItem(hit); }
            else { setCatQ(String(raw || '').trim()); notify('الباركود غير موجود في الكتالوج المحلي — يمكنك إضافته يدوياً من نموذج الصنف', 'err'); }
          }}
        />
      )}
      {labelOpen && <LabelsModal db={db} onClose={() => setLabelOpen(false)} printDoc={printDoc} filtered={filtered} />}
      <input ref={imgRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void recognizeFile(f, imgKindRef.current); }} />
      {liveKind && (
        <LiveScanModal
          title={liveKind === 'category' ? '🎥 مسح حي للقسم بالشكل' : '🎥 مسح حي للمنتج بالشكل'}
          sub={liveKind === 'category' ? 'وجّه الكاميرا نحو لافتة القسم أو بضاعته — سأتعرف على القسم من شكله تلقائياً' : 'وجّه الكاميرا نحو المنتج — سأتعرف عليه من شكله وعبوته وكتابته تلقائياً'}
          prompt={liveKind === 'category' ? LIVE_CAT_PROMPT : LIVE_PROD_PROMPT}
          context={buildAIContext(liveKind)}
          onClose={() => setLiveKind(null)}
          onResult={(r) => handleRecognition(r.text, r.actions, liveKind)}
          notify={notify}
        />
      )}
      {scanMode && (
        <CameraScanModal
          title={scanMode.includes('ategory') ? '📷 مسح كود التصنيف (باركود / QR)' : '📷 مسح باركود / QR لإضافة صنف'}
          sub={scanMode.includes('ategory') ? 'وجّه الكاميرا نحو كود التصنيف — سيتم ملء الكود والاسم تلقائياً' : 'وجّه الكاميرا نحو باركود أو QR الصنف — لو مسجل أصلاً سيُفتح للتعديل فوراً'}
          onClose={() => setScanMode(null)}
          onCode={handleScan}
        />
      )}
    </div>
  );
}

function LabelsModal({ db, onClose, printDoc, filtered }) {
  const [qtyMap, setQtyMap] = useState({});
  const items = filtered.slice(0, 60).filter((p) => (qtyMap[p.id] || 0) > 0).map((p) => ({ product: p, qty: Math.min(parseInt(qtyMap[p.id], 10) || 0, 500) }));
  return (
    <Modal title="🏷️ طباعة ملصقات الباركود" sub="حدد عدد الملصقات لكل صنف ثم اطبع — تصلح للطابعات الحرارية" onClose={onClose} wide>
      <div className="tbl-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
        <table className="stack-table">
          <thead><tr><th>معاينة</th><th>الصنف</th><th>السعر</th><th style={{ width: 120 }}>عدد الملصقات</th></tr></thead>
          <tbody>
            {filtered.slice(0, 60).map((p) => (
              <tr key={p.id}>
                <td style={{ width: 150 }}><Barcode code={p.barcode || p.id} height={30} /></td>
                <td><b>{p.name}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{p.barcode}</span></td>
                <td>{money(p.price)}</td>
                <td><input className="input" type="number" min="0" max="500" value={qtyMap[p.id] || ''} placeholder="0" onChange={(e) => setQtyMap({ ...qtyMap, [p.id]: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
        <span style={{ fontSize: 13, color: 'var(--muted)' }}>إجمالي الملصقات: <b>{items.reduce((a, i) => a + i.qty, 0)}</b></span>
        <span className="row">
          <button type="button" className="btn ghost" onClick={() => { const m = {}; filtered.slice(0, 60).forEach((p) => { m[p.id] = 1; }); setQtyMap(m); }}>تحديد الكل ×١</button>
          <button type="button" className="btn" disabled={!items.length} onClick={() => printDoc('labels', items)}>🖨️ طباعة الملصقات</button>
        </span>
      </div>
    </Modal>
  );
}
