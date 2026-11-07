import { useEffect, useRef } from 'react';
import { composeLook } from '../vehicle/drawing3d/look.js';
import { useI18n } from '../i18n.js';

// ============================================================
//  "칠할 곳" 영역이 그림의 어디인지 보여 주는 작은 그림 (꾸미기 색칠 탭)
//  - 지금 꾸민 색 그대로 그리고, 고른 영역이 아닌 곳은 흐리게 → 고른 영역만 진하게 보인다
//  - 몸통 밖(배경)은 비움. 앞 + 옆 두 장이면 옆 그림도 (옆 영역은 앞 영역 번호로 이어 붙인 것)
// ============================================================
const FADE = 0.72;   // 고르지 않은 영역을 흰색 쪽으로 이만큼

function drawMap(canvas, paint, look, target) {
  const { width: w, height: h, labels, mask } = paint;
  canvas.width = w; canvas.height = h;
  const px = composeLook(paint, { ...look, stickers: [] });
  for (let i = 0; i < labels.length; i++) {
    if (mask && !mask[i]) { px[i * 4 + 3] = 0; continue; }
    if (labels[i] === target) continue;
    for (let k = 0; k < 3; k++) px[i * 4 + k] = px[i * 4 + k] * (1 - FADE) + 255 * FADE;
  }
  canvas.getContext('2d')?.putImageData(new ImageData(px, w, h), 0, 0);
}

function MapCanvas({ paint, look, target, label, selectedLabel }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) drawMap(ref.current, paint, look, target); }, [paint, look, target]);
  return (
    <figure className="drawn-region-map">
      <canvas ref={ref} role="img" aria-label={selectedLabel} data-testid="drawn-region-map" />
      <figcaption>{label}</figcaption>
    </figure>
  );
}

export default function DrawnRegionMap({ model, look, target }) {
  const { t } = useI18n();
  if (typeof target !== 'number' || !model?.paint?.labels) return null;
  const front = model.view === 'both' ? t('drawnFrontView') : t('drawnPicture');
  return (
    <div className="drawn-region-maps">
      <MapCanvas paint={model.paint} look={look} target={target} label={front} selectedLabel={t('drawnSelectedRegion', { view: front })} />
      {model.view === 'both' && model.sideFront && <MapCanvas paint={model.sideFront} look={look} target={target} label={t('drawnSideView')} selectedLabel={t('drawnSelectedRegion', { view: t('drawnSideView') })} />}
    </div>
  );
}
