// @covers frontend/src/game/npcs.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 레이싱 센터 준비 공간 (center/paddockLayout.ts · islandNpcs.ts): 사람은 피트 레인 · 차 몸통 · 카메라 시선에 서지 않고,
// 사람은 모두 섬 주민 — 주민 외형 그대로에 레이싱 슈트 · 헬멧(바이저 올림)만 입힌다.
const root = resolve(import.meta.dirname, '..');
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
const dir = mkdtempSync(join(root, 'node_modules/.cache/racing-paddock-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'src/racing/center/paddockLayout.ts'))};
export { pickNpcs, racingLook, crewLook, CLASS_PALETTES } from ${JSON.stringify(join(root, 'src/racing/center/islandNpcs.ts'))};
export { CAR_SPECS } from ${JSON.stringify(join(root, 'src/racing/vehicle/catalog/specs.ts'))};
export * as THREE from 'three';`);
const out = join(dir, 'paddock.mjs');
// 섬 코드(주민 명단 · 캐릭터)는 브라우저에서만 — 여기서는 명단 없이 고르기 · 차림 규칙만
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', nodePaths: [join(root, 'node_modules')], external: ['*game/npcs.js', '*game/character.js'] });
const P = await import(pathToFileURL(out).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const DIMS = Object.fromEntries(['kart', 'gt4', 'gt3', 'f1'].map((b) => [b, P.CAR_SPECS.find((s) => s.body === b).dims]));

test('모든 클래스 · 대수 · 사람 수에서 사람은 피트 레인 · 차 · 카메라 시선 밖', () => {
  for (const [body, dims] of Object.entries(DIMS)) {
    for (let count = 3; count <= 6; count++) {
      for (const per of [1, 2, 3]) {
        const L = P.paddockLayout(dims, count, per);
        assert.equal(L.cars.length, count, `${body} ${count}`);
        assert.equal(L.crew.length, count * per, `${body} crew`);
        assert.deepEqual(P.crewViolations(L, dims), [], `${body} count ${count} per ${per}`);
        assert.equal(L.cars.filter((c) => c.hero).length, 1);
        assert.equal(L.cars.find((c) => c.hero).x, 0, '고른 차는 가운데');
      }
    }
  }
});

test('차끼리 겹치지 않고 모두 그리드 칸(피트 레인 뒤)에 선다', () => {
  for (const [body, dims] of Object.entries(DIMS)) {
    const L = P.paddockLayout(dims, 6, 2);
    const xs = L.cars.map((c) => c.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= dims[1] + 1, `${body} 칸 간격`);
    for (const c of L.cars) assert.ok(c.z + dims[0] / 2 < L.lane.zMin, `${body} 차가 피트 레인 밖`);
    assert.ok(L.garageZ < -dims[0] / 2, '차고는 차 뒤');
    assert.ok(L.camera.pos[2] > L.lane.zMin, '카메라는 피트 레인 쪽에서 차를 봄');
  }
});

test('일부러 잘못 둔 사람은 검사에 걸린다', () => {
  const dims = DIMS.gt3;
  const L = P.paddockLayout(dims, 3, 1);
  const bad = { ...L, crew: [{ x: 0, z: (L.lane.zMin + L.lane.zMax) / 2, rotY: 0, pose: 'wait', slot: 0 }, { x: 0.2, z: 0.3, rotY: 0, pose: 'wait', slot: 0 }] };
  const v = P.crewViolations(bad, dims);
  assert.ok(v.some((x) => x.includes('pit lane')));
  assert.ok(v.some((x) => x.includes('overlaps car')));
});

const NPCS = [
  { code: 'kart', name: '부릉', tag: '#C9403F', look: { type: 'dog', fur: '#f0d2a8', shirt: '#e94b4b', accent: '#9a6a43', hat: 'none' } },
  { code: 'fish', name: '첨벙', tag: '#2F7FB8', look: { type: 'bear', fur: '#8a5a3c', shirt: '#ffc93c', hat: 'none' } },
  { code: 'runner', name: '모카', tag: '#D9708B', look: { type: 'bunny', fur: '#ffffff', shirt: '#ff9eb5', hat: 'none' } },
  { code: 'guide', name: '안내원 별이', tag: '#E8A33B', look: { type: 'human', skin: '#ffdcbf', shirt: '#ffd166', hat: 'none' } },
];

test('섬 주민 고르기: 같은 시드 = 같은 사람들, 다른 시드는 다른 순서, 빼달라는 주민은 빠짐', () => {
  const a = P.pickNpcs(NPCS, 3, 7), b = P.pickNpcs(NPCS, 3, 7);
  assert.deepEqual(a.map((x) => x.code), b.map((x) => x.code));
  assert.equal(new Set(a.map((x) => x.code)).size, 3, '3명은 겹치지 않음');
  assert.ok([1, 2, 3, 4, 5, 6, 8, 9].some((s) => P.pickNpcs(NPCS, 4, s).map((x) => x.code).join() !== P.pickNpcs(NPCS, 4, 7).map((x) => x.code).join()));
  assert.ok(P.pickNpcs(NPCS, 4, 1, ['kart']).every((x) => x.code !== 'kart'));
  assert.equal(P.pickNpcs(NPCS, 10, 1).length, 10, '모자라면 되풀이');
});

test('레이싱 차림: 주민 몸 · 얼굴 · 털은 그대로, 섬 옷장 레이싱 슈트 · 헬멧(바이저 올림)에 색만', () => {
  for (const n of NPCS) {
    const l = P.racingLook(n.look, 3, { palette: P.CLASS_PALETTES.f1, number: 7 });
    assert.equal(l.type, n.look.type);
    assert.equal(l.fur, n.look.fur);
    assert.equal(l.top, 'racing_suit');
    assert.equal(l.hat.startsWith('racing_helmet'), true);
    assert.equal(l.visorUp, true, '눈이 보이게 바이저를 올림');
    assert.equal(l.number, null, 'look.number 는 섬 캐릭터에서 등판 색(문자열) — 경기 번호는 raceNumber');
    assert.equal(l.raceNumber, 7);
    assert.ok(P.CLASS_PALETTES.f1.some(([m, t]) => l.topColors[0] === m && l.topColors[1] === t));
    assert.notEqual(l.hatColors[0], l.topColors[0], '헬멧과 슈트는 다른 색');
    const c = P.crewLook(n.look, 3);
    assert.equal(c.type, 'human', '정비사는 성인 사람 체형');
    assert.equal(c.hat.startsWith('racing_helmet'), true, '정비사는 안전 헬멧 착용');
    assert.equal(c.top, 'racing_suit');
  }
});

test('랭크전 서버 AI 이름(shared/racing-rank.json)은 모두 섬 주민 이름 (game/npcs.js HOSTS) — 화면 AI 와 순위표가 같은 주민', () => {
  const rank = JSON.parse(readFileSync(join(root, '../shared/racing-rank.json'), 'utf8'));
  const hosts = [...readFileSync(join(root, 'src/game/npcs.js'), 'utf8').matchAll(/^\s+\w+: \{ name: '([^']+)'/gm)].map((m) => m[1]);
  assert.ok(hosts.length >= 20, `주민 ${hosts.length}`);
  assert.ok(rank.ai.names.length >= 7, '랭크전 AI 7대보다 많은 이름');
  for (const n of rank.ai.names) assert.ok(hosts.includes(n), `${n} 은 섬 주민`);
});
