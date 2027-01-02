import React from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import App from './App.jsx';
import { applyUiPrefs } from './lib/uiPrefs.js';
import './styles.css';

// تفضيلات الواجهة (حجم نص/كثافة/حركة/لمس) تُطبَّق قبل أول رسم حتى لا يحدث أي وميض تخطيط
applyUiPrefs();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </React.StrictMode>
);

// عند التشغيل من حزمة تحديث OTA (داخل APK) نلغي أي SW مسجل حتى لا يتداخل مع الحزمة الجديدة —
// الحزمة نفسها محدثة دائماً فلا حاجة للتخزين المؤقت. في الويب العادي SW يعمل كالمعتاد.
const isOtaBundle = window.location.pathname.includes('/updates/');
if ('serviceWorker' in navigator) {
  if (isOtaBundle) {
    navigator.serviceWorker.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}
