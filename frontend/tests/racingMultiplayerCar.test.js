import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
const dir = mkdtempSync(join(root, 'node_modules/.cache/racing-multi-car-'));
const out = join(dir, 'center.mjs');
await build({
  entryPoints: [join(root, 'src/racing/center/RacingCenter.ts')],
  bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
  loader: { '.css': 'empty' },
  alias: { racing: join(root, 'src/racing') },
  define: { 'import.meta.env': '{}', 'import.meta.glob': '__testGlob' },
  banner: { js: 'const __testGlob = () => ({});' },
  plugins: [{ name: 'session-boundary', setup(b) {
    b.onResolve({ filter: /(?:core\/RacingSession|net\/NetRace|drawing3d\/chassis\.js)$/ }, (args) => ({ path: args.path, namespace: 'test-boundary' }));
    b.onLoad({ filter: /.*/, namespace: 'test-boundary' }, ({ path }) => ({ contents:
      path.endsWith('RacingSession')
        ? 'export const RacingSession = { create: (...args) => globalThis.__createRacingSession(...args) };'
        : path.endsWith('NetRace') ? 'export class NetRace { constructor(client, owned) { this.client = client; this.owned = owned; } }'
          : 'export const mountBody = model => ({ mounted: model });',
    }));
  } }],
});
const { RacingCenter } = await import(pathToFileURL(out).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('AI 차량 선택 카드에서 내부 모델 코드를 숨기고 선택 동작을 유지한다', () => {
  const center = Object.create(RacingCenter.prototype);
  Object.assign(center, {
    selection: { drawn: null },
    drawnList: [
      { id: 'asset-1', source: 'asset', name: 'open-common', thumbnailUrl: '/burger.png', colors: [] },
      { id: 'asset-2', source: 'asset', name: '햄버거 차', thumbnailUrl: '/burger2.png', colors: [] },
    ],
  });
  const html = center.designBody();
  assert.doesNotMatch(html, /open-common/);
  assert.match(html, /data-act="look:asset:asset-1"/);
  assert.match(html, /rc-look-with-thumb/);
  assert.match(html, /\/burger\.png/);
  assert.match(html, /내 차량/);
  assert.match(html, /햄버거 차/);
});

for (const [label, carKey, model, expected, remoteKey = 'drawn:remote', remoteAsset = false] of [
  ['선택한 내 차', 'drawn:mine', { id: 'mesh' }, true],
  ['기본 차량', 'default', { id: 'mesh' }, false],
  ['서버가 다른 내 차를 확정', 'drawn:other', { id: 'mesh' }, false],
  ['모델 로딩 실패', 'drawn:mine', null, false],
  ['원격 AI 차량', 'default', null, false, 'asset:remote', true],
  ['원격 AI 차량 로딩 실패', 'default', null, false, 'asset:remote', false],
]) {
  test(`멀티 출발: ${label}`, async () => {
    // 실제 센터 출발 경로를 실행하고 WebGL 세션 생성 경계에서 옵션을 확인한다.
    const center = Object.create(RacingCenter.prototype);
    const look = { type: 'human' };
    const me = { id: 'me', slot: 1, nickname: '나', carId: 'f1-ferrari', carKey, stats: null };
    const other = { id: 'other', slot: 0, nickname: '친구', carId: me.carId, carKey: remoteKey };
    const remoteModel = remoteKey.startsWith('drawn:') && carKey !== 'default' ? { id: 'remote-mesh' } : null;
    let loaded = false;
    const client = { room: { id: 'room', me: 'me', host: 'other', tier: 'diamond', mapId: 'monza', laps: 3, code: 'ABCDEF', kind: 'ARCADE', players: [me, other] }, loaded() { loaded = true; } };
    Object.assign(center, {
      room: client, selection: { drawn: { id: 'mine', model }, quality: 'low' },
      opts: { look: () => look }, loadToken: 0, container: {},
      endSession() {}, show() {}, raceNpcs: async () => ({ crowdLooks: [] }),
      activeLivery: () => ({ color: 0xff0000 }),
      remoteDrawnModel: async (roomId, playerId) => {
        assert.equal(roomId, client.room.id);
        assert.equal(playerId, other.id);
        return remoteModel;
      },
      remoteAssetBody: async (roomId, playerId) => {
        assert.equal(roomId, client.room.id);
        assert.equal(playerId, other.id);
        return remoteAsset ? () => ({ asset: 'remote' }) : null;
      },
    });
    let options;
    let started = false;
    globalThis.__createRacingSession = async (_, opts) => {
      options = opts;
      return { root: { classList: { add() {} } }, async prepare() {}, start() { started = true; } };
    };
    try {
      await center.startNetRace(client);
      assert.ok(options, '멀티 주행 세션 생성');
      assert.equal(typeof options.drawnBody === 'function', expected);
      if (expected) assert.deepEqual(options.drawnBody(), { mounted: model });
      else assert.equal(options.drawnBody, null);
      assert.equal(options.driverLook, look);
      assert.equal(options.carId, me.carId);
      assert.equal(options.assistProfile, 'F1_RAW');
      assert.deepEqual(options.grid.map(g => g.driver), ['remote', 'me']);
      if (remoteAsset) assert.deepEqual(options.grid[0].drawnBody(), { asset: 'remote' });
      else if (remoteModel) assert.deepEqual(options.grid[0].drawnBody(), { mounted: remoteModel });
      else assert.equal(options.grid[0].drawnBody, null);
      assert.ok(loaded && started, '로딩 완료 후 주행 시작');
    } finally {
      delete globalThis.__createRacingSession;
    }
  });
}
