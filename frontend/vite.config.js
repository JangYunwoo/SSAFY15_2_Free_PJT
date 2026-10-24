import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 개발 서버: /api 요청과 /ws(멀티플레이 WebSocket)는 Spring Boot 로 넘김.
// 8080 이 이미 다른 프로그램에 잡혀 있으면 BACKEND_PORT 로 바꿔 띄운다.
//   BACKEND_PORT=18080 npm run dev
const backendPort = process.env.BACKEND_PORT || '8080';
const backendHost = process.env.BACKEND_HOST || 'localhost';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    port: 5173,
    proxy: {
      '/furniture-test': 'http://127.0.0.1:8091',
      '/api': `http://${backendHost}:${backendPort}`,
      '/ws': { target: `ws://${backendHost}:${backendPort}`, ws: true },
    },
    // 상점 목록(../shared/items.json)을 백엔드와 같이 씀
    fs: { allow: ['..'] },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    // 관리자 콘솔은 게임과 따로 묶는다 (/admin/ · three.js 를 안 불러옴) · F1 그랑프리는 독립 페이지 (/f1/, 센터가 iframe 으로)
    rollupOptions: { input: { main: 'index.html', admin: 'admin/index.html', f1: 'f1/index.html' } },
  },
});
