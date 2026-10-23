// ============================================================
//  스티커가 차종에 맞는가 (로드맵 7단계 · 서버 CustomizationChassisFit 과 같은 규칙)
//  - 스티커 사각형(이미지 종횡비 그대로)을 16×16 칸 중심점으로 나눠 캔버스로 정변환(decalTransform.forward)
//  - 점마다 classifyPoint: visible 이면 보임. 보이는 비율 < 0.5 이면 그 차종에는 "맞지 않음" + 가장 많이 가린 이유
//  - 정본 판정은 서버. 프런트는 같은 규칙으로 미리 알려 주고(상점 · 편집기), 적용을 막는 것은 서버 409 CHASSIS_INCOMPATIBLE
//  - 실제 차 모델을 받아 두었으면 그 차체 영역(realModel · 없으면 차종 기본 모델)으로 본다. 서버 chassis-sides.v2.json 과 같은 영역
// ============================================================
import { forward } from './decalTransform.js';
import { boxSideRegions, chassisSideRegions, classifyPoint } from './chassisSides.js';
import { stockById } from './customization.js';
import { REAL_CAR_MODELS } from '../game/realCars.js';

export const FIT_SAMPLES = 16;
export const MIN_VISIBLE = 0.5;
export const FIT_CLASSES = ['OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS'];

export const REASON_TEXT = {
  outside: '차체 밖으로 나가요', wheel: '바퀴에 가려져요', window: '창문에 가려져요', bumper: '범퍼에 걸려요', light: '등에 가려져요',
};
const CLASS_NAME = { OPEN: '오픈카', KEI: '경차', SEDAN: '세단', SUV: 'SUV', SPORTS: '스포츠카' };

/** stock 은 목록 크기, upload 는 sizes(fileId → { width, height }) · decalFiles · 이미지 Map 에서 */
export function decalSizeOf(decal, sizes) {
  if (decal.ref.kind === 'stock') { const s = stockById(decal.ref.stockId); return s ? { width: s.width, height: s.height } : null; }
  const m = sizes?.get?.(decal.ref.fileId) ?? (Array.isArray(sizes) ? sizes.find((f) => f.fileId === decal.ref.fileId) : null);
  return m ? { width: m.width, height: m.height } : null;
}

/** 스티커 하나가 이 차종에서 보이는 비율과 가장 큰 가림 이유 */
export function decalVisibility(decal, size, regions) {
  const n = FIT_SAMPLES, counts = {};
  let visible = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [x, y] = forward(decal, size, ((i + 0.5) / n) * size.width, ((j + 0.5) / n) * size.height);
    const k = classifyPoint(regions, x, y);
    if (k === 'visible') visible++; else counts[k] = (counts[k] ?? 0) + 1;
  }
  const reason = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  return { ratio: visible / (n * n), reason };
}

/**
 * doc(Customization v1)이 차종 bodyClass (실제 차 모델 realModel · 없으면 차종 기본) 에 맞는가.
 * 반환 { ok, problems: [{ index, side, ratio, reason, text }] } — 크기를 모르는 스티커는 { reason: 'unknown' } 문제로
 */
export const decalFit = (doc, bodyClass, sizes, realModel = null) => fitRegions(doc, chassisSideRegions(bodyClass, realModel), sizes);

function fitRegions(doc, regions, sizes) {
  const problems = [];
  (doc?.decals ?? []).forEach((d, index) => {
    const size = decalSizeOf(d, sizes);
    if (!size) { problems.push({ index, side: d.side, ratio: 0, reason: 'unknown', text: '그림 크기를 몰라요' }); return; }
    const { ratio, reason } = decalVisibility(d, size, regions);
    if (ratio < MIN_VISIBLE) problems.push({ index, side: d.side, ratio, reason, text: REASON_TEXT[reason] ?? '가려져요' });
  });
  return { ok: problems.length === 0, problems };
}

/** 이 꾸미기가 맞는 차종 목록 (차종마다 기본 모델 · 서버 compatible 과 같은 규칙) */
export const compatibleClasses = (doc, sizes) => FIT_CLASSES.filter((c) => decalFit(doc, c, sizes).ok);

/**
 * 백엔드와 같은 답인지 보는 고정 사례 (shared fixtures/chassis-fit-cases.v1.json 내용).
 * stock 스티커 3종 × 자리 격자 × 회전 · 뒤집기 → 차종마다 { ok, reason, ratio }
 */
export function chassisFitCases() {
  const expect = Object.fromEntries(FIT_CLASSES.map((cls) => [cls, boxSideRegions(cls)]));
  return { kind: 'ChassisFitCases', version: 1, description: '프런트 decalFit 결과 (node frontend/scripts/build-chassis-sides.mjs). 백엔드 ChassisFit 이 같은 답을 내야 한다', cases: fitCases(expect) };
}

/**
 * v2: 실제 차 모델마다 (shared fixtures/chassis-fit-cases.v2.json). REAL_CAR_MODELS 를 모두 받아 두었을 때만.
 * expect 열쇠 = 모델 열쇠 · 서버 ChassisFit · worker 가 chassis-sides.v2.json models 영역으로 같은 답을 내야 한다
 */
export function chassisFitCasesV2() {
  const expect = Object.fromEntries(Object.entries(REAL_CAR_MODELS).map(([key, { bodyClass }]) => [key, chassisSideRegions(bodyClass, key)]));
  return { kind: 'ChassisFitCases', version: 2, description: '프런트 decalFit 결과 · 실제 차 모델별 (node frontend/scripts/build-chassis-sides.mjs). 백엔드 ChassisFit · worker 가 같은 답을 내야 한다', cases: fitCases(expect) };
}

// stock 스티커 3종 × 자리 격자 × 회전 · 뒤집기 → 영역마다 { ok, reason, ratio }
function fitCases(regionsByKey) {
  const cases = [];
  const stocks = ['star-01', 'stripe-01', 'circle-01'];
  let n = 0;
  for (const x of [0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95]) for (const y of [0.15, 0.35, 0.5, 0.62, 0.72, 0.85]) {
    const stockId = stocks[n % 3], rotation = [0, 30, -90, 145][n % 4], scale = [0.06, 0.12, 0.2][n % 3];
    const decal = { ref: { kind: 'stock', stockId }, side: n % 2 ? 'right' : 'left', x, y, scale, rotation, flipX: n % 5 === 0, opacity: 1 };
    n++;
    const expect = {};
    for (const [key, regions] of Object.entries(regionsByKey)) {
      const v = decalVisibility(decal, decalSizeOf(decal), regions);
      expect[key] = { ok: v.ratio >= MIN_VISIBLE, reason: v.ratio >= MIN_VISIBLE ? null : v.reason, ratio: v.ratio };
    }
    cases.push({ decal, expect });
  }
  return cases;
}

/** 사람이 읽는 막힌 이유: "경차에는 스티커 2번이 창문에 가려져요" */
export function fitMessage(bodyClass, fit) {
  if (!fit || fit.ok) return '';
  const p = fit.problems[0], more = fit.problems.length > 1 ? ` 외 ${fit.problems.length - 1}개` : '';
  return `${CLASS_NAME[bodyClass] ?? bodyClass}에는 스티커 ${p.index + 1}번이 ${p.text}${more}`;
}
