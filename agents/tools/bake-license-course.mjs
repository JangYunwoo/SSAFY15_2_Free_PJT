#!/usr/bin/env node
// ============================================================
//  운전면허 시험 코스 굽기 → agents/data/license-course.json (2026-11-13)
//
//  에이전트가 사람과 같은 장내기능시험 코스(frontend/src/game/licenseYard.js COURSE)를 차로 한 바퀴 달리게.
//  사람처럼 출발선에서 출발 → 일시정지 · 신호 교차로에서 잠깐 섬 → 종료선. 실행기는 EC2 에 agents/ 만 두므로 여기서 굽는다.
//  다시 굽기: node agents/tools/bake-license-course.mjs   (시험 코스가 바뀌면)
// ============================================================
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const { COURSE, LINES, STOP_SIGN, CROSS } = await import(pathToFileURL(join(ROOT, 'frontend', 'src', 'game', 'licenseYard.js')).href);

const STEP = 1; // 점 간격 (m) — 굽이도 부드럽게
const nearest = (p) => COURSE.reduce((b, c, i) => (Math.hypot(c[0] - p.x, c[1] - p.z) < Math.hypot(COURSE[b][0] - p.x, COURSE[b][1] - p.z) ? i : b), 0);
const start = nearest(LINES.start), finish = nearest(LINES.finish);
// 출발선 → (한 바퀴, 끝에서 처음으로 이어짐) → 종료선
const order = [];
for (let i = start; ; i = (i + 1) % COURSE.length) { order.push(i); if (i === finish && order.length > 1) break; }
const stopAt = new Map([[nearest(STOP_SIGN), 'stop'], [nearest({ x: CROSS.x, z: CROSS.z }), 'signal']]);
const points = [];
let walked = 0;
for (let k = 0; k < order.length; k++) {
  const c = COURSE[order[k]], last = points.at(-1);
  if (last) walked += Math.hypot(c[0] - last.x, c[1] - last.z);
  const stop = stopAt.get(order[k]);
  if (!last || stop || walked >= STEP || k === order.length - 1) {
    points.push({ x: +c[0].toFixed(2), z: +c[1].toFixed(2), ...(stop ? { stop } : {}) });
    walked = 0;
  }
}
const length = points.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - points[i].x, p.z - points[i].z), 0);
const out = { version: 1, note: 'agents/tools/bake-license-course.mjs 로 만듦. 손으로 고치지 않는다', length: +length.toFixed(1), points };
writeFileSync(join(HERE, '..', 'data', 'license-course.json'), JSON.stringify(out) + '\n');
console.log(`코스 점 ${points.length}개 · ${length.toFixed(1)}m · 멈춤 ${points.filter((p) => p.stop).map((p) => p.stop).join(',')}`);
