// ─── قفل التطبيق برقم سري (App Lock) — 2.45: تجزئة مؤسسية قوية ───
// الأسرار تُخزّن بصيغة v2 (ملح عشوائي + ٢٠ ألف تكرار SHA-256) في crypto.js.
// verifySecret يقبل الصيغ القديمة ترحيلياً (هاش 16-hex ونص صريح أقدم) وعلى
// المستدعي ترقية السر فور قبول دخول ناجح. hashPin القديمة تبقى للتحقق
// الترحيلي من هاشات الأرشيف وسلسلة التدقيق التاريخية فقط.
import { verifySecret } from './crypto.js';
export { hashPin, hashSecret, verifySecret, needsUpgrade, isV2Secret, isLegacyHash, sha256Hex } from './crypto.js';

// (أُزيل verifyPin المهجور في 2.63 — كان يقبل هاشات SHA-256 القديمة الضعيفة بلا ملح؛
// كل التحقق الحي يمر عبر verifySecret الأقوى، وبقايا hashPin تراثية لسلسلة التدقيق فقط)

// ─── صلاحيات الأدوار (RBAC) ───
// كل موظف له PIN خاص ودور وظيفي؛ عند فتح التطبيق به يرى الأقسام المسموحة لدوره فقط.
// المالك (رقم قفل التطبيق) بصلاحيات كاملة دائماً ولا يُقفل أبداً من المصفوفة.
// القاعدة الحاكمة: الرفض الافتراضي — ما لم يُمنح صراحةً في المصفوفة (أو الافتراضيات) يُمنع.
export const VIEW_PERMISSIONS = [
  { key: 'dashboard', label: 'لوحة التحكم' },
  { key: 'pos', label: 'الكاشير' },
  { key: 'sales', label: 'المبيعات' },
  { key: 'products', label: 'الأصناف' },
  { key: 'inventory', label: 'المخزون' },
  { key: 'purchases', label: 'المشتريات' },
  { key: 'people', label: 'الأشخاص' },
  { key: 'employees', label: 'الموظفون' },
  { key: 'finance', label: 'الخزنة' },
  { key: 'reports', label: 'التقارير' },
  { key: 'settings', label: 'الإعدادات' },
];
const roleOnly = (...keys) => Object.fromEntries(VIEW_PERMISSIONS.map((pp) => [pp.key, keys.includes(pp.key)]));
export const ROLE_DEFAULTS = {
  'مدير': roleOnly(...VIEW_PERMISSIONS.map((pp) => pp.key)),
  'كاشير': roleOnly('dashboard', 'pos', 'sales'),
  'أمين مخزن': roleOnly('dashboard', 'products', 'inventory', 'purchases'),
  'محاسب': roleOnly('dashboard', 'sales', 'people', 'finance', 'reports'),
  'عامل توصيل': roleOnly('dashboard', 'people'),
  'بائع': roleOnly('dashboard', 'pos', 'sales', 'people'),
};
export const ROLE_NAMES = Object.keys(ROLE_DEFAULTS);

export function normalizeRoleMatrix(raw) {
  const out = {};
  for (const role of ROLE_NAMES) {
    out[role] = { ...ROLE_DEFAULTS[role] };
    const src = raw && typeof raw === 'object' ? raw[role] : null;
    if (src && typeof src === 'object') {
      for (const pp of VIEW_PERMISSIONS) if (typeof src[pp.key] === 'boolean') out[role][pp.key] = src[pp.key];
    }
  }
  return out;
}

export function roleCan(role, perm, matrix) {
  if (!role) return true; // مالك التطبيق: كامل الصلاحيات دائماً
  const m = normalizeRoleMatrix(matrix);
  if (!m[role]) return perm === 'dashboard'; // دور غير معروف: الحد الأدنى فقط
  return !!m[role][perm];
}

export function firstAccessibleView(role, matrix) {
  const order = ['dashboard', 'pos', 'sales', 'products', 'inventory', 'purchases', 'people', 'finance', 'reports', 'employees', 'settings'];
  return order.find((v) => roleCan(role, v, matrix)) || 'dashboard';
}

// إيجاد الموظف النشط صاحب PIN المدخل (v2 مملّح أو تراثي يُرقّى عند الدخول)
export function employeeByPin(db, pin) {
  const p = String(pin ?? '');
  if (!p) return null;
  return (db?.employees || []).find((e) => e && e.active !== false && e.pin && verifySecret(p, e.pin)) || null;
}
