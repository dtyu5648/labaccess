import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
// 상대 경로로 빌드해 GitHub Pages의 저장소 하위 경로에서도 열린다.
export default defineConfig(({ command }) => ({
  base: './', plugins: [react(), ...(command === 'serve' ? [{ name: 'dev-no-csp', transformIndexHtml: (h: string) => h.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '') }] : [])],
  build: { target: 'es2022', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  // 충돌을 여러 방향으로 푸는 시험은 느린 CI에서 기본 제한 5초를 넘는다. 확인하는 내용은 그대로다.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30000 },
}) as any);
