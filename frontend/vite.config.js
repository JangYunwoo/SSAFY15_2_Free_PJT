import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 개발 서버: /api 요청은 Spring Boot(8080)로 넘김
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8080' },
    // 상점 목록(../shared/items.json)을 백엔드와 같이 씀
    fs: { allow: ['..'] },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
