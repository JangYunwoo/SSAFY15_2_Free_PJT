import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { resolve, join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(option('output', '../tmp/casino-entry-benchmark'));
const port = Number(option('port', '5193'));
const debugPort = Number(option('debug-port', '9413'));
const label = option('build', null);
const downloadMbps = Number(option('download-mbps', '0'));
const latencyMs = Number(option('latency-ms', '0'));
assert.ok(Number.isFinite(downloadMbps) && downloadMbps >= 0 && Number.isFinite(latencyMs) && latencyMs >= 0, 'Network limits are nonnegative numbers');
mkdirSync(output, { recursive: true });
if (label) {
  const sourceRef = option('source-ref', null);
  const modules = ['casinoAssetStudy.js', 'casinoDesign.js', 'casinoFloorLayout.js', 'casinoRouletteArt.js', 'casinoRouletteInstallation.js'];
  const sources = new Map(modules.map(name => {
    const path = join(root, 'src/game', name);
    const source = sourceRef ? execFileSync('git', ['show', sourceRef + ':frontend/src/game/' + name], { cwd: root, encoding: 'utf8' }) : readFileSync(path, 'utf8');
    return [path, source];
  }));
  await build({ configFile: false, root, base: '/', publicDir: false, plugins: [{ name: 'casino-entry-source', load(id) { return sources.get(resolve(id)); } }], build: {
    target: 'es2022', outDir: join(output, label), emptyOutDir: true, reportCompressedSize: false,
    sourcemap: true, minify: true, rollupOptions: { input: join(root, 'tests/fixtures/casino-entry.html') },
  } });
  writeFileSync(join(output, label, 'measurement-sources.json'), JSON.stringify(Object.fromEntries(sources), null, 2));
  process.exit(0);
}
const chromePath = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
assert.ok(chromePath, 'Chrome exists');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.json': 'application/json' };
let serving = option('side', 'baseline');
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const relative = path === '/' ? 'tests/fixtures/casino-entry.html' : path.slice(1);
  if (relative.split(/[\\\\/]/).includes('..')) { response.writeHead(400); response.end(); return; }
  const file = [join(output, serving, relative), join(root, 'public', relative)].find(existsSync);
  if (!file) { response.writeHead(404); response.end(relative); return; }
  const body = readFileSync(file);
  response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'public, max-age=3600' });
  response.end(body);
});
await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cpuSnapshot = () => cpus().map(cpu => ({ ...cpu.times }));
function cpuLoad(before) {
  return cpus().map((cpu, index) => {
    const delta = Object.fromEntries(Object.entries(cpu.times).map(([key, value]) => [key, value - before[index][key]]));
    const total = Object.values(delta).reduce((sum, value) => sum + value, 0);
    return Number((100 * (1 - delta.idle / total)).toFixed(1));
  });
}
async function run(side, index, profile) {
  serving = side;
  const profileDirectory = mkdtempSync(join(tmpdir(), 'casino-entry-'));
  const chrome = spawn(chromePath, [`--remote-debugging-port=${debugPort}`, `--user-data-dir=${profileDirectory}`, '--enable-automation', '--headless=new', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=1280,720', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let socket, sessionId, sequence = 0, ownsBrowser = false;
  const pending = new Map(), errors = [], failedRequests = [];
  const requests = new Map(), network = [];
  function send(method, params = {}, session = sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 120000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) }));
    });
  }
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  try {
    for (let retry = 0; retry < 100; retry++) {
      try {
        const info = await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json();
        socket = new WebSocket(info.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
        break;
      } catch { await sleep(200); }
    }
    assert.ok(socket, 'Chrome starts');
    socket.onmessage = ({ data }) => {
      const packet = JSON.parse(data);
      if (packet.id) {
        const item = pending.get(packet.id); if (!item) return;
        clearTimeout(item.timer); pending.delete(packet.id);
        if (packet.error) item.reject(new Error(packet.error.message)); else item.resolve(packet.result);
      } else if (packet.sessionId === sessionId) {
        if (packet.method.startsWith('Network.') && packet.params.requestId) network.push({ method: packet.method, ...packet.params });
        if (packet.method === 'Runtime.exceptionThrown') errors.push(packet.params.exceptionDetails.exception?.description ?? packet.params.exceptionDetails.text);
        if (packet.method === 'Runtime.consoleAPICalled' && packet.params.type === 'error') errors.push(packet.params.args.map(arg => arg.value ?? arg.description).join(' '));
        if (packet.method === 'Network.requestWillBeSent') requests.set(packet.params.requestId, packet.params.request.url);
        if (packet.method === 'Network.loadingFailed') failedRequests.push({ url: requests.get(packet.params.requestId), error: packet.params.errorText, canceled: packet.params.canceled, type: packet.params.type });
        if (packet.method === 'Network.responseReceived' && packet.params.response.status >= 400 && !packet.params.response.url.endsWith('/favicon.ico')) failedRequests.push({ url: packet.params.response.url, status: packet.params.response.status });
      }
    };
    const commandLine = await send('Browser.getBrowserCommandLine', {}, null);
    assert.ok(commandLine.arguments.includes('--user-data-dir=' + profileDirectory), 'CDP belongs to this fresh Chrome process');
    ownsBrowser = true;
    const target = await send('Target.createTarget', { url: 'about:blank' }, null);
    sessionId = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }, null)).sessionId;
    await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
    if (downloadMbps > 0) await send('Network.emulateNetworkConditions', { offline: false, latency: latencyMs, downloadThroughput: downloadMbps * 1000000 / 8, uploadThroughput: downloadMbps * 1000000 / 8 });
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    for (let retry = 0; retry < 200; retry++) {
      if (await evaluate('typeof window.runCasinoEntry === "function"')) break;
      await sleep(100);
    }
    assert.ok(await evaluate('typeof window.runCasinoEntry === "function"'), 'Fixture ready');
    if (profile) { await send('Profiler.enable'); await send('Profiler.start'); }
    const cpuBefore = cpuSnapshot();
    const result = await evaluate(`runCasinoEntry(${args.includes('--first-person')})`);
    result.cpuLoadPerCore = cpuLoad(cpuBefore);
    if (profile) writeFileSync(join(output, `${side}-profile.cpuprofile`), JSON.stringify((await send('Profiler.stop')).profile));
    const screenshot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(output, `${side}-${index}.png`), Buffer.from(screenshot.data, 'base64'));
    if (args.includes('--inspect')) {
      const views = { table: [[7, 4, -.5], [7, 1.5, -4]], roulette: [[-8, 3, -6], [-10, 2, -11.3]], sofa: [[-8, 2.8, 7.8], [-10.5, 1, 10.25]], cashier: [[0, 3, -9], [0, 2, -14]] };
      for (const [name, [position, target]] of Object.entries(views)) {
        await evaluate(`inspectCasinoView(${JSON.stringify(position)}, ${JSON.stringify(target)})`);
        const capture = await send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(output, `${side}-${name}.png`), Buffer.from(capture.data, 'base64'));
      }
    }
    result.errors = errors.filter(error => !error.includes('favicon.ico'));
    result.completedCancellations = failedRequests.filter(failure => {
      if (failure.error !== 'net::ERR_ABORTED' || !failure.canceled) return false;
      const request = network.find(event => event.method === 'Network.requestWillBeSent' && event.request.url === failure.url);
      const events = network.filter(event => event.requestId === request?.requestId);
      const response = events.find(event => event.method === 'Network.responseReceived')?.response;
      const bytes = events.reduce((total, event) => total + (event.dataLength || 0), 0);
      const expected = result.resources.find(resource => resource.name === new URL(failure.url).pathname)?.bytes;
      return response?.status === 200 && bytes > 0 && bytes === expected;
    });
    result.failedRequests = failedRequests.filter(failure => !result.completedCancellations.includes(failure));
    writeFileSync(join(output, `${side}-${index}-network.json`), JSON.stringify(network, null, 2));
    result.network = { downloadMbps, latencyMs, freshProfile: true, httpCache: 'normal' };
    result.assetTransferBytes = result.resources.reduce((total, resource) => total + resource.transferBytes, 0);
    result.cdpFinishedBytes = network.filter(event => event.method === 'Network.loadingFinished').reduce((total, event) => total + event.encodedDataLength, 0);
    result.browserProcessId = chrome.pid;
    result.side = side; result.index = index; result.profile = profile;
    writeFileSync(join(output, `${side}-${index}.json`), JSON.stringify(result, null, 2));
    assert.deepEqual(result.failures, [], 'No missing casino assets');
    assert.deepEqual(result.missingTextures, [], 'All materials have decoded textures');
    assert.deepEqual(result.errors, [], 'No browser runtime errors');
    assert.deepEqual(result.failedRequests, [], 'All asset requests succeed');
    assert.equal(result.floorModels.length, 6, 'Five game models and decor exist');
    assert.ok(result.frame.triangles > 0 && result.counts.texturedMeshes > 0, 'Loaded assets render');
    console.log(JSON.stringify({ side, index, totalMs: result.totalMs, constructMs: result.constructMs, loadMs: result.loadMs, compileMs: result.compileMs, firstFrameMs: result.firstFrameMs, counts: result.counts, assetTransferBytes: result.assetTransferBytes, errors: result.errors.length, completedCancellations: result.completedCancellations.length, warmedPrograms: result.warmedPrograms, renderedPrograms: result.renderedPrograms, cpuMean: result.cpuLoadPerCore.reduce((a, b) => a + b) / result.cpuLoadPerCore.length }));
    return result;
  } finally {
    if (socket?.readyState === 1) {
      if (ownsBrowser) socket.send(JSON.stringify({ id: ++sequence, method: 'Browser.close' }));
      socket.close();
    }
    if (!ownsBrowser && chrome.exitCode === null) chrome.kill();
    for (const item of pending.values()) clearTimeout(item.timer);
    let stopped = false;
    for (let retry = 0; retry < 100; retry++) {
      let endpointAlive = false;
      try { if (ownsBrowser) await fetch(`http://127.0.0.1:${debugPort}/json/version`, { signal: AbortSignal.timeout(300) }); endpointAlive = ownsBrowser; } catch {}
      if (!endpointAlive && (chrome.exitCode !== null || chrome.signalCode !== null)) { stopped = true; break; }
      if (retry === 30 && chrome.exitCode === null) chrome.kill();
      await sleep(100);
    }
    assert.ok(stopped, 'Owned Chrome process and debug endpoint exited');
  }
}
try {
  const results = [];
  if (args.includes('--profile') || args.includes('--single')) results.push(await run(serving, args.includes('--profile') ? 'profile' : 'single', args.includes('--profile')));
  else for (let index = 1; index <= Number(option('runs', '5')); index++) for (const side of ['baseline', 'candidate']) results.push(await run(side, index, false));
  if (results.length > 1) {
    const expected = results[0].counts;
    for (const result of results) for (const key of Object.keys(expected)) assert.equal(result.counts[key], expected[key], 'Scene ' + key + ' is unchanged');
    const summary = Object.fromEntries(['baseline', 'candidate'].map(side => {
      const samples = results.filter(result => result.side === side).map(result => result.totalMs).sort((a, b) => a - b);
      return [side, { medianMs: samples[Math.floor(samples.length / 2)], minMs: samples[0], maxMs: samples.at(-1), runs: samples.length }];
    }));
    writeFileSync(join(output, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
  }
  if (results.length > 1) writeFileSync(join(output, 'runs.json'), JSON.stringify({ capturedAt: new Date().toISOString(), cores: cpus().length, cpu: cpus()[0].model, results }, null, 2));
} finally { server.close(); }
