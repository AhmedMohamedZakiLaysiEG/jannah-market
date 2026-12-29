// ─── قفل التطبيق برقم سري (App Lock) ───
// رادع عملي على مستوى الجهاز: الرقم السري يُخزَّن كهاش فقط (لا النص الصريح)،
// ويُطلب عند فتح التطبيق في جلسة جديدة. لا يُستخدم لحماية بيانات خادمية —
// المزامنة السحابية محمية أصلاً بكود المتجر السري 128-بت.
export function hashPin(pin) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = String(pin ?? '');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export const verifyPin = (pin, hash) => !!hash && hashPin(pin) === hash;
