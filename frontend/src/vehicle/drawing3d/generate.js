// ============================================================
//  그림 → 3D 탈것 만들기 (단계별 진행 + 실패 폴백)
//  check → background → silhouette → mesh → style
//  - 어떤 그림이 와도 탈것은 나온다: 윤곽을 못 찾거나 메시가 깨지면 기본 3D 실루엣으로 바꾸고
//    fallback=true · reason 으로 알린다 (오류로 멈추지 않는다)
//  - 결과는 꾸미기(영역 색)와 섀시(chassis.js)가 읽는 하나의 model 객체
// ============================================================
import { backgroundMask, downscale, extractSilhouette } from './silhouette.js';
import { buildPaintSource, fillOutside, makeTexture, softRgb } from './paintTexture.js';
import { bodyMesh, FALLBACK_ASPECT, FALLBACK_PARTS } from './extrude.js';
import { composeLook, defaultLook, edgeColor } from './look.js';
import { applyFinish } from './finish.js';
import { applyInflateLook, inflateBody } from './inflate.js';
import { twoViewBody } from './twoView.js';
import { thicknessOf } from './thickness.js';
import { wheelFitOf } from './wheelFit.js';
import { applyCarLook, buildCarBody, CAR_BODIES, carSlots, dongleLook } from './carBody.js';
import { DONGLE } from './dongleCar.js';

export const GENERATOR_VERSION = 1;
export const INFLATE_VERSION = 2;   // 2판: 부풀린 몸 (앞모습) — docs/designs/drawn-vehicle-front-view.md
export const VIEWS = ['side', 'front', 'both'];   // both = 앞모습 + 옆모습 두 장 (twoView.js)
export const CATEGORIES = ['character', 'car'];   // 무엇을 그렸나: 캐릭터 · 물건 = 부풀린 몸, 자동차 = 차체 + 그림 색
export const STEPS = [
  { id: 'check', label: '그림 확인' },
  { id: 'background', label: '배경 지우기' },
  { id: 'silhouette', label: '실루엣 찾기' },
  { id: 'mesh', label: '3D 몸통 만들기' },
  { id: 'style', label: '동글서울 스타일 입히기' },
];
export const FALLBACK_TEXT = {
  empty: '그림에서 모양을 찾지 못해서 기본 3D 실루엣으로 만들었어요.',
  'no-background': '배경과 그림을 나누지 못해서 기본 3D 실루엣으로 만들었어요. 흰 바탕 그림이면 더 잘 돼요.',
  scribble: '선이 열려 있어 모양을 닫지 못해서 기본 3D 실루엣으로 만들었어요. 테두리를 이어 그리면 더 잘 돼요.',
  degenerate: '윤곽이 너무 가늘어서 기본 3D 실루엣으로 만들었어요.',
  'mesh-error': '3D 몸통을 만들다 문제가 생겨서 기본 3D 실루엣으로 만들었어요.',
  'ai-failed': 'AI 생성이 실패해서 같은 그림으로 3D 실루엣 탈것을 만들었어요.',
};
export const DEFAULT_FALLBACK_COLOR = '#ff8fa3'; // 기본 차 색
export const SIDE_MISSING_TEXT = '옆모습 그림에서 모양을 찾지 못해서 앞모습 한 장으로 만들었어요.';
export const CAR_FALLBACK_TEXT = '그림에서 모양을 찾지 못해서 그림의 대표 색으로 차를 칠했어요.';

const frame = () => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));

// 폴백 몸통 색: 그림에서 배경이 아닌 칸의 평균색 (없으면 기본 차 색)
export function dominantColor(img) {
  try {
    const small = downscale(img, 64), bg = backgroundMask(small);
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < bg.length; i++) {
      if (bg[i]) continue;
      const d = small.data;
      // 거의 검정(윤곽선)은 빼고 칠한 색 위주로
      if (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] < 120) continue;
      r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; n++;
    }
    if (!n) return DEFAULT_FALLBACK_COLOR;
    return `#${softRgb([r / n, g / n, b / n]).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  } catch { return DEFAULT_FALLBACK_COLOR; }
}

function fallbackPaint(color) {
  const w = 8, h = 4;
  return { width: w, height: h, labels: new Int16Array(w * h), mask: new Uint8Array(w * h).fill(1), regions: [{ id: 0, color, soft: color }], edge: 0 };
}

/** model 조립 (메시 + 텍스처). 겉모습은 look(꾸미기 문서) 하나로: 꾸미기는 applyLook 으로 텍스처·재질만 바꾼다
 *  kind 'inflate' = 부풀린 몸 (2판 · 앞모습은 받침 위), 'extrude' = 1판 압출 (저장된 v1 · 기본 3D 실루엣 폴백)
 *  부풀린 몸만: thickness = 두께 배율 (thickness.js) · wheels = 앞모습 · 앞+옆 몸 아래 바퀴 보이기 (없으면 숨김)
 *  · wheelFit = 바퀴 맞춤 게이지 { sink, track, base } (wheelFit.js · 없으면 자동 맞춤 기본값)
 *  · symmetric = 앞모습 · 앞+옆 몸을 좌우 대칭으로 (차고의 차 · 탈것만 넘김, 보트는 안 넘김 · 옆모습 몸은 해당 없음) */
export function assemble({ parts, aspect, paint, source, reason = null, kind = 'extrude', view = 'side', puff = 'normal', chassisClass = 'OPEN', side = null, thickness = 1, wheels = false, noWheels = false, wheelFit = null, symmetric = false }) {
  const shape = { thickness: thicknessOf(thickness), wheels: wheels === true, noWheels: noWheels === true, wheelFit: wheelFitOf(wheelFit), symmetric: symmetric === true };
  if (kind === 'inflate' && view === 'both' && side) return assembleTwoView({ parts, aspect, paint, source, reason, puff, side, ...shape });
  if (kind === 'chassis') return assembleCar({ parts, aspect, paint, source, reason, view: view === 'front' ? 'front' : 'side', chassisClass });
  if (kind === 'inflate') return assembleInflate({ parts, aspect, paint, source, reason, view: view === 'front' ? 'front' : 'side', puff, ...shape });
  const look = defaultLook(paint);
  const texture = makeTexture(composeLook(paint, look), paint.width, paint.height);
  const { mesh, length, height, width } = bodyMesh(parts, aspect, texture, edgeColor(paint, look));
  // 삼각분할이 조용히 실패하면 빈 지오메트리나 NaN 이 나온다 → 폴백으로
  if (!(mesh.geometry.attributes.position?.count > 0) || ![length, height, width].every((v) => Number.isFinite(v) && v > 0.05)) {
    mesh.geometry.dispose(); texture.dispose();
    throw new Error('mesh-invalid');
  }
  const model = { version: GENERATOR_VERSION, kind: 'extrude', view: 'side', source, reason, fallback: source === 'fallback', parts, aspect, paint, look, initialLook: look, texture, mesh, size: { length, height, width } };
  applyLook(model, look);
  return model;
}

function assembleInflate({ parts, aspect, paint: drawn, source, reason, view, puff, thickness, wheels, noWheels, wheelFit, symmetric: sym }) {
  // 대칭 몸은 넓어진 자리가 실루엣 밖 칸을 읽으므로 그 칸을 안쪽 칠 색으로 (옆모습은 대칭 안 함)
  const symmetric = sym && view === 'front';
  const paint = symmetric ? fillOutside(drawn) : drawn;
  const look = defaultLook(paint);
  const texture = makeTexture(composeLook(paint, look), paint.width, paint.height);
  let body;
  try { body = inflateBody(parts, aspect, paint, texture, { puff, view, thickness, symmetric }); }
  catch (e) { texture.dispose(); throw e; }
  const { mesh, backTexture, back, size } = body;
  if (![size.length, size.height, size.width].every((v) => Number.isFinite(v) && v > 0.05)) {
    mesh.geometry.dispose(); texture.dispose(); backTexture.dispose();
    throw new Error('mesh-invalid');
  }
  const model = {
    version: INFLATE_VERSION, kind: 'inflate', view, puff, thickness, wheels, noWheels: view === 'side' && noWheels, wheelFit, symmetric, source, reason, fallback: false, parts, aspect, paint, back,
    look, initialLook: look, texture, backTexture, mesh, size,
  };
  applyLook(model, look);
  return model;
}

// 앞 + 옆 두 장: side = { parts, aspect, paint } (옆 그림 실루엣 · 칠 재료)
function assembleTwoView({ parts, aspect, paint: drawn, source, reason, puff, side, thickness, wheels, wheelFit, symmetric }) {
  const paint = symmetric ? fillOutside(drawn) : drawn;
  const look = defaultLook(paint);
  const texture = makeTexture(composeLook(paint, look), paint.width, paint.height);
  let body;
  try { body = twoViewBody({ parts, aspect, paint }, side, texture, { puff, thickness, symmetric }); }
  catch (e) { texture.dispose(); throw e; }
  const { mesh, back, sideFront, sideTexture, backTexture, roofRows, roofTexture, size } = body;
  const model = {
    version: INFLATE_VERSION, kind: 'inflate', view: 'both', puff, thickness, wheels, wheelFit, symmetric, source, reason, fallback: false, parts, aspect, paint, back, side, sideFront, roofRows,
    look, initialLook: look, texture, sideTexture, backTexture, roofTexture, mesh, size,
  };
  applyLook(model, look);
  return model;
}

// 자동차: 차체 + 그림 색 (메시 · 텍스처 없음 — 색 영역 지도는 저장 · 꾸미기 · 레이싱 색에 그대로 씀)
function assembleCar({ parts, aspect, paint, source, reason, view, chassisClass }) {
  const cls = CAR_BODIES.includes(chassisClass) ? chassisClass : 'OPEN';
  const slots = carSlots(paint, cls);
  const look = cls === DONGLE ? dongleLook(paint, slots, defaultLook(paint)) : defaultLook(paint);
  const { body, mats, size } = buildCarBody(cls, paint, slots);
  const model = {
    version: INFLATE_VERSION, kind: 'chassis', view, chassisClass: cls, source, reason, fallback: false, parts, aspect, paint, slots,
    look, initialLook: look, body, mats, size,
  };
  applyLook(model, look);
  return model;
}

/**
 * 꾸미기 적용: 옆면 텍스처를 다시 그리고 두께 면 색·재질 마감을 바꾼다 (메시·셰이더는 그대로 → 실시간)
 * stock = 스티커 이미지 Map (stickers.js). 미리보기 · 섬의 몸통이 같은 재질을 공유하므로 둘 다 바로 바뀐다
 */
export function applyLook(model, look, stock) {
  if (model.kind === 'inflate') { applyInflateLook(model, look, stock); model.look = look; return; }
  if (model.kind === 'chassis') { applyCarLook(model, look); model.look = look; return; }
  const { paint, texture, mesh } = model;
  composeLook(paint, look, stock, texture.image.data);
  texture.needsUpdate = true;
  const [side, edge] = mesh.material;
  edge.color.set(edgeColor(paint, look));
  applyFinish(side, look.finish); applyFinish(edge, look.finish);
  model.look = look;
}

export function fallbackModel(reason, color = DEFAULT_FALLBACK_COLOR) {
  return assemble({ parts: FALLBACK_PARTS, aspect: FALLBACK_ASPECT, paint: fallbackPaint(color), source: 'fallback', reason });
}

/**
 * 그림(ImageData 모양) → model. 절대 throw 하지 않는다 (취소만 예외: signal.aborted → { cancelled:true })
 * onStep(stepId, index) 로 진행을 알린다
 */
// stripBorder: 바깥 테두리 선을 색에서 뺌 (paintTexture.stripOuterBorder) — 차고 차 · 탈것(symmetric 을 넘기는 곳)이 기본으로 켬, 보트는 둘 다 안 넘김
export async function generateVehicle(image, { onStep = () => {}, signal = null, view = 'side', puff = 'normal', category = 'character', chassisClass = 'OPEN', sideImage = null, thickness = 1, wheels = false, wheelFit = null, symmetric = false, stripBorder = symmetric } = {}) {
  const car = category === 'car';
  const step = async (id) => {
    if (signal?.aborted) throw Object.assign(new Error('cancelled'), { cancelled: true });
    onStep(id, STEPS.findIndex((s) => s.id === id));
    await frame();
  };
  let color = DEFAULT_FALLBACK_COLOR;
  try {
    await step('check');
    color = dominantColor(image);
    await step('background');
    const sil = extractSilhouette(image);
    await step('silhouette');
    if (!sil.ok) {
      await step('mesh'); await step('style');
      // 자동차는 모양을 안 쓰므로 윤곽을 못 찾아도 차체에 칠한 색(없으면 기본 색)으로
      if (car) return Object.assign(assemble({ parts: FALLBACK_PARTS, aspect: FALLBACK_ASPECT, paint: fallbackPaint(color), source: 'fallback', reason: sil.reason, kind: 'chassis', view, chassisClass }), { notice: CAR_FALLBACK_TEXT });
      return fallbackModel(sil.reason, color);
    }
    await step('mesh');
    const [x0, y0, x1, y1] = sil.crop;
    const aspect = (x1 - x0) / (y1 - y0);
    await step('style');
    const paint = buildPaintSource(sil, image, { stripBorder });
    // 새 그림은 앞 · 옆 모두 부풀린 몸 (2판). 윤곽을 못 찾은 폴백만 1판 기본 실루엣
    // 앞 + 옆: 옆 그림 실루엣도 뽑는다. 옆 그림이 비었거나 윤곽을 못 찾으면 앞모습 한 장으로 (안내)
    if (view === 'both' && !car) {
      const s2 = sideImage ? extractSilhouette(sideImage) : { ok: false };
      if (s2.ok) {
        const [a0, b0, a1, b1] = s2.crop;
        return assemble({ parts: sil.parts, aspect, paint, source: 'silhouette', kind: 'inflate', view: 'both', puff, thickness, wheels, wheelFit, symmetric, side: { parts: s2.parts, aspect: (a1 - a0) / (b1 - b0), paint: buildPaintSource(s2, sideImage, { stripBorder }) } });
      }
      return Object.assign(assemble({ parts: sil.parts, aspect, paint, source: 'silhouette', kind: 'inflate', view: 'front', puff, thickness, wheels, wheelFit, symmetric }), { notice: SIDE_MISSING_TEXT });
    }
    return assemble({ parts: sil.parts, aspect, paint, source: 'silhouette', kind: car ? 'chassis' : 'inflate', view, puff, chassisClass, thickness, wheels, wheelFit, symmetric });
  } catch (e) {
    if (e?.cancelled) return { cancelled: true };
    return fallbackModel('mesh-error', color);
  }
}

/** 메시·텍스처 GPU 자원 놓기 */
export function disposeModel(model) {
  model?.mesh?.geometry?.dispose?.();
  [model?.mesh?.material].flat().forEach((m) => m?.dispose?.());
  model?.texture?.dispose?.();
  model?.backTexture?.dispose?.();
  model?.sideTexture?.dispose?.();
  model?.roofTexture?.dispose?.();
  // 자동차 차체: 지오메트리는 차체 캐시 · GLB 와 같이 쓰므로 놓지 않고 이 탈것 전용 칠 재질만
  if (model?.mats) Object.values(model.mats).forEach((m) => m?.dispose?.());
}
