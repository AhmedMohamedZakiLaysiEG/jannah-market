export const uid = (p = 'id') =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const money = (n) =>
  `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2 })} ج.م`;

export const num = (n, d = 2) =>
  Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: d });

export const todayStr = () => new Date().toISOString().slice(0, 10);

export const addDays = (dateStr, days) => {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

export const fmtDate = (s) => {
  if (!s) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(s.length <= 10 ? s + 'T12:00:00' : s));
  } catch { return s; }
};

export const fmtDateTime = (s) => {
  if (!s) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(s));
  } catch { return s; }
};

export const daysUntil = (dateStr) => {
  if (!dateStr) return Infinity;
  const a = new Date(todayStr() + 'T12:00:00');
  const b = new Date(dateStr + 'T12:00:00');
  return Math.round((b - a) / 86400000);
};

export const productAlerts = (p) => {
  const out = [];
  if (p.stock <= 0) out.push({ type: 'out', label: 'نافد' });
  else if (p.stock <= (p.minStock || 5)) out.push({ type: 'low', label: `مخزون منخفض (${num(p.stock, 1)})` });
  const d = daysUntil(p.expiry);
  if (d < 0) out.push({ type: 'expired', label: 'منتهي الصلاحية!' });
  else if (d <= 30) out.push({ type: 'expiry', label: `ينتهي خلال ${d} يوم` });
  return out;
};

export const download = (filename, content, type = 'text/plain;charset=utf-8') => {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 800);
};

export const exportCSV = (filename, headers, rows) => {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  download(filename, csv, 'text/csv;charset=utf-8');
};

// deterministic pseudo barcode bar widths from any string (Code128-style look)
export const barcodeBars = (code) => {
  const s = String(code || '000000');
  const bars = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    bars.push([((c * 7) % 4) + 1, ((c * 3) % 2) + 1, ((c * 5) % 4) + 1, ((c * 11) % 3) + 1]);
  }
  return bars.flat();
};

export const parseCSVProducts = (text) => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const split = (line) => {
    const out = []; let cur = ''; let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const head = split(lines[0]).map((h) => h.trim());
  const idx = (names) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const col = {
    name: idx(['اسم', 'الصنف', 'name']),
    barcode: idx(['باركود', 'barcode']),
    cost: idx(['شراء', 'تكلفة', 'cost']),
    price: idx(['بيع', 'سعر', 'price']),
    stock: idx(['كمية', 'مخزون', 'stock']),
  };
  return lines.slice(1).map((l) => {
    const c = split(l);
    return {
      name: c[col.name] || '',
      barcode: c[col.barcode] || '',
      cost: parseFloat(c[col.cost]) || 0,
      price: parseFloat(c[col.price]) || 0,
      stock: parseFloat(c[col.stock]) || 0,
    };
  }).filter((r) => r.name);
};

export const sumBy = (arr, fn) => arr.reduce((a, x) => a + (Number(fn(x)) || 0), 0);
