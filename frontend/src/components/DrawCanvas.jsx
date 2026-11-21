import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { guideRect, inkBounds, isTooSmall } from './drawGuide.js';
import { floodFill } from './drawFill.js';
import { useI18n } from '../i18n.js';
import { guideTextKey } from './creatorText.js';

// ============================================================
//  내 차 그리기 판
//  - 흰 바탕에 그림: AI 는 배경이 단순할수록 차 모양을 잘 잡아 냄
//  - 실행 취소·다시 실행은 획 단위. Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y 지원
//  - 페인트 통: 누른 곳과 이어진 같은 색 영역을 채운다. 채우기도 획 목록의 한 칸이라 되돌리기가 그대로 된다
//  - 포인터 이벤트 하나로 마우스·터치·펜을 같이 받음
//  - 권장 영역 점선·실루엣은 판 위에 겹친 SVG. 캔버스에 안 그려서 PNG 에는 선과 흰 바탕만 남음
//  - 앞·뒤 표시는 그리는 중에도 흐려지지 않게 따로 겹친 SVG (실루엣도 왼쪽을 봄)
//  - toolsTo 를 주면(차고 그리기 탭) 도구·안내를 그 칸으로 옮겨 그리고, 판만 제자리에 둔다.
//    판이 두 장(앞+옆)이면 active 인 판의 도구만 보인다
// ============================================================

const COLORS = ['#2b2b33', '#ff6b6b', '#ff8fa3', '#ffb703', '#6ad28a', '#5aa9e6', '#9b7ede', '#8b5e3c', '#ffffff'];
const SIZES = [{ id: 'thin', label: 'drawSizeThin', px: 4 }, { id: 'mid', label: 'drawSizeMid', px: 10 }, { id: 'bold', label: 'drawSizeBold', px: 22 }];
const W = 768, H = 512;   // 가로로 긴 판: 차는 옆·앞에서 보면 가로가 길다
const GUIDES = { side: guideRect(W, H, 'side'), front: guideRect(W, H, 'front') };
const SQUARE_GUIDE = guideRect(H, H, 'front');

// 가이드 박스 안에 흐리게 깔 옆모습 (판 좌표, 박스 77~691 × 115~397 안에 들어감)
const CAR_BODY = 'M112 338 L112 296 Q116 268 152 262 L250 250 L318 192 Q334 178 362 177 L522 177 Q548 177 564 194 L616 250 L646 256 Q666 262 666 290 L666 338 Z';
const HEADLIGHT = { cx: 124, cy: 286, r: 9 };   // 실루엣 앞(왼쪽) 끝의 전조등
const CAR_WINDOWS = 'M272 250 L326 202 Q336 194 352 194 L430 194 L430 250 Z M446 194 L516 194 Q534 194 546 208 L586 250 L446 250 Z';
// 앞모습 밑그림: 동그란 몸 + 귀 두 개 + 눈 (가운데 정사각 192~576 × 64~448 안)
const FRONT_BODY = 'M384 168 C470 168 530 236 530 318 C530 396 466 440 384 440 C302 440 238 396 238 318 C238 236 298 168 384 168 Z';
// 탈것(동물) 옆모습 밑그림: 머리가 왼쪽 · 네 다리 (박스 77~691 × 115~397 안)
const RIDE_BODY = 'M150 214 Q132 166 168 140 L196 124 Q214 118 226 134 L262 196 Q300 214 360 214 L560 214 Q626 214 640 262 L668 230 Q684 222 680 246 L652 292 Q640 316 616 322 L616 392 L590 392 L584 324 L404 324 L398 392 L372 392 L366 322 Q300 310 268 280 L224 236 Q190 252 164 240 Z';
const RIDE_SADDLE = 'M396 214 Q440 186 490 214 Z';
const FRONT_EARS = 'M300 196 L272 84 L338 176 Z M468 196 L496 84 L430 176 Z';

const curve = (count, point) => Array.from({ length: count + 1 }, (_, i) => point((i / count) * Math.PI * 2));
function doodleStrokes(kind, w, h, color, px) {
  const stroke = (points) => ({ color, px, erase: false, points });
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.27;
  if (kind === 'face') return [
    stroke(curve(48, (a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r])),
    stroke([[cx - r * .38, cy - r * .2], [cx - r * .38 + .01, cy - r * .2]]),
    stroke([[cx + r * .38, cy - r * .2], [cx + r * .38 + .01, cy - r * .2]]),
    stroke(Array.from({ length: 17 }, (_, i) => {
      const a = Math.PI * .18 + (Math.PI * .64 * i) / 16;
      return [cx + Math.cos(a) * r * .55, cy + Math.sin(a) * r * .48];
    })),
  ];
  if (kind === 'star') {
    const points = Array.from({ length: 11 }, (_, i) => {
      const a = -Math.PI / 2 + (Math.PI * 2 * i) / 10;
      const radius = i % 2 ? r * .45 : r;
      return [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius];
    });
    return [stroke(points)];
  }
  if (kind === 'heart') {
    const points = Array.from({ length: 49 }, (_, i) => {
      const t = (Math.PI * 2 * i) / 48;
      return [cx + (16 * Math.sin(t) ** 3 / 18) * r, cy - ((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 18) * r];
    });
    return [stroke(points)];
  }
  return [];
}

export default function DrawCanvas({ onReady, disabled, vehicleGuide = true, label: labelProp, view = 'side', toolsTo, active = true, square = false, subject = 'car' }) {
  const { t } = useI18n();
  const label = labelProp ?? t('drawDefaultLabel');
  const ride = subject === 'ride';
  const w = square ? H : W, h = H;
  const G = square ? SQUARE_GUIDE : GUIDES[view] ?? GUIDES.side;
  const front = vehicleGuide && view === 'front';
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const strokes = useRef([]);          // [{ color, px, erase, points: [[x,y], ...] }] · 채우기는 { fill: true, color, points: [[x,y]] }
  const past = useRef([]);             // 작업 전 획 목록 스냅샷
  const future = useRef([]);           // 실행 취소한 획 목록 스냅샷
  const [color, setColor] = useState(COLORS[0]);
  const [px, setPx] = useState(10);
  const [erase, setErase] = useState(false);
  const [fill, setFill] = useState(false);   // 페인트 통
  const [count, setCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const tipId = useId();
  const [down, setDown] = useState(false);   // 펜을 대는 순간부터 가이드를 흐리게

  // 획 목록을 처음부터 다시 그린다. 되돌리기·지우기가 이 한 함수로 끝난다
  const repaint = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokes.current) {
      if (s.fill) {
        const img = ctx.getImageData(0, 0, w, h);
        if (floodFill(img.data, w, h, s.points[0][0], s.points[0][1], s.color)) ctx.putImageData(img, 0, 0);
        continue;
      }
      ctx.strokeStyle = s.erase ? '#ffffff' : s.color;
      ctx.lineWidth = s.erase ? s.px * 2 : s.px;
      ctx.beginPath();
      s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      // 점 하나만 찍은 획도 보이게
      if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.01, s.points[0][1]);
      ctx.stroke();
    }
  }, [h, w]);

  useEffect(() => { repaint(); }, [repaint]);

  const at = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h];
  };

  const start = (e) => {
    if (disabled) return;
    if (fill) {
      // 페인트 통: 누른 자리에서 바로 채우고 끝 (드래그 없음)
      const p = at(e);
      const ctx = canvasRef.current.getContext('2d');
      const img = ctx.getImageData(0, 0, w, h);
      if (!floodFill(img.data, w, h, p[0], p[1], color)) return;   // 이미 그 색이면 기록도 안 남김
      ctx.putImageData(img, 0, 0);
      past.current.push(strokes.current);
      if (past.current.length > 100) past.current.shift();
      future.current = [];
      strokes.current = [...strokes.current, { fill: true, color, points: [p] }];
      setCount(strokes.current.length);
      setRedoCount(0);
      return;
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    setDown(true);
    past.current.push(strokes.current);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    strokes.current = [...strokes.current, { color, px, erase, points: [at(e)] }];
    setRedoCount(0);
    repaint();
  };
  // 그리는 중에는 새 마디만 덧그린다 (채우기가 섞여 있으면 매번 처음부터 다시 그리기엔 무겁다)
  const move = (e) => {
    if (!drawing.current) return;
    const s = strokes.current[strokes.current.length - 1];
    const prev = s.points[s.points.length - 1];
    const p = at(e);
    s.points.push(p);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = s.erase ? '#ffffff' : s.color;
    ctx.lineWidth = s.erase ? s.px * 2 : s.px;
    ctx.beginPath();
    ctx.moveTo(prev[0], prev[1]);
    ctx.lineTo(p[0], p[1]);
    ctx.stroke();
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setDown(false);
    setCount(strokes.current.length);
  };

  const undo = useCallback(() => {
    if (drawing.current || !past.current.length) return;
    future.current.push(strokes.current);
    strokes.current = past.current.pop();
    setCount(strokes.current.length);
    setRedoCount(future.current.length);
    repaint();
  }, [repaint]);
  const redo = useCallback(() => {
    if (drawing.current || !future.current.length) return;
    past.current.push(strokes.current);
    strokes.current = future.current.pop();
    setCount(strokes.current.length);
    setRedoCount(future.current.length);
    repaint();
  }, [repaint]);
  const clear = () => {
    if (!strokes.current.length) return;
    past.current.push(strokes.current);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    strokes.current = [];
    setCount(0);
    setRedoCount(0);
    repaint();
  };

  const addTemplate = useCallback((kind) => {
    const additions = doodleStrokes(kind, w, h, color, Math.max(px, 10));
    if (!additions.length) return;
    past.current.push(strokes.current);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    strokes.current = [...strokes.current, ...additions];
    setCount(strokes.current.length);
    setRedoCount(0);
    repaint();
  }, [color, h, px, repaint, w]);

  useEffect(() => {
    if (!active || disabled) return undefined;
    const shortcut = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [active, disabled, undo, redo]);

  // 지금 그림을 PNG 로. 백엔드 업로드가 받는 그대로의 바이트
  const toBlob = useCallback(
    () => new Promise((resolve) => canvasRef.current.toBlob(resolve, 'image/png')),
    [],
  );
  // 실제 칠해진 픽셀로 크기를 잰다. 지우개로 지운 자리·흰색 선은 빠짐
  const measure = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    const bounds = ctx ? inkBounds(ctx.getImageData(0, 0, w, h).data, w, h) : null;
    return { bounds, guide: G, tooSmall: isTooSmall(bounds, G) };
  }, [G, h, w]);
  useEffect(() => {
    onReady?.({ toBlob, measure, isEmpty: () => strokes.current.length === 0, addTemplate });
  }, [onReady, toBlob, measure, addTemplate, count]);

  const tip = (
    <p className="draw-tip" id={tipId}>
      {front ? t('drawTipFront') : vehicleGuide && ride ? t('drawTipRide') : vehicleGuide ? t('drawTipCar') : t('drawTipFree')}
    </p>
  );
  const tools = (
    <div className="draw-tools">
      <div className="draw-colors">{/* 색을 고르면 지우개는 풀리고, 채우기 중이면 그 색으로 계속 채운다 */}
        {COLORS.map((c) => (
          <button
            key={c} type="button" title={c === '#ffffff' ? t('drawWhite') : c}
            className={`draw-swatch${!erase && color === c ? ' sel' : ''}`}
            style={{ background: c }}
            onClick={() => { setColor(c); setErase(false); }}
          />
        ))}
      </div>
      <div className="draw-sizes">
        {SIZES.map((s) => (
          <button key={s.id} type="button" className={`btn${!erase && !fill && px === s.px ? ' green' : ''}`}
            onClick={() => { setPx(s.px); setErase(false); setFill(false); }}>{t(s.label)}</button>
        ))}
        <button type="button" className={`btn${fill ? ' green' : ''}`} aria-pressed={fill} title={t('drawFillHelp')}
          onClick={() => { setFill((v) => !v); setErase(false); }}>{t('drawFill')}</button>
        <button type="button" className={`btn${erase ? ' green' : ''}`} onClick={() => { setErase((v) => !v); setFill(false); }}>{t('drawEraser')}</button>
        <button type="button" className="btn" onClick={undo} disabled={!past.current.length} title="Ctrl+Z">{t('drawUndo')}</button>
        <button type="button" className="btn" onClick={redo} disabled={!redoCount} title="Ctrl+Y · Ctrl+Shift+Z">{t('drawRedo')}</button>
        <button type="button" className="btn" onClick={clear} disabled={!count}>{t('drawClearAll')}</button>
      </div>
    </div>
  );
  const fit = toolsTo !== undefined;

  return (
    <div className={`draw${fit ? ' fit' : ''}`}>
      {!fit && tools}
      {fit && active && toolsTo && createPortal(<>{tools}{tip}</>, toolsTo)}
      <div className="draw-stage">
        <canvas
          ref={canvasRef} width={w} height={h} className={`draw-board${fill ? ' filling' : ''}`}
          aria-label={t('drawBoardAria', { label })} aria-describedby={!fit || (active && toolsTo) ? tipId : undefined}
          onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} onPointerCancel={end}
        />
        {/* viewBox 가 판과 같은 768×512 라서 화면이 줄면 점선·글자도 같은 비율로 줄어든다 */}
        <svg
          className={`draw-guide${down || count ? ' faded' : ''}`} viewBox={`0 0 ${w} ${h}`}
          aria-hidden="true" data-testid="draw-guide"
        >
          <text x={w / 2} y={Math.max(24, G.y - 22)} textAnchor="middle" className="draw-guide-text">{vehicleGuide ? t(guideTextKey(subject, front)) : t('drawGuideFree')}</text>
          {front && <><path d={FRONT_BODY} className="draw-guide-car" /><path d={FRONT_EARS} className="draw-guide-car" />
          <circle cx="342" cy="300" r="12" className="draw-guide-glass" /><circle cx="426" cy="300" r="12" className="draw-guide-glass" /></>}
          {vehicleGuide && !front && ride && <><path d={RIDE_BODY} className="draw-guide-car" data-subject="ride" /><path d={RIDE_SADDLE} className="draw-guide-glass" />
          <circle cx="186" cy="160" r="8" className="draw-guide-light" /></>}
          {vehicleGuide && !front && !ride && <><path d={CAR_BODY} className="draw-guide-car" data-subject="car" />
          <path d={CAR_WINDOWS} className="draw-guide-glass" />
          <circle cx="214" cy="338" r="40" className="draw-guide-car" />
          <circle cx="566" cy="338" r="40" className="draw-guide-car" />
          <circle {...HEADLIGHT} className="draw-guide-light" /></>}
          <rect x={G.x} y={G.y} width={G.w} height={G.h} rx="14" className="draw-guide-box" />
          <text x={G.x + 12} y={G.y + G.h - 12} className="draw-guide-label">{t('drawGuideBox')}</text>
        </svg>
        {vehicleGuide && !front && <svg className="draw-heading" viewBox={`0 0 ${w} ${h}`} aria-hidden="true" data-testid="draw-heading">
          <text x={G.x / 2} y={h / 2} textAnchor="middle" className="draw-heading-front">{t('drawFrontLabel')}</text>
          <text x={w - G.x / 2} y={h / 2} textAnchor="middle" className="draw-heading-back">{t('drawBackLabel')}</text>
        </svg>}
      </div>
      {!fit && tip}
    </div>
  );
}
