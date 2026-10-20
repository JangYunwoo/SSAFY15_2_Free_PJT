import http from 'node:http';
import { readFile, writeFile, mkdir, readdir, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { BASE_CREATURES, MAX_GENERATION, mixCreatures, imagePrompt, creatureSvg } from './creatures.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PNG_HEADER = Buffer.from('89504e470d0a1a0a', 'hex');
class GameError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
async function readJson(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new GameError(415, 'JSON 형식으로 요청해 주세요.');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > 4096) throw new GameError(413, '요청이 너무 커요. 동물 두 마리만 선택해 주세요.');
  }
  try { return JSON.parse(body); } catch { throw new GameError(400, '요청 내용을 읽을 수 없어요. 다시 시도해 주세요.'); }
}

export async function createGameServer({ dataDir = path.join(ROOT, 'data'), apiKey = process.env.OPENAI_API_KEY,
  model = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1.5', fetchImpl = fetch, timeoutMs = 120_000 } = {}) {
  await mkdir(dataDir, { recursive: true });
  const creatures = new Map(BASE_CREATURES.map(c => [c.id, c]));
  const pending = new Map();
  let aiBusy = false;
  // One metadata file per recipe avoids lost updates when different recipes finish together.
  for (const file of await readdir(dataDir)) {
    if (!/^[a-f0-9]{24}\.json$/.test(file)) continue;
    try {
      const c = JSON.parse(await readFile(path.join(dataDir, file), 'utf8'));
      if (c.id !== file.slice(0, -5) || !['demo', 'ai'].includes(c.source) || !Object.keys(c.genes).every(id => BASE_CREATURES.some(b => b.id === id))) throw Error('Invalid creature');
      await readFile(path.join(dataDir, `${c.id}.${c.source === 'ai' ? 'png' : 'svg'}`));
      creatures.set(c.id, c);
    } catch { console.warn(`건너뛴 도감 파일: ${file}`); }
  }

  async function generate(creature) {
    let bytes, extension;
    if (creature.source === 'demo') {
      bytes = Buffer.from(creatureSvg(creature)); extension = 'svg';
    } else {
      let response;
      try {
        response = await fetchImpl('https://api.openai.com/v1/images/generations', {
          method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
          body: JSON.stringify({ model, prompt: imagePrompt(creature), n: 1, size: '1024x1024',
            quality: 'low', background: 'transparent', output_format: 'png' }),
        });
      } catch (error) {
        throw new GameError(error.name === 'TimeoutError' || error.name === 'AbortError' ? 504 : 502,
          error.name === 'TimeoutError' || error.name === 'AbortError' ? '이미지 생성 시간이 초과됐어요. 잠시 후 다시 시도해 주세요.' : '이미지 생성 서버에 연결하지 못했어요. 네트워크를 확인해 주세요.');
      }
      // Provider error bodies may contain account details. Return only our own messages.
      if (!response.ok) {
        const status = response.status;
        throw new GameError(status === 429 ? 429 : 502, status === 401 || status === 403
          ? '이미지 생성 권한을 확인해 주세요. 서버의 API 키와 모델 접근 권한을 확인해야 해요.'
          : status === 429 ? '이미지 생성 한도에 도달했어요. 잔액이나 요청 한도를 확인한 뒤 다시 시도해 주세요.'
          : '이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
      let result;
      try { result = await response.json(); } catch { throw new GameError(502, '이미지 생성 응답을 읽을 수 없어요. 다시 시도해 주세요.'); }
      const encoded = result?.data?.[0]?.b64_json;
      if (typeof encoded !== 'string' || encoded.length > 28_000_000) throw new GameError(502, '올바른 이미지가 도착하지 않았어요. 다시 시도해 주세요.');
      bytes = Buffer.from(encoded, 'base64'); extension = 'png';
      if (!bytes.subarray(0, 8).equals(PNG_HEADER)) throw new GameError(502, '올바른 PNG 이미지가 도착하지 않았어요. 다시 시도해 주세요.');
      creature.model = model;
    }
    creature.image = `/art/${creature.id}.${extension}`;
    // Publish metadata only after the complete image has been written.
    await writeFile(path.join(dataDir, `${creature.id}.${extension}.tmp`), bytes);
    await rename(path.join(dataDir, `${creature.id}.${extension}.tmp`), path.join(dataDir, `${creature.id}.${extension}`));
    await writeFile(path.join(dataDir, `${creature.id}.json.tmp`), JSON.stringify(creature, null, 2));
    await rename(path.join(dataDir, `${creature.id}.json.tmp`), path.join(dataDir, `${creature.id}.json`));
    creatures.set(creature.id, creature);
    return creature;
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      // This prototype is local only. Block DNS rebinding and cross-site paid requests.
      const validHosts = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];
      if (!validHosts.includes(req.headers.host)) throw new GameError(403, '이 연구소는 로컬에서만 열 수 있어요.');
      if (req.headers.origin && !validHosts.some(host => req.headers.origin === `http://${host}`)) throw new GameError(403, '연구소 화면에서 다시 시도해 주세요.');
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'GET' && pathname === '/api/catalog') {
        return json(res, 200, { aiAvailable: Boolean(apiKey?.trim()), model, maxGeneration: MAX_GENERATION, creatures: [...creatures.values()] });
      }
      if (req.method === 'POST' && pathname === '/api/fuse') {
        const body = await readJson(req);
        if (!body || !['demo', 'ai'].includes(body.mode) || !Array.isArray(body.parents) || body.parents.length !== 2 || !body.parents.every(id => typeof id === 'string' && creatures.has(id))) {
          throw new GameError(400, '도감에서 동물 두 마리와 합성 방식을 선택해 주세요.');
        }
        if (body.parents[0] === body.parents[1]) throw new GameError(400, '서로 다른 동물 두 마리를 선택해 주세요.');
        const parents = body.parents.map(id => creatures.get(id));
        if (parents.some(p => p.generation >= MAX_GENERATION)) throw new GameError(400, `최대 ${MAX_GENERATION}세대까지 합성할 수 있어요. 다른 친구를 골라 주세요.`);
        const child = mixCreatures(parents, body.mode);
        if (creatures.has(child.id)) return json(res, 200, { creature: creatures.get(child.id), cached: true });
        if (pending.has(child.id)) return json(res, 200, { creature: await pending.get(child.id), cached: true });
        if (body.mode === 'ai' && !apiKey?.trim()) throw new GameError(503, '실제 AI 합성은 서버의 OPENAI_API_KEY 설정 후 사용할 수 있어요. 지금은 데모로 놀아 보세요.');
        if (body.mode === 'ai' && aiBusy) throw new GameError(429, '다른 친구를 만드는 중이에요. 완성된 뒤 다시 시도해 주세요.');
        if (body.mode === 'ai') aiBusy = true;
        const task = generate(child);
        pending.set(child.id, task);
        try { return json(res, 200, { creature: await task, cached: false }); }
        finally { pending.delete(child.id); if (body.mode === 'ai') aiBusy = false; }
      }
      if (req.method !== 'GET') throw new GameError(405, '지원하지 않는 요청이에요.');
      const base = BASE_CREATURES.find(c => pathname === c.image);
      if (base) {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
        return res.end(creatureSvg(base));
      }
      const art = /^\/art\/([a-f0-9]{24})\.(png|svg)$/.exec(pathname);
      let file, type;
      if (art && creatures.get(art[1])?.image === pathname) {
        file = path.join(dataDir, `${art[1]}.${art[2]}`); type = art[2] === 'png' ? 'image/png' : 'image/svg+xml';
      } else {
        const assets = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
        if (!Object.hasOwn(assets, pathname)) throw new GameError(404, '찾을 수 없는 페이지예요.');
        file = path.join(ROOT, 'public', assets[pathname][0]); type = assets[pathname][1];
      }
      const bytes = await readFile(file);
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': art ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(bytes);
    } catch (error) {
      json(res, error.status || 500, { message: error.status ? error.message : '저장소를 읽거나 기록하지 못했어요. 서버 폴더의 쓰기 권한을 확인해 주세요.' });
    }
  });
  server.requestTimeout = 150_000;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createGameServer();
  const port = Number(process.env.PORT || 4177);
  server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `${port} 포트가 사용 중이에요. .env의 PORT를 바꿔 주세요.` : error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`동물 합성 연구소: http://localhost:${port}\nAI 이미지: ${process.env.OPENAI_API_KEY?.trim() ? '사용 가능 (새 합성마다 API 사용료 발생)' : '키 미설정 · 무료 데모 가능'}`));
}
