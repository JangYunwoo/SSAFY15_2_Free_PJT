import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MARK_COLORS, MARK_TOOLS, drawAll, markWidth, toCanvas } from '../game/shotMarkup.js';
import { useI18n } from '../i18n.js';

// 표시 도구 이름 (game/shotMarkup.js MARK_TOOLS 와 같은 한국어)
const TOOL_KEYS = { pen: 'shotToolPen', circle: 'shotToolCircle', check: 'shotToolCheck', arrow: 'shotToolArrow' };

// 🐞 캡처한 화면에 표시하기 (1025 TODO 10번) — 펜 · 동그라미 · 체크 · 화살표 · 되돌리기 · 전부 지우기
//  [완료] 하면 표시를 합친 PNG dataURL 을 onDone 으로. 원본(base)은 그대로 두어 다시 열면 처음부터 고칠 수 있다
//  HUD 배율(zoom) 밖에 띄우려고 body 로 포털

export default function ShotMarkup({ base, marks: initial = [], onDone, onCancel }) {
  const { t } = useI18n();
  const canvasRef = useRef(null);
  const dialogRef = useRef(null);
  const imgRef = useRef(null);
  const drawing = useRef(null);
  const [marks, setMarks] = useState(initial);
  const [tool, setTool] = useState('circle');
  const [color, setColor] = useState(MARK_COLORS[0]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    dialogRef.current.showModal();
    const img = new Image();
    img.onload = () => {
      const c = canvasRef.current;
      c.width = img.width; c.height = img.height;
      imgRef.current = img;
      setReady(true);
    };
    img.src = base;
    const dialog = dialogRef.current;
    return () => dialog.close();
  }, [base]);

  useEffect(() => {
    if (!ready) return;
    drawAll(canvasRef.current.getContext('2d'), imgRef.current, drawing.current ? [...marks, drawing.current] : marks);
  }, [ready, marks]);

  const at = (e) => {
    const c = canvasRef.current;
    return toCanvas(c.getBoundingClientRect(), c, e.clientX, e.clientY);
  };
  const redraw = () => drawAll(canvasRef.current.getContext('2d'), imgRef.current, [...marks, drawing.current]);
  const down = (e) => {
    if (!ready) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const c = canvasRef.current;
    drawing.current = { tool, color, width: markWidth(c.width, c.height), points: [at(e)] };
    redraw();
  };
  const move = (e) => {
    const d = drawing.current;
    if (!d) return;
    const p = at(e);
    if (d.tool === 'pen') d.points.push(p);
    else d.points = [d.points[0], p];
    redraw();
  };
  const up = () => {
    const d = drawing.current;
    if (!d) return;
    drawing.current = null;
    setMarks((m) => [...m, d]);
  };
  const done = () => {
    const c = canvasRef.current;
    drawAll(c.getContext('2d'), imgRef.current, marks);
    onDone(c.toDataURL('image/png'), marks);
  };

  return createPortal(
    <dialog ref={dialogRef} className="shot-markup" aria-label={t('shotAria')}
      onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <div className="shot-markup-bar" role="toolbar" aria-label={t('shotToolbar')}>
        {MARK_TOOLS.map(([v, l]) => (
          <button key={v} type="button" className={tool === v ? 'on' : ''} aria-pressed={tool === v} onClick={() => setTool(v)}>{TOOL_KEYS[v] ? t(TOOL_KEYS[v]) : l}</button>
        ))}
        <span className="shot-markup-colors">
          {MARK_COLORS.map((c) => (
            <button key={c} type="button" className={color === c ? 'on' : ''} aria-pressed={color === c} aria-label={t('drawColorAria', { color: c })}
              style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </span>
        <button type="button" disabled={!marks.length} onClick={() => setMarks((m) => m.slice(0, -1))}>{t('shotUndo')}</button>
        <button type="button" disabled={!marks.length} onClick={() => setMarks([])}>{t('drawClearAll')}</button>
      </div>
      <canvas ref={canvasRef} className="shot-markup-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      <p className="shot-markup-hint">{t('shotHint')}</p>
      <div className="shot-markup-actions">
        <button type="button" className="btn" onClick={onCancel}>{t('shotCancel')}</button>
        <button type="button" className="btn green" disabled={!ready} onClick={done}>{t('shotDone')}</button>
      </div>
    </dialog>,
    document.body,
  );
}
