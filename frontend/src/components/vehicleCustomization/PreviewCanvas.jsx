import { useEffect, useMemo, useRef, useState } from 'react';
import { composite, decalImage, overlayOnBase } from '../../vehicle/compositor.js';
import { angleDeg, corners, screenToTemplate, topDecalAt, WIDTH, HEIGHT } from '../../vehicle/decalTransform.js';
import { useI18n } from '../../i18n.js';

// ============================================================
//  옆면 미리보기: compositor.js 결과를 바탕 그림 위에 얹어 canvas 에 그대로 찍는다 (Canvas 로 합성하지 않음)
//  - 끌기: decal 위를 누르고 움직이면 이동, 모서리 손잡이는 크기, 위 손잡이는 회전
//  - 한 번 끄는 동안은 되돌리기 한 번 (gestureStart … live … gestureEnd)
// ============================================================
export default function PreviewCanvas({ template, doc, side, uploads, selected, dispatch, readOnly = false, onError }) {
  const { t } = useI18n();
  const canvas = useRef(null), svg = useRef(null), drag = useRef(null);
  const [failed, setFailed] = useState('');

  // 합성은 20ms 남짓. 끌기 중엔 화면 그리기 한 번에 한 번만
  useEffect(() => {
    if (!template || !canvas.current) return undefined;
    const id = requestAnimationFrame(() => {
      try {
        const rgba = composite(template, doc, side, { uploads });
        const ctx = canvas.current?.getContext('2d');
        ctx?.putImageData(new ImageData(overlayOnBase(template, rgba), WIDTH, HEIGHT), 0, 0);
        setFailed('');
      } catch (e) {
        setFailed(e?.message || t('vehiclePreviewDrawFailed'));
        onError?.(e);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [template, doc, side, uploads, onError, t]);

  const imageOf = useMemo(() => (d) => { try { return decalImage(template, d, uploads); } catch { return null; } }, [template, uploads]);
  const sel = selected >= 0 ? doc.decals[selected] : null;
  const selImg = sel && sel.side === side ? imageOf(sel) : null;
  const outline = selImg ? corners(sel, selImg) : null;

  const point = (e) => screenToTemplate(e.clientX, e.clientY, svg.current.getBoundingClientRect());

  function down(e) {
    if (readOnly || !template) return;
    const [X, Y] = point(e), handle = e.target.dataset?.handle;
    let index = selected;
    if (!handle) {
      index = topDecalAt(doc.decals, side, imageOf, X, Y, { alphaMin: 1 });
      dispatch({ type: 'select', index });
      if (index < 0) return;
    }
    const d = doc.decals[index], cx = d.x * WIDTH, cy = d.y * HEIGHT;
    drag.current = { index, mode: handle || 'move', start: [X, Y], d, dist: Math.hypot(X - cx, Y - cy) || 1, angle: angleDeg(cx, cy, X, Y) };
    svg.current.setPointerCapture?.(e.pointerId);
    dispatch({ type: 'gestureStart' });
    e.preventDefault();
  }
  function move(e) {
    const g = drag.current;
    if (!g) return;
    const [X, Y] = point(e), { d } = g, cx = d.x * WIDTH, cy = d.y * HEIGHT;
    let patch;
    if (g.mode === 'move') patch = { x: d.x + (X - g.start[0]) / WIDTH, y: d.y + (Y - g.start[1]) / HEIGHT };
    else if (g.mode === 'scale') patch = { scale: d.scale * (Math.hypot(X - cx, Y - cy) / g.dist) };
    else patch = { rotation: d.rotation + angleDeg(cx, cy, X, Y) - g.angle };
    dispatch({ type: 'updateDecal', index: g.index, patch, live: true });
  }
  function up() {
    if (!drag.current) return;
    drag.current = null;
    dispatch({ type: 'gestureEnd' });
  }

  // 회전 손잡이: 위쪽 모서리 가운데에서 조금 더 바깥
  const rotHandle = outline && (() => {
    const [a, b] = outline, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const cx = sel.x * WIDTH, cy = sel.y * HEIGHT, len = Math.hypot(mx - cx, my - cy) || 1;
    return [mx + ((mx - cx) / len) * 28, my + ((my - cy) / len) * 28];
  })();

  return (
    <div className="vc-preview">
      <canvas ref={canvas} width={WIDTH} height={HEIGHT} aria-label={t('vehicleSidePreview', { side: t(side === 'left' ? 'vehicleLeft' : 'vehicleRight') })} />
      <svg ref={svg} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className={readOnly ? 'vc-overlay ro' : 'vc-overlay'}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {outline && !readOnly && <>
          <polygon points={outline.map((p) => p.join(',')).join(' ')} className="vc-sel" />
          <line x1={(outline[0][0] + outline[1][0]) / 2} y1={(outline[0][1] + outline[1][1]) / 2} x2={rotHandle[0]} y2={rotHandle[1]} className="vc-sel" />
          <circle cx={rotHandle[0]} cy={rotHandle[1]} r="12" className="vc-handle rot" data-handle="rotate" />
          <rect x={outline[2][0] - 11} y={outline[2][1] - 11} width="22" height="22" className="vc-handle" data-handle="scale" />
        </>}
      </svg>
      <span className="vc-front" aria-hidden="true">{t('vehicleFrontArrow')}</span>
      {failed && <p className="vc-preview-fail" role="alert">{failed}</p>}
    </div>
  );
}
