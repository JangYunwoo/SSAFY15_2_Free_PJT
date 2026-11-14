import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import DrawnVehiclePreview from './DrawnVehiclePreview.jsx';
import DrawnRegionMap from './DrawnRegionMap.jsx';
import { PALETTE } from './vehicleCustomization/ColorPanel.jsx';
import { SWATCHES } from '../game/paintDraft.js';
import { applyLook } from '../vehicle/drawing3d/generate.js';
import { setThickness } from '../vehicle/drawing3d/inflate.js';
import { THICKNESS, stepThickness, thicknessOf } from '../vehicle/drawing3d/thickness.js';
import { DEFAULT_WHEEL_FIT, isDefaultFit, WHEEL_FIT, WHEEL_FIT_KEYS, wheelFitOf } from '../vehicle/drawing3d/wheelFit.js';
import { FINISHES, edgeColor, regionColor } from '../vehicle/drawing3d/look.js';
import { canRedo, canUndo, initLookEditor, isChanged, lookReducer } from '../vehicle/drawing3d/lookEditor.js';
import { sharedStickers } from '../vehicle/drawing3d/stickers.js';
import '../styles/vehicleCustomization.css';
import { useI18n } from '../i18n.js';

// ============================================================
//  그린 탈것 꾸미기: 모양(두께 · 바퀴) → 영역 색칠 · 게임 팔레트 → 재질 + 되돌리기·다시·초기화
//  - 생성 직후 자동으로 여기로 온다 (생성 결과를 바로 확정하지 않음)
//  - 3D 미리보기는 섬에서 탈 몸통과 같은 텍스처·재질을 실시간으로 바꾼다 (applyLook)
//  - 몸통을 누르면 그 영역 고르기 (색칠 탭으로)
//  - 무늬 · 스티커 탭은 뺐다 (1025 #2). 예전에 붙인 무늬 · 스티커는 look 에 남아 그대로 그려진다
//  - 모양 탭(부풀린 몸만): 두께 − [값] + (한 번 = 한 단계, 꾹 누르면 연속 · 지오메트리만 다시 채움),
//    바퀴 넣기 / 빼기 (앞모습 · 앞+옆 몸은 model.wheels, 옆모습 몸은 model.noWheels — 옆모습은 원래 바퀴가 있음). 값 → 저장 문서
//    바퀴가 보이면 바퀴 맞춤 게이지 3개(높낮이 · 좌우 간격 · 앞뒤 간격, model.wheelFit) + 자동으로(기본값)
//    두께 · 게이지를 바꾸면 REFIT_MS 뒤에 미리보기 바퀴 · 띄움을 다시 맞춘다 (끄는 중에 계속 다시 만들지 않게)
//  - 모양은 차 꾸미기(.vc-*) 그대로: 넓으면 미리보기 | 도구 두 칸, 좁으면(모바일) 한 칸
// ============================================================
const TABS = ['shape', 'color', 'finish'];   // 모양은 부풀린 몸만
const HOLD_DELAY = 400, HOLD_EVERY = 110;
const REFIT_MS = 200;   // 두께 · 바퀴 게이지를 바꾼 뒤 미리보기 바퀴를 다시 맞추기까지   // 꾹 누르기: 이만큼 뒤부터 이 간격으로 한 단계씩 (ms)
const hexOk = (c) => /^#[0-9a-f]{6}$/i.test(c);
// 좁은 화면(모바일)은 미리보기를 낮게: 도구가 한 화면에 더 보이게
const previewHeight = () => (typeof window !== 'undefined' && window.innerWidth < 720 ? 240 : 320);

export default function DrawnVehicleCustomizer({ model, onDone, doneLabel = null, children }) {
  const { t } = useI18n();
  const [s, dispatch] = useReducer(lookReducer, model, (m) => initLookEditor(m.look, m.initialLook ?? m.look));
  const inflated = model.kind === 'inflate';
  const [tab, setTab] = useState(inflated ? 'shape' : 'color');
  const [target, setTarget] = useState(model.kind === 'chassis' ? model.slots.body : 0);     // 색칠할 곳: 영역 번호 또는 'edge'
  const [stock, setStock] = useState(null);    // 스티커 이미지: 예전에 붙인 스티커를 그대로 그리려고만 받음
  const L = s.look;
  const car = model.kind === 'chassis';   // 자동차: 차체 · 보조 색과 재질만
  const tabs = inflated ? TABS : TABS.filter((id) => id !== 'shape');
  const carChips = car ? [['body', t('drawnCarBody'), model.slots.body], ...(model.slots.secondary === null ? [] : [['secondary', t('drawnCarSecondary'), model.slots.secondary]])] : null;
  const [thick, setThick] = useState(() => thicknessOf(model.thickness));
  const sideBody = model.view === 'side';   // 옆모습 몸은 원래 바퀴가 있음 → 빼기만 따로 적는다 (noWheels)
  const [wheels, setWheels] = useState(sideBody ? model.noWheels !== true : model.wheels === true);
  const canWheels = inflated;
  const [fit, setFit] = useState(() => wheelFitOf(model.wheelFit));
  const [refit, setRefit] = useState(0);   // 미리보기 바퀴 다시 맞추기 (디바운스)
  const refitTimer = useRef(null);
  const scheduleRefit = () => { clearTimeout(refitTimer.current); refitTimer.current = setTimeout(() => setRefit((n) => n + 1), REFIT_MS); };
  useEffect(() => () => clearTimeout(refitTimer.current), []);
  const changeFit = (next) => { model.wheelFit = wheelFitOf(next); setFit(model.wheelFit); scheduleRefit(); };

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
    if (p.side === 'region') { if (Number.isInteger(p.region)) { setTarget(p.region); setTab('color'); } return; }   // 앞+옆 몸 (지붕 포함 · twoViewRegionAt)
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
    scheduleRefit();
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
            <button type="button" className="btn" disabled={!canUndo(s)} onClick={() => dispatch({ type: 'undo' })} title="Ctrl+Z">↶ {t('drawnUndo')}</button>
            <button type="button" className="btn" disabled={!canRedo(s)} onClick={() => dispatch({ type: 'redo' })} title="Ctrl+Y">↷ {t('drawnRedo')}</button>
            <button type="button" className="btn" disabled={!isChanged(s)} onClick={() => dispatch({ type: 'reset' })}>{t('drawnReset')}</button>
          </div>
          {/* 바퀴를 넣고 빼면 섀시(바퀴 · 띄움)가 바뀌어 미리보기를 다시 만든다 */}
          <DrawnVehiclePreview key={wheels ? 'wheels' : 'bare'} refit={refit} model={model} height={previewHeight()} onPick={pick} label={t('drawnCustomPreview')} />
          <p className="vc-cap">{t('drawnCustomPreviewHelp')}</p>
        </div>

        <div className="vc-side">
          <div className="vc-chips" role="tablist" aria-label={t('drawnTools')}>
            {tabs.map((id) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`vc-chip${tab === id ? ' sel' : ''}`} onClick={() => setTab(id)}>{t(`drawnTab${id[0].toUpperCase()}${id.slice(1)}`)}</button>
            ))}
          </div>

          {tab === 'shape' && inflated && (
            <section className="vc-section" aria-label={t('drawnTabShape')}>
              <h3>{t('drawnThickness')} <small>{THICKNESS.min}× ~ {THICKNESS.max}×</small></h3>
              <div className="vc-row drawn-stepper" role="group" aria-label={t('drawnThickness')}>
                {stepper(-1, t('drawnThinner'), '−')}
                <output aria-live="polite">{thick.toFixed(1)}×</output>
                {stepper(1, t('drawnThicker'), '+')}
              </div>
              <p className="vc-cap">{t(model.view === 'side' ? 'drawnThicknessSideHelp' : 'drawnThicknessFrontHelp')}</p>
              <h3>{t('drawnWheels')}</h3>
              {canWheels ? <>
                <div className="vc-row" role="radiogroup" aria-label={t('drawnWheels')}>
                  <button type="button" role="radio" aria-checked={wheels} className={`btn${wheels ? ' green' : ''}`} onClick={() => !wheels && toggleWheels()}>{t('drawnAddWheels')}</button>
                  <button type="button" role="radio" aria-checked={!wheels} className={`btn${!wheels ? ' green' : ''}`} onClick={() => wheels && toggleWheels()}>{t('drawnRemoveWheels')}</button>
                </div>
                <p className="vc-cap">{t('drawnWheelsHelp')}</p>
                {wheels && <div className="drawn-wheel-fit" role="group" aria-label={t('drawnWheelFit')}>
                  {WHEEL_FIT_KEYS.map((k) => {
                    const label = t(`drawnWheel${k[0].toUpperCase()}${k.slice(1)}`);
                    return (
                      <label key={k} className="drawn-gauge">
                        <span>{label}</span>
                        <input type="range" min={WHEEL_FIT[k].min} max={WHEEL_FIT[k].max} step={WHEEL_FIT[k].step} value={fit[k]} aria-label={label}
                          onChange={(e) => changeFit({ ...fit, [k]: Number(e.target.value) })} />
                        <output>{k === 'sink' ? fit[k].toFixed(2) : `${fit[k].toFixed(2)}×`}</output>
                      </label>
                    );
                  })}
                  <p className="vc-cap">{t('drawnWheelSinkHelp')}</p>
                  <button type="button" className="btn" disabled={isDefaultFit(fit)} onClick={() => changeFit(DEFAULT_WHEEL_FIT)}>{t('drawnWheelAuto')}</button>
                </div>}
              </> : <p className="vc-cap">{t('drawnSideWheelsHelp')}</p>}
            </section>
          )}

          {tab === 'color' && (
            <section className="vc-section" aria-label={t('drawnTabColor')}>
              <h3>{t('drawnPaintTarget')} <small>{t('drawnFoundRegions')}</small></h3>
              <div className="vc-chips">
                {car ? carChips.map(([key, label, id]) => (
                  <button key={key} type="button" className={`vc-chip drawn-region${target === id ? ' sel' : ''}`} onClick={() => setTarget(id)}>
                    <i style={{ background: regionColor(model.paint, L, id) }} />{label}
                  </button>
                )) : model.paint.regions.map((r) => (
                  <button key={r.id} type="button" className={`vc-chip drawn-region${target === r.id ? ' sel' : ''}`} onClick={() => setTarget(r.id)}>
                    <i style={{ background: regionColor(model.paint, L, r.id) }} />{t('drawnRegion', { number: r.id + 1 })}
                  </button>
                ))}
                {!inflated && !car && <button type="button" className={`vc-chip drawn-region${target === 'edge' ? ' sel' : ''}`} onClick={() => setTarget('edge')}>
                  <i style={{ background: edgeColor(model.paint, L) }} />{t('drawnEdgeFace')}
                </button>}
              </div>
              {!car && typeof target === 'number' && <>
                <DrawnRegionMap model={model} look={L} target={target} />
                <p className="vc-cap">{t('drawnRegionHelp')}</p>
              </>}
              <h3>{t('drawnGamePalette')}</h3>
              <div className="vc-palette">
                {SWATCHES.map((c) => (
                  <button key={c} type="button" className={`vc-swatch${targetColor.toLowerCase() === c.toLowerCase() ? ' sel' : ''}`} style={{ background: c }} aria-label={t('drawnColorCode', { color: c })} onClick={() => paint(c.toLowerCase())} />
                ))}
              </div>
              <div className="vc-row">
                <label>{t('drawnPickColor')} <input type="color" value={targetColor} onChange={(e) => hexOk(e.target.value) && paint(e.target.value.toLowerCase())} /></label>
                {target === 'edge' && L.edge && <button type="button" className="btn" onClick={() => dispatch({ type: 'edgeColor', color: null })}>{t('drawnFollowEdgeColor')}</button>}
              </div>
              {!car && <><h3>{t('drawnPaintSet')} <small>{t('drawnLargestFirst')}</small></h3>
              <div className="vc-palette">
                {PALETTE.map(([b, c]) => (
                  <button key={b + c} type="button" className="vc-swatch" style={{ background: `linear-gradient(135deg, ${b} 60%, ${c} 60%)` }} aria-label={t('drawnPaletteColors', { first: b, second: c })}
                    onClick={() => dispatch({ type: 'palette', colors: [b.toLowerCase(), c.toLowerCase()] })} />
                ))}
              </div></>}
            </section>
          )}

          {tab === 'finish' && (
            <section className="vc-section" aria-label={t('drawnTabFinish')}>
              <h3>{t('drawnTabFinish')}</h3>
              <div className="vc-row" role="radiogroup" aria-label={t('drawnTabFinish')}>
                {FINISHES.map((f) => (
                  <button key={f} type="button" role="radio" aria-checked={L.finish === f} className={`btn${L.finish === f ? ' green' : ''}`} onClick={() => dispatch({ type: 'finish', finish: f })}>{t(`vehicleFinish${f[0].toUpperCase()}${f.slice(1)}`)}</button>
                ))}
              </div>
              <p className="vc-cap">{t('drawnFinishHelp')}</p>
            </section>
          )}

          <div className="vc-row vc-actions">
            {children}
            <button type="button" className="btn green big" onClick={() => onDone?.(L)}>{doneLabel ?? t('drawnCustomizeDone')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
