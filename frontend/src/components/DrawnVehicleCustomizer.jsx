import { useCallback, useEffect, useReducer, useState } from 'react';
import DrawnVehiclePreview from './DrawnVehiclePreview.jsx';
import DrawnRegionMap from './DrawnRegionMap.jsx';
import { PALETTE } from './vehicleCustomization/ColorPanel.jsx';
import { SWATCHES } from '../game/paintDraft.js';
import { STOCK_URLS } from '../vehicle/template.js';
import { applyLook } from '../vehicle/drawing3d/generate.js';
import { PUFF, PUFFS, setPuff } from '../vehicle/drawing3d/inflate.js';
import { FINISH_LABEL, FINISHES, MAX_STICKERS, PATTERN_LABEL, PATTERNS, PATTERN_SCALE, STICKER_IDS, STICKER_SIZE, edgeColor, regionColor, stickerInfo } from '../vehicle/drawing3d/look.js';
import { canRedo, canUndo, initLookEditor, isChanged, lookReducer } from '../vehicle/drawing3d/lookEditor.js';
import { sharedStickers } from '../vehicle/drawing3d/stickers.js';
import '../styles/vehicleCustomization.css';

// ============================================================
//  그린 탈것 꾸미기: 영역 색칠 · 게임 팔레트 · 무늬 · 스티커 · 재질 + 되돌리기·다시·초기화
//  - 생성 직후 자동으로 여기로 온다 (생성 결과를 바로 확정하지 않음)
//  - 3D 미리보기는 섬에서 탈 몸통과 같은 텍스처·재질을 실시간으로 바꾼다 (applyLook)
//  - 몸통을 누르면: 색칠 탭은 그 영역 고르기, 스티커 탭은 그 자리에 붙이기(고른 스티커면 옮기기)
//  - 모양은 차 꾸미기(.vc-*) 그대로: 넓으면 미리보기 | 도구 두 칸, 좁으면(모바일) 한 칸
// ============================================================
const TABS = [['color', '색칠'], ['pattern', '무늬'], ['sticker', '스티커'], ['finish', '재질']];
const SHAPE_TAB = ['shape', '모양'];   // 부풀린 몸(앞모습)만: 통통함
const hexOk = (c) => /^#[0-9a-f]{6}$/i.test(c);
// 좁은 화면(모바일)은 미리보기를 낮게: 도구가 한 화면에 더 보이게
const previewHeight = () => (typeof window !== 'undefined' && window.innerWidth < 720 ? 240 : 320);

export default function DrawnVehicleCustomizer({ model, onDone, doneLabel = '꾸미기 완료', children }) {
  const [s, dispatch] = useReducer(lookReducer, model, (m) => initLookEditor(m.look, m.initialLook ?? m.look));
  const [tab, setTab] = useState('color');
  const [target, setTarget] = useState(model.kind === 'chassis' ? model.slots.body : 0);     // 색칠할 곳: 영역 번호 또는 'edge'
  const [stock, setStock] = useState(null);    // 스티커 이미지 (처음 쓸 때 받음)
  const [stockError, setStockError] = useState(false);
  const [armed, setArmed] = useState(STICKER_IDS[0]); // 몸통을 누르면 붙일 스티커
  const L = s.look, sel = s.selected, sticker = sel >= 0 ? L.stickers[sel] : null;
  const inflated = model.kind === 'inflate';
  const car = model.kind === 'chassis';   // 자동차: 차체 · 보조 색과 재질만 (무늬 · 스티커는 차종 옆면 템플릿 연결 뒤)
  const tabs = car ? TABS.filter(([id]) => id === 'color' || id === 'finish') : inflated ? [...TABS, SHAPE_TAB] : TABS;
  const carChips = car ? [['body', '차체', model.slots.body], ...(model.slots.secondary === null ? [] : [['secondary', '보조', model.slots.secondary]])] : null;
  const [puff, setPuffState] = useState(model.puff ?? 'normal');

  useEffect(() => {
    let live = true;
    sharedStickers().then((m) => { if (live) setStock(m); }).catch(() => { if (live) setStockError(true); });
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
    if (tab === 'sticker') {
      if (p.side !== 'face') return;
      if (sel >= 0) dispatch({ type: 'updateSticker', index: sel, patch: { u: p.u, v: p.v } });
      else dispatch({ type: 'addSticker', stockId: armed, at: { u: p.u, v: p.v } });
      return;
    }
    if (p.side === 'edge') { setTarget('edge'); setTab('color'); return; }
    if (p.side === 'slot') { const id = p.slot === 'secondary' ? model.slots.secondary : model.slots.body; if (id !== null) { setTarget(id); setTab('color'); } return; }
    const { width: w, height: h } = model.paint;
    const labels = p.side === 'back' ? model.back.labels : model.paint.labels;   // 뒤 장은 작은 무늬를 지운 지도
    const x = Math.min(w - 1, Math.floor(p.u * w)), y = Math.min(h - 1, Math.floor(p.v * h));
    setTarget(labels[y * w + x]); setTab('color');
  }, [tab, sel, armed, model]);

  // 슬라이더는 끄는 동안 한 번의 되돌리기로
  const slider = (label, value, [lo, hi], step, onChange, fmt = (v) => v) => (
    <label className="vc-slider">
      <span>{label}</span>
      <input type="range" min={lo} max={hi} step={step} value={value}
        onPointerDown={() => dispatch({ type: 'gestureStart' })} onPointerUp={() => dispatch({ type: 'gestureEnd' })}
        onKeyUp={() => dispatch({ type: 'gestureEnd' })} onBlur={() => dispatch({ type: 'gestureEnd' })}
        onChange={(e) => onChange(Number(e.target.value))} />
      <output>{fmt(value)}</output>
    </label>
  );

  return (
    <div className="vc drawn-custom">
      <div className="vc-main">
        <div className="vc-stage">
          <div className="vc-row vc-toolbar">
            <button type="button" className="btn" disabled={!canUndo(s)} onClick={() => dispatch({ type: 'undo' })} title="Ctrl+Z">↶ 되돌리기</button>
            <button type="button" className="btn" disabled={!canRedo(s)} onClick={() => dispatch({ type: 'redo' })} title="Ctrl+Y">↷ 다시</button>
            <button type="button" className="btn" disabled={!isChanged(s)} onClick={() => dispatch({ type: 'reset' })}>처음 모양으로</button>
          </div>
          <DrawnVehiclePreview model={model} height={previewHeight()} onPick={pick} label="꾸미는 탈것 3D 미리보기" />
          <p className="vc-cap">드래그로 돌리고 휠·두 손가락으로 확대해요. 몸통을 누르면 {tab === 'sticker' ? (sel >= 0 ? '고른 스티커가 그 자리로 옮겨져요' : '그 자리에 스티커가 붙어요') : '그 부분을 칠할 수 있어요'}.</p>
        </div>

        <div className="vc-side">
          <div className="vc-chips" role="tablist" aria-label="꾸미기 도구">
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`vc-chip${tab === id ? ' sel' : ''}`} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>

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

          {tab === 'pattern' && (
            <section className="vc-section" aria-label="무늬">
              <h3>무늬</h3>
              <div className="vc-chips">
                <button type="button" className={`vc-chip${!L.pattern ? ' sel' : ''}`} onClick={() => dispatch({ type: 'pattern', pattern: null })}>없음</button>
                {PATTERNS.map((k) => (
                  <button key={k} type="button" className={`vc-chip${L.pattern?.kind === k ? ' sel' : ''}`}
                    onClick={() => dispatch({ type: 'pattern', pattern: { color: '#ffffff', region: -1, scale: 1, ...L.pattern, kind: k } })}>{PATTERN_LABEL[k]}</button>
                ))}
              </div>
              {L.pattern && <>
                <h3>무늬 색</h3>
                <div className="vc-palette">
                  {SWATCHES.map((c) => (
                    <button key={c} type="button" className={`vc-swatch${L.pattern.color === c.toLowerCase() ? ' sel' : ''}`} style={{ background: c }} aria-label={`무늬 색 ${c}`}
                      onClick={() => dispatch({ type: 'pattern', pattern: { ...L.pattern, color: c.toLowerCase() } })} />
                  ))}
                </div>
                <h3>무늬 넣을 곳</h3>
                <div className="vc-chips">
                  <button type="button" className={`vc-chip${L.pattern.region === -1 ? ' sel' : ''}`} onClick={() => dispatch({ type: 'pattern', pattern: { ...L.pattern, region: -1 } })}>전체</button>
                  {model.paint.regions.map((r) => (
                    <button key={r.id} type="button" className={`vc-chip drawn-region${L.pattern.region === r.id ? ' sel' : ''}`} onClick={() => dispatch({ type: 'pattern', pattern: { ...L.pattern, region: r.id } })}>
                      <i style={{ background: regionColor(model.paint, L, r.id) }} />영역 {r.id + 1}
                    </button>
                  ))}
                </div>
                {slider('크기', L.pattern.scale, PATTERN_SCALE, 0.1, (v) => dispatch({ type: 'pattern', pattern: { ...L.pattern, scale: v } }), (v) => `${v.toFixed(1)}×`)}
              </>}
            </section>
          )}

          {tab === 'sticker' && (
            <section className="vc-section" aria-label="스티커">
              <h3>스티커 <small>{L.stickers.length}/{MAX_STICKERS}</small></h3>
              {stockError && <p className="vc-notice error">스티커를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>}
              <div className="vc-stock">
                {STICKER_IDS.map((id) => (
                  <button key={id} type="button" className={`vc-stock-item${armed === id ? ' drawn-armed' : ''}`} title={stickerInfo(id)?.label}
                    disabled={L.stickers.length >= MAX_STICKERS}
                    onClick={() => { setArmed(id); dispatch({ type: 'addSticker', stockId: id }); }}>
                    <img src={STOCK_URLS[id]} alt={stickerInfo(id)?.label} className={stickerInfo(id)?.tint === 'secondary' ? 'tinted' : ''} />
                  </button>
                ))}
              </div>
              {s.error === 'MAX_STICKERS' && <p className="vc-notice warn">스티커는 {MAX_STICKERS}장까지 붙일 수 있어요.</p>}
              {L.stickers.length > 0 && (
                <ul className="vc-layers">
                  {L.stickers.map((st, i) => (
                    <li key={i}><button type="button" className={`vc-layer${sel === i ? ' sel' : ''}`} onClick={() => dispatch({ type: 'select', index: sel === i ? -1 : i })}>{i + 1}. {stickerInfo(st.stockId)?.label}</button></li>
                  ))}
                </ul>
              )}
              {sticker && <>
                {slider('크기', sticker.size, STICKER_SIZE, 0.01, (v) => dispatch({ type: 'updateSticker', index: sel, patch: { size: v } }), (v) => `${Math.round(v * 100)}%`)}
                {slider('회전', sticker.rotation, [-180, 180], 1, (v) => dispatch({ type: 'updateSticker', index: sel, patch: { rotation: v } }), (v) => `${v}°`)}
                {slider('가로', sticker.u, [0, 1], 0.01, (v) => dispatch({ type: 'updateSticker', index: sel, patch: { u: v } }), (v) => `${Math.round(v * 100)}`)}
                {slider('세로', sticker.v, [0, 1], 0.01, (v) => dispatch({ type: 'updateSticker', index: sel, patch: { v } }), (v) => `${Math.round(v * 100)}`)}
                {sticker.color && (
                  <div className="vc-palette">
                    {SWATCHES.map((c) => (
                      <button key={c} type="button" className={`vc-swatch${sticker.color === c.toLowerCase() ? ' sel' : ''}`} style={{ background: c }} aria-label={`스티커 색 ${c}`}
                        onClick={() => dispatch({ type: 'updateSticker', index: sel, patch: { color: c.toLowerCase() } })} />
                    ))}
                  </div>
                )}
                <div className="vc-row">
                  <button type="button" className="btn" onClick={() => dispatch({ type: 'updateSticker', index: sel, patch: { flip: !sticker.flip } })}>좌우 뒤집기</button>
                  <button type="button" className="btn" onClick={() => dispatch({ type: 'removeSticker', index: sel })}>떼기</button>
                </div>
              </>}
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

          {tab === 'shape' && inflated && (
            <section className="vc-section" aria-label="모양">
              <h3>통통함</h3>
              <div className="vc-row" role="radiogroup" aria-label="통통함">
                {PUFFS.map((p) => (
                  <button key={p} type="button" role="radio" aria-checked={puff === p} className={`btn${puff === p ? ' green' : ''}`}
                    onClick={() => { setPuff(model, p); setPuffState(p); }}>{PUFF[p].label}</button>
                ))}
              </div>
              <p className="vc-cap">납작은 모서리만 둥근 두꺼운 판, 통통은 거의 공처럼 부풀어요. 앞뒤 두께만 바뀌고 그림 · 색은 그대로예요.</p>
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
