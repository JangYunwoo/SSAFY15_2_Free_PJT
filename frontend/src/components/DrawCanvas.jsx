import { useCallback, useEffect, useRef, useState } from 'react';

// ============================================================
//  내 차 그리기 판
//  - 흰 바탕에 그림: AI 는 배경이 단순할수록 차 모양을 잘 잡아 냄
//  - 되돌리기는 획 단위 (점 단위로 되돌리면 한참 눌러야 함)
//  - 포인터 이벤트 하나로 마우스·터치·펜을 같이 받음
// ============================================================

const COLORS = ['#2b2b33', '#ff6b6b', '#ff8fa3', '#ffb703', '#6ad28a', '#5aa9e6', '#9b7ede', '#8b5e3c', '#ffffff'];
const SIZES = [{ id: 'thin', label: '가늘게', px: 4 }, { id: 'mid', label: '보통', px: 10 }, { id: 'bold', label: '굵게', px: 22 }];
const W = 768, H = 512;   // 가로로 긴 판: 차는 옆·앞에서 보면 가로가 길다

export default function DrawCanvas({ onReady, disabled }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const strokes = useRef([]);          // [{ color, px, erase, points: [[x,y], ...] }]
  const [color, setColor] = useState(COLORS[0]);
  const [px, setPx] = useState(10);
  const [erase, setErase] = useState(false);
  const [count, setCount] = useState(0);

  // 획 목록을 처음부터 다시 그린다. 되돌리기·지우기가 이 한 함수로 끝난다
  const repaint = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokes.current) {
      ctx.strokeStyle = s.erase ? '#ffffff' : s.color;
      ctx.lineWidth = s.erase ? s.px * 2 : s.px;
      ctx.beginPath();
      s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      // 점 하나만 찍은 획도 보이게
      if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.01, s.points[0][1]);
      ctx.stroke();
    }
  }, []);

  useEffect(() => { repaint(); }, [repaint]);

  const at = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };

  const start = (e) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    strokes.current.push({ color, px, erase, points: [at(e)] });
    repaint();
  };
  const move = (e) => {
    if (!drawing.current) return;
    strokes.current[strokes.current.length - 1].points.push(at(e));
    repaint();
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setCount(strokes.current.length);
  };

  const undo = () => { strokes.current.pop(); setCount(strokes.current.length); repaint(); };
  const clear = () => { strokes.current = []; setCount(0); repaint(); };

  // 지금 그림을 PNG 로. 백엔드 업로드가 받는 그대로의 바이트
  const toBlob = useCallback(
    () => new Promise((resolve) => canvasRef.current.toBlob(resolve, 'image/png')),
    [],
  );
  useEffect(() => { onReady?.({ toBlob, isEmpty: () => strokes.current.length === 0 }); }, [onReady, toBlob, count]);

  return (
    <div className="draw">
      <div className="draw-tools">
        <div className="draw-colors">
          {COLORS.map((c) => (
            <button
              key={c} type="button" title={c === '#ffffff' ? '흰색' : c}
              className={`draw-swatch${!erase && color === c ? ' sel' : ''}`}
              style={{ background: c }}
              onClick={() => { setColor(c); setErase(false); }}
            />
          ))}
        </div>
        <div className="draw-sizes">
          {SIZES.map((s) => (
            <button key={s.id} type="button" className={`btn${!erase && px === s.px ? ' green' : ''}`}
              onClick={() => { setPx(s.px); setErase(false); }}>{s.label}</button>
          ))}
          <button type="button" className={`btn${erase ? ' green' : ''}`} onClick={() => setErase((v) => !v)}>지우개</button>
          <button type="button" className="btn" onClick={undo} disabled={!count}>되돌리기</button>
          <button type="button" className="btn" onClick={clear} disabled={!count}>전부 지우기</button>
        </div>
      </div>
      <canvas
        ref={canvasRef} width={W} height={H} className="draw-board"
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} onPointerCancel={end}
      />
      <p className="draw-tip">
        자동차를 <b>옆에서 본 모습</b>으로 크게 그리면 잘 만들어져요. 바탕은 흰색으로 두세요.
      </p>
    </div>
  );
}
