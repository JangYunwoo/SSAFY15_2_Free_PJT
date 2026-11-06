import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.PLAYWRIGHT_MODULE || 'C:/Users/SSAFY/Desktop/rea/node_modules/playwright-core/index.mjs';
const { chromium } = await import(isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const routes = new Map(await Promise.all([
  ['/trajectory-view.js', '../src/game/fps/trajectory-view.js'],
  ['/three.module.js', '../node_modules/three/build/three.module.js'],
  ['/three.core.js', '../node_modules/three/build/three.core.js'],
].map(async ([route, path]) => [route, await readFile(new URL(path, import.meta.url))])));
const server = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end('<!doctype html><script type="importmap">{"imports":{"three":"/three.module.js"}}</script>');
  } else if (routes.has(request.url)) {
    response.writeHead(200, { 'Content-Type': 'text/javascript' }); response.end(routes.get(request.url));
  } else { response.writeHead(404); response.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--no-proxy-server'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const results = await page.evaluate(async () => {
    const THREE = await import('three'), { TrajectoryView } = await import('/trajectory-view.js');
    const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
    renderer.setSize(320, 320); renderer.setPixelRatio(1);
    document.body.append(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(78, 1, .05, 20); camera.position.y = 1.6;
    const gl = renderer.getContext(), pixels = new Uint8Array(320 * 320 * 4);
    const results = [];
    const countPixels = () => {
      gl.readPixels(0, 0, 320, 320, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let dark = 0, gold = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        if (Math.abs(r - 36) <= 2 && Math.abs(g - 75) <= 2 && Math.abs(b - 60) <= 2) dark++;
        if (Math.abs(r - 255) <= 2 && Math.abs(g - 211) <= 2 && Math.abs(b - 108) <= 2) gold++;
      }
      return { dark, gold };
    };
    for (const order of ['guide-first', 'wall-first']) {
      const scene = new THREE.Scene(); scene.background = new THREE.Color('#d7e7df');
      let view, wall;
      const makeWall = () => {
        wall = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshBasicMaterial({ color: '#e9dec8' }));
        wall.position.set(0, 1.6, -2); scene.add(wall);
      };
      if (order === 'guide-first') { view = new TrajectoryView(scene); makeWall(); }
      else { makeWall(); view = new TrajectoryView(scene); }
      const preview = { weaponId: 'lob_bomb',
        points: [{ x: -.3, y: 1.4, z: -.6 }, { x: -.15, y: 1.6, z: -1.1 }, { x: 0, y: 1.6, z: -2 }],
        firstContact: { position: { x: 0, y: 1.6, z: -2 }, normal: { x: 0, y: 0, z: 1 } } };
      view.update(preview, camera, 320); renderer.render(scene, camera);
      const visible = countPixels();
      wall.position.z = -.5; renderer.render(scene, camera);
      const occluded = countPixels();
      wall.position.z = -2; view.update(null, camera, 320); renderer.render(scene, camera);
      const cancelled = countPixels();
      results.push({ order, visible, occluded, cancelled, glError: gl.getError() });
      view.dispose(); wall.geometry.dispose(); wall.material.dispose();
    }
    renderer.dispose(); renderer.domElement.remove();
    return results;
  });
  console.log(JSON.stringify({ method: 'Chrome WebGL readPixels with the actual TrajectoryView', results, errors }, null, 2));
  assert.deepEqual(errors, []);
  for (const result of results) {
    assert.ok(result.visible.dark >= 100, `${result.order} renders the dark guide over the opaque wall`);
    assert.ok(result.visible.gold >= 80, `${result.order} renders the gold endpoint over the opaque wall`);
    assert.deepEqual(result.occluded, { dark: 0, gold: 0 }, 'nearer opaque geometry still occludes the guide');
    assert.deepEqual(result.cancelled, { dark: 0, gold: 0 }, 'cancellation clears every guide pixel');
    assert.equal(result.glError, 0);
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
