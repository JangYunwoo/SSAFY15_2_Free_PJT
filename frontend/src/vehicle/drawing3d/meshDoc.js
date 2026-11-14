// ============================================================
//  그린 탈것 ↔ 저장 문서 (mesh v1 · 서버 drawn_vehicles.mesh_json)
//  - 몸통을 다시 만들 수 있는 최소 정보: 윤곽 다각형 · 비율 · 영역 색 · 두께 영역 · 영역 번호 지도 · 몸통 마스크
//  - 지도는 RLE: labels = [값, 개수, …], mask = [0 개수, 1 개수, 0 개수, …] (서버 DrawnVehicleRules 와 같은 모양 · 한도)
//  - 불러오기 실패 복구: 문서가 깨졌으면 원본 그림에서 다시 만들고, 그것도 안 되면 기본 3D 실루엣 (오류로 멈추지 않음)
// ============================================================
import { applyLook, assemble, fallbackModel, generateVehicle, GENERATOR_VERSION, INFLATE_VERSION, VIEWS } from './generate.js';
import { PUFFS } from './inflate.js';
import { THICKNESS, thicknessOf } from './thickness.js';
import { CAR_BODIES } from './carBody.js';
import { validateLook } from './look.js';
import { MAX_REGIONS } from './paintTexture.js';
import { isDefaultFit, wheelFitOf, wheelFitValid } from './wheelFit.js';

export const MAX_PARTS = 4, MAX_POINTS = 240, MAX_SIDE = 256;
const HEX = /^#[0-9a-f]{6}$/;
const r4 = (v) => Math.round(v * 1e4) / 1e4;

export function encodeLabels(labels) {
  const out = [];
  for (let i = 0; i < labels.length;) {
    const v = labels[i]; let n = 1;
    while (i + n < labels.length && labels[i + n] === v) n++;
    out.push(v, n); i += n;
  }
  return out;
}
export function decodeLabels(runs, cells) {
  const out = new Int16Array(cells);
  let at = 0;
  for (let i = 0; i < runs.length; i += 2) { out.fill(runs[i], at, at + runs[i + 1]); at += runs[i + 1]; }
  if (at !== cells) throw new Error('labels-size');
  return out;
}
export function encodeMask(mask) {
  const out = [];
  let cur = 0, n = 0;
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ? 1 : 0;
    if (v === cur) n++; else { out.push(n); cur = v; n = 1; }
  }
  out.push(n);
  return out;
}
export function decodeMask(runs, cells) {
  const out = new Uint8Array(cells);
  let at = 0;
  runs.forEach((n, i) => { if (i % 2) out.fill(1, at, at + n); at += n; });
  if (at !== cells) throw new Error('mask-size');
  return out;
}

const encodeParts = (parts) => parts.map(({ polygon }) => ({ polygon: polygon.map(([u, v]) => [r4(u), r4(v)]) }));
const encodePaint = (p) => ({
  width: p.width, height: p.height, edge: p.edge ?? 0,
  regions: p.regions.map((r) => ({ id: r.id, color: r.color, soft: r.soft })),
  labels: encodeLabels(p.labels),
  mask: encodeMask(p.mask ?? new Uint8Array(p.width * p.height).fill(1)),
});
function decodePaint(d) {
  const { width: w, height: h } = d, cells = w * h;
  const paint = { width: w, height: h, edge: d.edge ?? 0, regions: d.regions.map((r) => ({ id: r.id, color: r.color, soft: r.soft })), labels: decodeLabels(d.labels, cells), mask: decodeMask(d.mask, cells) };
  for (const v of paint.labels) if (v < 0 || v >= paint.regions.length) throw new Error('labels-range');
  return paint;
}

/** model → 저장 문서. 부풀린 몸(2판)은 version 2 + 어느 쪽 그림 · 통통함 · 두께 배율 · 바퀴, 앞 + 옆이면 옆 그림(side)도 */
export function toMeshDoc(model) {
  const v2 = model.kind === 'inflate' ? { view: model.view, kind: 'inflate', puff: model.puff ?? 'normal', chassisClass: null, ...shapeOf(model) }
    : model.kind === 'chassis' ? { view: model.view, kind: 'chassis', puff: null, chassisClass: model.chassisClass } : null;
  return {
    version: v2 ? INFLATE_VERSION : GENERATOR_VERSION,
    ...v2,
    aspect: r4(model.aspect),
    source: model.fallback ? 'fallback' : 'silhouette',
    reason: model.reason ?? null,
    parts: encodeParts(model.parts),
    paint: encodePaint(model.paint),
    ...(model.view === 'both' && model.side ? { side: { aspect: r4(model.side.aspect), parts: encodeParts(model.side.parts), paint: encodePaint(model.side.paint) } } : {}),
  };
}

/** 꾸미기 모양 탭 값 { thickness, wheels } — 저장된 탈것 고치기에 같이 보냄 (서버 DrawnVehicleRules.withShape) */
// noWheels: 옆모습 몸의 바퀴 빼기 (옆모습은 원래 늘 바퀴가 있어서 따로 둔다 · 뺄 때만 적음, 1102)
// wheelFit: 바퀴 맞춤 게이지 { sink, track, base } — 기본값(자동 맞춤)이 아닐 때만 적는다
export const shapeOf = (model) => ({
  thickness: thicknessOf(model.thickness), wheels: model.wheels === true,
  ...(model.view === 'side' && model.noWheels === true ? { noWheels: true } : {}),
  ...(model.wheelFit && !isDefaultFit(model.wheelFit) ? { wheelFit: wheelFitOf(model.wheelFit) } : {}),
});

/** 저장 문서 검사 (서버와 같은 한도). 오류 목록 */
export function checkMeshDoc(d) {
  if (!d || typeof d !== 'object') return ['mesh'];
  const e = checkShape(d, '');
  if (d.version === INFLATE_VERSION && d.view === 'both') {
    if (!d.side || typeof d.side !== 'object') e.push('side');
    else e.push(...checkShape(d.side, 'side.'));
  } else if (d.side !== undefined) e.push('side');
  return e;
}

// 윤곽 · 칠 재료 한 벌 (본문 · 옆 그림 같은 규칙)
function checkShape(d, at) {
  const e = [];
  if (at) {
    if (!(d.aspect > 0.05 && d.aspect <= 20)) e.push(`${at}aspect`);
    checkPartsPaint(d, at, e);
    return e;
  }
  if (d.version !== GENERATOR_VERSION && d.version !== INFLATE_VERSION) e.push('version');
  if (d.version === INFLATE_VERSION) {
    if (!VIEWS.includes(d.view)) e.push('view');
    if (d.kind === 'inflate') {
      if (!PUFFS.includes(d.puff)) e.push('puff');
      // 두께 · 바퀴: 없으면 예전 저장본 (1 · 숨김)
      if (d.thickness != null && !(typeof d.thickness === 'number' && d.thickness >= THICKNESS.min && d.thickness <= THICKNESS.max)) e.push('thickness');
      if (d.wheels != null && typeof d.wheels !== 'boolean') e.push('wheels');
      if (d.noWheels != null && typeof d.noWheels !== 'boolean') e.push('noWheels');
      if (!wheelFitValid(d.wheelFit)) e.push('wheelFit');
    } else if (d.kind === 'chassis') {
      if (!CAR_BODIES.includes(d.chassisClass)) e.push('chassisClass');
      if (d.thickness != null) e.push('thickness');
      if (d.wheels != null) e.push('wheels');
      if (d.noWheels != null) e.push('noWheels');
      if (d.wheelFit != null) e.push('wheelFit');
    }
    else e.push('kind');
  }
  if (!(d.aspect > 0.05 && d.aspect <= 20)) e.push('aspect');
  checkPartsPaint(d, '', e);
  return e;
}

function checkPartsPaint(d, at, e) {
  if (!Array.isArray(d.parts) || !d.parts.length || d.parts.length > MAX_PARTS) e.push(`${at}parts`);
  else d.parts.forEach((pt, i) => {
    const poly = pt?.polygon;
    if (!Array.isArray(poly) || poly.length < 3 || poly.length > MAX_POINTS || !poly.every((q) => Array.isArray(q) && q.length === 2 && q.every((x) => x >= 0 && x <= 1))) e.push(`${at}parts.${i}`);
  });
  const p = d.paint;
  if (!p || !(Number.isInteger(p.width) && p.width >= 2 && p.width <= MAX_SIDE && Number.isInteger(p.height) && p.height >= 2 && p.height <= MAX_SIDE)) e.push(`${at}paint.size`);
  else if (!Array.isArray(p.regions) || !p.regions.length || p.regions.length > MAX_REGIONS || !p.regions.every((r, i) => r.id === i && HEX.test(r.color) && HEX.test(r.soft))) e.push(`${at}paint.regions`);
}

/** 저장 문서 → model (메시 · 텍스처). 문서가 깨졌으면 throw
 *  symmetric: 앞모습 · 앞+옆 몸 좌우 대칭 (차고 차 · 탈것만 · 문서에 안 적음 → 예전 저장본도 열 때 대칭) */
export function fromMeshDoc(d, { symmetric = false } = {}) {
  const errs = checkMeshDoc(d);
  if (errs.length) throw Object.assign(new Error('mesh-invalid'), { errors: errs });
  const paint = decodePaint(d.paint);
  const side = d.side ? { aspect: d.side.aspect, parts: d.side.parts, paint: decodePaint(d.side.paint) } : null;
  return assemble({ side, parts: d.parts, aspect: d.aspect, paint, source: d.source === 'fallback' ? 'fallback' : 'silhouette', reason: d.reason ?? null, ...buildOptions(d), symmetric });
}

/** 저장 문서 → 생성 옵션 (v1 = 옆모습 압출 그대로. 원본 그림으로 다시 만들 때는 생성기가 언제나 부풀림) */
function buildOptions(d) {
  if (d?.version !== INFLATE_VERSION) return { kind: 'extrude', view: 'side' };
  return d.kind === 'chassis' ? { kind: 'chassis', category: 'car', view: d.view, chassisClass: d.chassisClass }
    : { kind: 'inflate', view: d.view, puff: d.puff, thickness: thicknessOf(d.thickness), wheels: d.wheels === true, noWheels: d.noWheels === true, wheelFit: d.wheelFit ?? null };
}

/**
 * 저장된 탈것 → model. 실패 복구 사다리: 문서 → 원본 그림으로 다시 만들기 → 기본 3D 실루엣.
 * loadSource: () => Promise<ImageData 모양> (원본 그림 서명 URL 에서) · stock: 스티커 이미지. recovered 로 어떤 길을 탔는지 알림
 */
export async function modelFromSaved(saved, { loadSource = null, loadSide = null, stock = undefined, symmetric = false } = {}) {
  let model, recovered = null;
  try { model = fromMeshDoc(saved.mesh, { symmetric }); }
  catch {
    recovered = 'regenerated';
    try {
      const image = loadSource ? await loadSource() : null;
      // 앞 + 옆이면 보관한 옆모습 원본도 (없거나 못 읽으면 앞모습 한 장으로)
      const sideImage = loadSide ? await loadSide().catch(() => null) : null;
      model = image ? await generateVehicle(image, { ...buildOptions(saved.mesh), sideImage, symmetric }) : null;
    } catch { model = null; }
    if (!model || model.cancelled) { model = fallbackModel('mesh-error'); recovered = 'fallback'; }
  }
  // 꾸미기: 저장된 look 이 이 몸통에 맞으면 그대로, 아니면(다시 만든 몸통의 영역 수가 다름) 생성 직후 모습
  const look = saved.look && validateLook(saved.look, model.paint.regions.length).length === 0 ? saved.look : null;
  if (look) applyLook(model, look, stock);
  return { model, recovered, lookKept: !!look };
}
