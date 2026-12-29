// حزمة تحديث OTA: يحوّل dist/ إلى zip مدمج + بيان ota.json ببصمة SHA-256.
// يُشغَّل بعد كل build وقبل firebase deploy حتى يلتقط APK آخر نسخة لاسلكياً:
//   npm run build:ota
// ثم يرفع Hosting الملفات: /ota.json + /ota/bundle-<version>.zip
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';

const root = process.cwd();
const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist غير موجود — شغّل npm run build أولاً');
  process.exit(1);
}
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const zip = new JSZip();

const walk = (dir, rel = '') => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (rel === '' && (entry.name === 'ota' || entry.name === 'ota.json')) continue;
    const full = path.join(dir, entry.name);
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walk(full, r);
    else if (entry.isFile()) zip.file(r, fs.readFileSync(full));
  }
};
walk(dist);

const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
const fname = `bundle-${version}.zip`;
fs.mkdirSync(path.join(dist, 'ota'), { recursive: true });
fs.writeFileSync(path.join(dist, 'ota', fname), buf);
const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
const manifest = { version, url: `ota/${fname}`, sha256, size: buf.length, builtAt: new Date().toISOString() };
fs.writeFileSync(path.join(dist, 'ota.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`OTA ${version}: ota/${fname} (${(buf.length / 1024).toFixed(0)}KB) sha256=${sha256.slice(0, 12)}…`);
