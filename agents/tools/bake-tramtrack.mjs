// ============================================================
//  지하철(2호선 트램) 선로 굽기 → agents/data/tramtrack.json
//
//  서버는 열차 자리를 선로 위 거리 d 로만 보낸다 (tram { tr: [[d, v, 역]] }). 에이전트가 열차를 실제로 타고 가려면
//  d → (x, z) 가 필요해서, 프론트 지도(tramPlan · railPlan)의 선로 샘플을 여기서 한 번 구워 둔다 (운영 서버엔 agents/ 만 감).
//  노선이 바뀌면 다시 굽는다:  node agents/tools/bake-tramtrack.mjs
// ============================================================
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONT = join(HERE, '..', '..', 'frontend', 'src');
const { SeoulMap } = await import(pathToFileURL(join(FRONT, 'game', 'seoulMap.js')).href);
const { TRAM_STEP } = await import(pathToFileURL(join(FRONT, 'game', 'tramPlan.js')).href);
const { CAR_GAP } = await import(pathToFileURL(join(FRONT, 'game', 'tramLine.js')).href);

const EVERY = 4; // 0.5m 샘플을 2m 마다 하나 (선 사이는 직선으로 이음)
const map = new SeoulMap();
const samples = map.transport.railSamples;
const r2 = (v) => Math.round(v * 100) / 100;
const pts = [];
for (let i = 0; i < samples.length; i += EVERY) pts.push([r2(samples[i].x), r2(samples[i].z), r2(samples[i].h ?? 0)]);
const out = join(HERE, '..', 'data', 'tramtrack.json');
writeFileSync(out, JSON.stringify({
  note: '2호선 선로 중심선: pts[i] = 거리 i*step 의 [x, z, 높이] (bake-tramtrack.mjs). 탄 사람 자리 = 맨 앞 칸 거리 - carGap',
  step: TRAM_STEP * EVERY, len: samples.length * TRAM_STEP, carGap: CAR_GAP, pts,
}) + '\n');
console.log(`${pts.length}점 · 길이 ${samples.length * TRAM_STEP}m → ${out}`);
