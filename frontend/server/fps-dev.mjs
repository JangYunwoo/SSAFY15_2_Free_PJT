import { createServer } from 'vite';
import { startFpsServer } from './fps-server.mjs';

const host = process.env.FPS_HOST || '127.0.0.1';
const apiPort = Number(process.env.FPS_PORT || 5280);
const webPort = Number(process.env.FPS_WEB_PORT || 5278);
const allowedOrigins = [`http://127.0.0.1:${webPort}`, `http://localhost:${webPort}`, ...(process.env.FPS_ALLOWED_ORIGINS || '').split(',').filter(Boolean)];
const api = await startFpsServer({ host, port:apiPort, allowedOrigins, internalPort:Number(process.env.FPS_INTERNAL_PORT || 5281) });
const web = await createServer({ cacheDir:'node_modules/.vite-fps-online', server:{host,port:webPort,strictPort:true,proxy:{'/fps-api':{target:`http://127.0.0.1:${apiPort}`,changeOrigin:false}}} });
try { await web.listen(); }
catch(error) { await api.close(); throw error; }
console.log(`FPS duel: http://${host}:${webPort}/fps-online.html`);
console.log(`Authoritative FPS API: ${api.url}`);
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await web.close(); await api.close();
}
process.once('SIGINT',close); process.once('SIGTERM',close);
