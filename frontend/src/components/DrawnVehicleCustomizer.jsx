import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import DrawnVehiclePreview from './DrawnVehiclePreview.jsx';
import DrawnRegionMap from './DrawnRegionMap.jsx';
import { PALETTE } from './vehicleCustomization/ColorPanel.jsx';
import { SWATCHES } from '../game/paintDraft.js';
import { applyLook } from '../vehicle/drawing3d/generate.js';
import { setThickness } from '../vehicle/drawing3d/inflate.js';
import { THICKNESS, stepThickness, thicknessOf } from '../vehicle/drawing3d/thickness.js';
import { FINISH_LABEL, FINISHES, edgeColor, regionColor } from '../vehicle/drawing3d/look.js';
import { canRedo, canUndo, initLookEditor, isChanged, lookReducer } from '../vehicle/drawing3d/lookEditor.js';
import { sharedStickers } from '../vehicle/drawing3d/stickers.js';
import '../styles/vehicleCustomization.css';

// ============================================================
//  그린 탈것 꾸미기: 모양(두께 · 바퀴) → 영역 색칠 · 게임 팔레트 → 재질 + 되돌리기·다시·초기화
//  - 생성 직후 자동으로 여기로 온다 (생성 결과를 바로 확정하지 않음)
//  - 3D 미리보기는 섬에서 탈 몸통과 같은 텍스처·재질을 실시간으로 바꾼다 (applyLook)
//  - 몸통을 누르면 그 영역 고르기 (색칠 탭으로)
//  - 무늬 · 스티커 탭은 뺐다 (1025 #2). 예전에 붙인 무늬 · 스티커는 look 에 남아 그대로 그려진다
//  - 모양 탭(부풀린 몸만): 두께 − [값] + (한 번 = 한 단계, 꾹 누르면 연속 · 지오메트리만 다시 채움),
//    바퀴 넣기 / 빼기 (앞모습 · 앞+옆 몸은 model.wheels, 옆모습 몸은 model.noWheels — 옆모습은 원래 바퀴가 있음). 값 → 저장 문서
//  - 모양은 차 꾸미기(.vc-*) 그대로: 넓으면 미리보기 | 도구 두 칸, 좁으면(모바일) 한 칸
// ============================================================
const TABS = [['shape', '모양'], ['color', '색칠'], ['finish', '재질']];   // 모양은 부풀린 몸만
const HOLD_DELAY = 400, HOLD_EVERY = 110;   // 꾹 누르기: 이만큼 뒤부터 이 간격으로 한 단계씩 (ms)
const hexOk = (c) => /^#[0-9a-f]{6}$/i.test(c);
// 좁은 화면(모바일)은 미리보기를 낮게: 도구가 한 화면에 더 보이게
const previewHeight = () => (typeof window !== 'undefined' && window.innerWidth < 720 ? 240 : 320);

export default function DrawnVehicleCustomizer({ model, onDone, doneLabel = '꾸미기 완료', children }) {
  const [s, dispatch] = useReducer(lookReducer, model, (m) => initLookEditor(m.look, m.initialLook ?? m.look));
  const inflated = model.kind === 'inflate';
  const [tab, setTab] = useState(inflated ? 'shape' : 'color');
  const [target, setTarget] = useState(model.kind === 'chassis' ? model.slots.body : 0);     // 색칠할 곳: 영역 번호 또는 'edge'
  const [stock, setStock] = useState(null);    // 스티커 이미지: 예전에 붙인 스티커를 그대로 그리려고만 받음
  const L = s.look;
  const car = model.kind === 'chassis';   // 자동차: 차체 · 보조 색과 재질만
  const tabs = inflated ? TABS : TABS.filter(([id]) => id !== 'shape');
  const carChips = car ? [['body', '차체', model.slots.body], ...(model.slots.secondary === null ? [] : [['secondary', '보조', model.slots.secondary]])] : null;
  const [thick, setThick] = useState(() => thicknessOf(model.thickness));
  const sideBody = model.view === 'side';   // 옆모습 몸은 원래 바퀴가 있음 → 빼기만 따로 적는다 (noWheels)
  const [wheels, setWheels] = useState(sideBody ? model.noWheels !== true : model.wheels === true);
  const canWheels = inflated;

  useEffect(() => {
    let live = true;
    sharedStickers().then((m) => { if (live) setStock(m); }).catch(() => {});
    return () => { live = false; };
  }, []);
  // 문서가 바뀔 때마다 몸통에 바로 입힘 (스티커 이미지가 오면 한 번 더)
  useEffect(() => { applyLook(model, L, stock ?? undefined); }, [model, L, stock]);

  // Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) — 입력칸에서 타이핑 중에는 브라우저 기본 동작
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.target?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); dispatch({ type: 'undo' }); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); dispatch({ type: 'redo' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const paint = (color) => dispatch(target === 'edge' ? { type: 'edgeColor', color } : { type: 'regionColor', region: target, color });
  const targetColor = target === 'edge' ? edgeColor(model.paint, L) : regionColor(model.paint, L, target);

  const pick = useCallback((p) => {
    if (p.side === 'edge') { setTarget('edge'); setTab('color'); return; }
    if (p.side === 'slot') { const id = p.slot === 'secondary' ? model.slots.secondary : model.slots.body; if (id !== null) { setTarget(id); setTab('color'); } return; }
    const { width: w, height: h } = model.paint;
    const labels = p.side === 'back' ? model.back.labels : model.paint.labels;   // 뒤 장은 작은 무늬를 지운 지도
    const x = Math.min(w - 1, Math.floor(p.u * w)), y = Math.min(h - 1, Math.floor(p.v * h));
    setTarget(labels[y * w + x]); setTab('color');
  }, [model]);

  // 두께 − / +: 한 번 누르면 한 단계, 꾹 누르면 HOLD_DELAY 뒤부터 연속. 끝에 닿으면 멈춤
  const thickRef = useRef(thick), hold = useRef(null);
  const bump = (dir) => {
    const t = stepThickness(thickRef.current, dir);
    if (t === thickRef.current) return false;
    setThickness(model, t);
    thickRef.current = t; setThick(t);
    return true;
  };
  const stopHold = () => { clearTimeout(hold.current); hold.current = null; };
  const startHold = (dir) => (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    stopHold();
    if (!bump(dir)) return;
    const loop = (ms) => { hold.current = setTimeout(() => { if (bump(dir)) loop(HOLD_EVERY); else stopHold(); }, ms); };
    loop(HOLD_DELAY);
  };
  useEffect(() => stopHold, []);
  // 마우스 · 터치는 누르는 순간(pointerdown) 한 단계, 키보드(Enter · Space)는 click(detail 0)으로 한 단계
  const stepper = (dir, label, text) => (
    <button type="button" className="btn" aria-label={label} disabled={dir < 0 ? thick <= THICKNESS.min : thick >= THICKNESS.max}
      onPointerDown={startHold(dir)} onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => { if (e.detail === 0) bump(dir); }}>{text}</button>
  );
  const toggleWheels = () => { if (sideBody) model.noWheels = wheels; else model.wheels = !wheels; setWheels(!wheels); };

  return (
    <div className="vc drawn-custom">
      <div className="vc-main">
        <div className="vc-stage">
          <div className="vc-row vc-toolbar">
            <button type="button" className="btn" disabled={!canUndo(s)} onClick={() => dispatch({ type: 'undo' })} title="Ctrl+Z">↶ 되돌리기</button>
            <button type="button" className="btn" disabled={!canRedo(s)} onClick={() => dispatch({ type: 'redo' })} title="Ctrl+Y">↷ 다시</button>
            <button type="button" className="btn" disabled={!isChanged(s)} onClick={() => dispatch({ type: 'reset' })}>처음 모양으로</button>
          </div>
          {/* 바퀴를 넣고 빼면 섀시(바퀴 · 띄움)가 바뀌어 미리보기를 다시 만든다 */}
          <DrawnVehiclePreview key={wheels ? 'wheels' : 'bare'} model={model} height={previewHeight()} onPick={pick} label="꾸미는 탈것 3D 미리보기" />
          <p className="vc-cap">드래그로 돌리고 휠·두 손가락으로 확대해요. 몸통을 누르면 그 부분을 칠할 수 있어요.</p>
        </div>

        <div className="vc-side">
          <div className="vc-chips" role="tablist" aria-label="꾸미기 도구">
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`vc-chip${tab === id ? ' sel' : ''}`} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>

          {tab === 'shape' && inflated && (
            <section className="vc-section" aria-label="모양">
              <h3>두께 <small>{THICKNESS.min}× ~ {THICKNESS.max}×</small></h3>
              <div className="vc-row drawn-stepper" role="group" aria-label="두께">
                {stepper(-1, '얇게', '−')}
                <output aria-live="polite">{thick.toFixed(1)}×</output>
                {stepper(1, '두껍게', '+')}
              </div>
              <p className="vc-cap">한 번 누르면 한 단계, 꾹 누르면 계속 바뀌어요. {model.view === 'side' ? '좌우 몸 폭이' : '앞뒤 두께와 좌우 몸 폭이'} 같이 바뀌고 그림 · 색은 그대로예요.</p>
              <h3>바퀴</h3>
              {canWheels ? <>
                <div className="vc-row" role="radiogroup" aria-label="바퀴">
                  <button type="button" role="radio" aria-checked={wheels} className={`btn${wheels ? ' green' : ''}`} onClick={() => !wheels && toggleWheels()}>바퀴 넣기</button>
                  <button type="button" role="radio" aria-checked={!wheels} className={`btn${!wheels ? ' green' : ''}`} onClick={() => wheels && toggleWheels()}>바퀴 빼기</button>
                </div>
                <p className="vc-cap">넣으면 몸 아래에 바퀴 4개가 보여요. 빼면 바퀴 없이 몸이 그대로 달려요.</p>
              </> : <p className="vc-cap">옆모습으로 그린 몸은 늘 바퀴가 달려 있어요.</p>}
            </section>
          )}

          {tab === 'color' && (
            <section className="vc-section" aria-label="색칠">
              <h3>칠할 곳 <small>그림에서 찾은 색 영역</small></h3>
              <div className="vc-chips">
                {car ? carChips.map(([key, label, id]) => (
                  <button key={key} type="button" className={`vc-chip drawn-region${target === id ? ' sel' : ''}`} onClick={() => setTarget(id)}>
                    <i style={{ background: regionColor(model.paint, L, id) }} />{label}
                  </button>
                )) : model.paint.regions.map((r) => (
                  <button key={r.id} type="button" className={`vc-chip drawn-region${target === r.id ? ' sel' : ''}`} onClick={() => setTarget(r.id)}>
                    <i style={{ background: regionColor(model.paint, L, r.id) }} />영역 {r.id + 1}
                  </button>
                ))}
                {!inflated && !car && <button type="button" className={`vc-chip drawn-region${target === 'edge' ? ' sel' : ''}`} onClick={() => setTarget('edge')}>
                  <i style={{ background: edgeColor(model.paint, L) }} />두께 면
                </button>}
              </div>
              {!car && typeof target === 'number' && <>
                <DrawnRegionMap model={model} look={L} target={target} />
                <p className="vc-cap">고른 영역이 그림에서 진하게 보여요. 3D 몸통을 눌러도 그 부분 영역이 골라져요.</p>
              </>}
              <h3>게임 팔레트</h3>
              <div className="vc-palette">
                {SWATCHES.map((c) => (
                  <button key={c} type="button" className={`vc-swatch${targetColor.toLowerCase() === c.toLowerCase() ? ' sel' : ''}`} style={{ background: c }} aria-label={`색 ${c}`} onClick={() => paint(c.toLowerCase())} />
                ))}
              </div>
              <div className="vc-row">
                <label>직접 고르기 <input type="color" value={targetColor} onChange={(e) => hexOk(e.target.value) && paint(e.target.value.toLowerCase())} /></label>
                {target === 'edge' && L.edge && <button type="button" className="btn" onClick={() => dispatch({ type: 'edgeColor', color: null })}>가장자리 색 따라가기</button>}
              </div>
              {!car && <><h3>한 벌로 칠하기 <small>넓은 영역부터</small></h3>
              <div className="vc-palette">
                {PALETTE.map(([b, c]) => (
                  <button key={b + c} type="button" className="vc-swatch" style={{ background: `linear-gradient(135deg, ${b} 60%, ${c} 60%)` }} aria-label={`팔레트 ${b} ${c}`}
                    onClick={() => dispatch({ type: 'palette', colors: [b.toLowerCase(), c.toLowerCase()] })} />
                ))}
              </div></>}
            </section>
          )}

          {tab === 'finish' && (
            <section className="vc-section" aria-label="재질">
              <h3>재질</h3>
              <div className="vc-row" role="radiogroup" aria-label="재질">
                {FINISHES.map((f) => (
                  <button key={f} type="button" role="radio" aria-checked={L.finish === f} className={`btn${L.finish === f ? ' green' : ''}`} onClick={() => dispatch({ type: 'finish', finish: f })}>{FINISH_LABEL[f]}</button>
                ))}
              </div>
              <p className="vc-cap">유광은 윤기, 메탈릭은 또렷한 명암과 차가운 가장자리 빛이 나요. 섬 그림체에 맞춰 거울 반사는 쓰지 않아요.</p>
            </section>
          )}

          <div className="vc-row vc-actions">
            {children}
            <button type="button" className="btn green big" onClick={() => onDone?.(L)}>{doneLabel}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
