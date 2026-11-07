import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';

// 🐞 버그 신고에 붙는 빌드 버전 (CI 가 VITE_BUILD_VERSION 을 주면 그대로, 아니면 git 커밋 · 날짜)
if (!process.env.VITE_BUILD_VERSION) {
  let sha = 'dev';
  try { sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* git 없는 빌드 */ }
  process.env.VITE_BUILD_VERSION = `${sha} ${new Date().toISOString().slice(0, 10)}`;
}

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
      '/fps-api': `http://127.0.0.1:${process.env.FPS_PORT || '5280'}`,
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
    // gzip 크기 계산을 건너뛴다 (큰 청크가 많아 배포 빌드 시간을 꽤 먹는다 · 결과물은 같음)
    reportCompressedSize: false,
    // 관리자 콘솔은 게임과 따로 묶는다 (/admin/ · three.js 를 안 불러옴) · F1 그랑프리는 독립 페이지 (/f1/, 센터가 iframe 으로)
    rollupOptions: { input: { main: 'index.html', casinoLounge: 'casino-lounge.html', admin: 'admin/index.html', f1: 'f1/index.html', battlePlay:'battle-play.html', battleReview:'battle-review.html', battleStudy:'battle-study.html', fpsPrototype:'fps-prototype.html', fpsOnline:'fps-online.html' } },
  },
});
