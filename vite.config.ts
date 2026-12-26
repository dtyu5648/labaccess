import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
// 상대 경로로 빌드해 GitHub Pages의 저장소 하위 경로에서도 열린다.
export default defineConfig(({ command }) => ({
  base: './', plugins: [react(), ...(command === 'serve' ? [{ name: 'dev-no-csp', transformIndexHtml: (h: string) => h.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '') }] : [])],
  build: { target: 'es2022', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.ts'] },
}) as any);
