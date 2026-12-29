import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
const pkgVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig({
  // الحزمة واحدة مقصودة (تشمل كتالوج الأصناف) وتُخزّن بمخبأ SW الطويل — حد التحذير مضبوط عليها
  build: { chunkSizeWarningLimit: 1700 },
  define: { 'import.meta.env.APP_VERSION': JSON.stringify(pkgVersion) },
  plugins: [react()],
  base: './',
  server: { host: '0.0.0.0', port: 5173, allowedHosts: true },
  preview: { host: '0.0.0.0', port: 4173, allowedHosts: true },
});
