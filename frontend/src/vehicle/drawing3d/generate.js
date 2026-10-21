// ============================================================
//  그림 → 3D 탈것 만들기 (단계별 진행 + 실패 폴백)
//  check → background → silhouette → mesh → style
//  - 어떤 그림이 와도 탈것은 나온다: 윤곽을 못 찾거나 메시가 깨지면 기본 3D 실루엣으로 바꾸고
//    fallback=true · reason 으로 알린다 (오류로 멈추지 않는다)
//  - 결과는 꾸미기(영역 색)와 섀시(chassis.js)가 읽는 하나의 model 객체
// ============================================================
import { backgroundMask, downscale, extractSilhouette } from './silhouette.js';
import { buildPaintSource, makeTexture, paintPixels, softRgb } from './paintTexture.js';
import { bodyMesh, FALLBACK_ASPECT, FALLBACK_PARTS } from './extrude.js';

export const GENERATOR_VERSION = 1;
export const STEPS = [
  { id: 'check', label: '그림 확인' },
  { id: 'background', label: '배경 지우기' },
  { id: 'silhouette', label: '실루엣 찾기' },
  { id: 'mesh', label: '3D 몸통 만들기' },
  { id: 'style', label: '서울섬 스타일 입히기' },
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

/** 영역 색 기본값 = 파스텔로 고친 원래 색 */
export const defaultColors = (paint) => Object.fromEntries(paint.regions.map((r) => [r.id, r.soft]));

/** model 조립 (메시 + 텍스처). 꾸미기가 colors 를 바꾸면 repaint 로 텍스처만 다시 */
export function assemble({ parts, aspect, paint, source, reason = null }) {
  const colors = defaultColors(paint);
  const texture = makeTexture(paintPixels(paint, colors), paint.width, paint.height);
  const { mesh, length, height, width } = bodyMesh(parts, aspect, texture, colors[paint.edge ?? 0]);
  // 삼각분할이 조용히 실패하면 빈 지오메트리나 NaN 이 나온다 → 폴백으로
  if (!(mesh.geometry.attributes.position?.count > 0) || ![length, height, width].every((v) => Number.isFinite(v) && v > 0.05)) {
    mesh.geometry.dispose(); texture.dispose();
    throw new Error('mesh-invalid');
  }
  return { version: GENERATOR_VERSION, source, reason, fallback: source === 'fallback', parts, aspect, paint, colors, texture, mesh, size: { length, height, width } };
}

export function fallbackModel(reason, color = DEFAULT_FALLBACK_COLOR) {
  return assemble({ parts: FALLBACK_PARTS, aspect: FALLBACK_ASPECT, paint: fallbackPaint(color), source: 'fallback', reason });
}

/**
 * 그림(ImageData 모양) → model. 절대 throw 하지 않는다 (취소만 예외: signal.aborted → { cancelled:true })
 * onStep(stepId, index) 로 진행을 알린다
 */
export async function generateVehicle(image, { onStep = () => {}, signal = null } = {}) {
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
    if (!sil.ok) { await step('mesh'); await step('style'); return fallbackModel(sil.reason, color); }
    await step('mesh');
    const [x0, y0, x1, y1] = sil.crop;
    const aspect = (x1 - x0) / (y1 - y0);
    await step('style');
    const paint = buildPaintSource(sil, image);
    return assemble({ parts: sil.parts, aspect, paint, source: 'silhouette' });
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
}
