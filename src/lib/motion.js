// ─── لغة حركة موحدة (2.64) — نفس منحنيات CSS القائمة بالضبط، في مكان واحد ───
// المراجع الحالية في styles.css: --ease-out ‏cubic-bezier(.22,1,.36,1)‏ (easeOutQuint)،
// ‏toastIn ‏(.25,1.25,.4,1)، ‏sheetUp ‏(.3,.9,.3,1.12)، ‏riseIn ‏(.25,.9,.3,1.05).
// كل منحنى يُعرَّف كنقاط تحكم واحدة، ومنها تُشتق: مصفوفة Motion، نص CSS، ودالة bezier-easing.
import bezierEasing from 'bezier-easing';

const POINTS = {
  // الأساسي في كل التطبيق (--ease-out)
  outQuint: [0.22, 1, 0.36, 1],
  // وهج خفيف مرن — إشعارات وبطاقات تفاعلية (toastIn)
  backSoft: [0.25, 1.25, 0.4, 1],
  // صعود ورقة سفلية بنابض بصري (sheetUp)
  sheet: [0.3, 0.9, 0.3, 1.12],
  // دخول ناعم بلمسة مرنة (riseIn)
  rise: [0.25, 0.9, 0.3, 1.05],
  // دخول/خروج متوازن للمودالات
  inOut: [0.65, 0, 0.35, 1],
};

export const EASE = {
  outQuint: POINTS.outQuint,
  backSoft: POINTS.backSoft,
  sheet: POINTS.sheet,
  rise: POINTS.rise,
  inOut: POINTS.inOut,
};

// دوال جاهزة (bezier-easing) لمن يحتاج حساب قيمة لحظية — ونصوص CSS بنفس النقاط
export const easeFn = Object.fromEntries(
  Object.entries(POINTS).map(([k, [a, b, c, d]]) => [k, bezierEasing(a, b, c, d)]),
);
export const easeCss = Object.fromEntries(
  Object.entries(POINTS).map(([k, p]) => [k, `cubic-bezier(${p.join(', ')})`]),
);

// مدد موحدة (تطابق --dur-fast/--dur-med القائمتين + درجة أبطأ للافتات)
export const DUR = { fast: 0.15, med: 0.28, slow: 0.38 };

// نوابض Motion مضبوطة بإحساس مؤسسي هادئ (لا قفز مفرط)
export const SPRING = {
  panel: { type: 'spring', stiffness: 300, damping: 30, mass: 0.9 },   // لوحة جنة والمودالات
  soft: { type: 'spring', stiffness: 260, damping: 28, mass: 1 },      // دخولات عامة
  tap: { type: 'spring', stiffness: 500, damping: 24, mass: 0.6 },     // لمس الأزرار
  toast: { type: 'spring', stiffness: 380, damping: 30, mass: 0.85 },  // إشعارات
};

// توقيتات NumberFlow (EffectTiming) — متسقة مع منحنيات النظام
export const nfTiming = (fast = false) => ({
  spinTiming: { duration: fast ? 300 : 650, easing: easeCss.outQuint },
  transformTiming: { duration: fast ? 300 : 650, easing: easeCss.outQuint },
  opacityTiming: { duration: fast ? 180 : 320, easing: 'ease-out' },
});
