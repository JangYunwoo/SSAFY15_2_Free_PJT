import { useEffect, useRef, useState } from 'react';
import { CLOTH_COLORS } from '../game/character.js';
import { ART_SIZE, requestConversion } from '../game/market.js';
import { MARKET_KINDS, PRICE, NAME_MAX, shopFee, creatorGets } from '../data/market.js';
import { sfx } from '../game/sfx.js';
import { toast } from '../game/ui.js';
import ModelSlot from './ModelSlot.jsx';
import VehiclePreview from './VehiclePreview.jsx';
import { createJob, uploadImage, watchJob } from '../api/generationApi.js';
import { useI18n } from '../i18n.js';
import { jobLabel, marketKindText, shownMessage } from './creatorText.js';
import { renderTopImage, TOP_IMAGE_STYLES, validateTopImage } from '../appearance/topImageStyle.js';

// ✏️ 작업실: 그리기 → 3D로 바꾸기 → 이름 짓기 → '내가 갖기' 또는 '상점에 올려 팔기'
//  자동차의 3D로 바꾸기는 차 만들기(G)와 같은 AI 생성(업로드 → 생성 작업 → 지켜보기)을 씀
//   → 내가 가지면 그 3D 차를 저장해 바로 내 차로 · 윗옷·가구는 아직 자리 모델
//  갖기: 가격·수수료·검수 없이 바로 내 것 (차·윗옷은 바로 타기·입기) · 나중에 '내 작품'에서 판매로 올릴 수 있음
//  팔기: 가격 정하고 올리기(공짜) → 검수 통과하면 판매
// 3D 변환은 변환 담당 서비스가 함 (market.js 의 requestConversion 이 연결 자리). 이 화면은 결과 상태만 보여 줌
const PALETTE = ['#2b1d14', '#ffffff', '#ff6b8b', '#ff9f43', '#ffd166', '#7fcb98', '#3cb44a', '#7bc8f6', '#4a6fa5', '#c3a6ff', '#8a5a2b', '#c99468', '#e8735a', '#a7b0c2'];
const SIZES = [[5, 'drawSizeThin'], [12, 'drawSizeMid'], [26, 'drawSizeBold']];
const UNDO_MAX = 25;
const GEN_SIZE = 768; // AI 생성에 보낼 그림 크기 (흰 바탕에 키워서)
const KEEP_LABEL = { car: 'creatorKeepCar', top: 'creatorKeepTop', furniture: 'creatorKeepFurniture' };
const PHOTO_STYLE_KEYS = { faithful: 'creatorPhotoStyleFaithful', simple: 'creatorPhotoStyleSimple', bold: 'creatorPhotoStyleBold' };
const TOOLS = [['pen', 'creatorToolPen'], ['eraser', 'creatorToolEraser'], ['fill', 'creatorToolFill']];

export default function CreatorStudio({ kind, player, engine, onClose, onDone }) {
  const { language, t, formatNumber } = useI18n();
  const info = marketKindText(kind, MARKET_KINDS[kind]);
  const canvasRef = useRef(null), guideRef = useRef(null);
  const [color, setColor] = useState(PALETTE[0]);
  const [size, setSize] = useState(SIZES[1][0]);
  const [tool, setTool] = useState('pen'); // pen | eraser | fill
  const [base, setBase] = useState('#ffffff');
  const [undoN, setUndoN] = useState(0);
  const [dirty, setDirty] = useState(0);      // 그림이 바뀐 횟수
  const [draft, setDraft] = useState(null);   // 3D로 바꾼 결과 { kind, art, base, modelUrl, at: dirty }
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState('');
  const [job, setJob] = useState(null);       // 자동차 AI 생성 진행 { status, progressPercent }
  const watcher = useRef(null);
  useEffect(() => () => watcher.current?.stop(), []);
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('keep'); // keep 내가 갖기 | sell 상점에 올려 팔기
  const [price, setPrice] = useState(PRICE.default);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [photoStyle, setPhotoStyle] = useState('faithful');
  const [photoCrop, setPhotoCrop] = useState({ zoom: 1, x: 0, y: 0 });
  const [photoAnalysis, setPhotoAnalysis] = useState(null);
  const [photoCandidates, setPhotoCandidates] = useState([]);
  const [photoError, setPhotoError] = useState('');
  const undo = useRef([]);

  // 가이드 (윗옷: 목둘레 · 가구: 바닥 줄)
  useEffect(() => {
    const g = guideRef.current.getContext('2d'), S = ART_SIZE;
    g.clearRect(0, 0, S, S);
    g.setLineDash([6, 6]); g.lineWidth = 2; g.strokeStyle = 'rgba(107,79,46,0.35)';
    g.font = '12px Jua, "Gothic A1", sans-serif'; g.fillStyle = 'rgba(107,79,46,0.45)'; g.textAlign = 'center';
    if (kind === 'top') { g.beginPath(); g.arc(S / 2, 0, S * 0.16, 0, Math.PI); g.stroke(); g.fillText(t('creatorGuideNeck'), S / 2, S * 0.22); }
    else { g.beginPath(); g.moveTo(8, S - 6); g.lineTo(S - 8, S - 6); g.stroke(); g.fillText(t('creatorGuideFloor'), S / 2, S - 12); }
    // 자동차: 그림 왼쪽이 차 앞 (AI 생성이 그림 왼쪽을 앞(+z)으로 봄 · 차 만들기 판과 같은 표시)
    if (kind === 'car') { g.font = '13px Jua, "Gothic A1", sans-serif'; g.textAlign = 'left'; g.fillText(t('drawFrontLabel'), 6, 18); g.textAlign = 'right'; g.fillText(t('drawBackLabel'), S - 6, 18); }
  }, [kind, language]);

  const ctx = () => canvasRef.current.getContext('2d', { willReadFrequently: true });
  const pushUndo = () => {
    undo.current.push(ctx().getImageData(0, 0, ART_SIZE, ART_SIZE));
    if (undo.current.length > UNDO_MAX) undo.current.shift();
    setUndoN(undo.current.length);
  };
  const changed = () => setDirty((d) => d + 1);

  useEffect(() => () => { if (photo?.url) URL.revokeObjectURL(photo.url); }, [photo]);
  useEffect(() => {
    if (!photo || kind !== 'top') return;
    const candidates = TOP_IMAGE_STYLES.map((style) => {
      const result = renderTopImage(photo.image, { mode: style.id, ...photoCrop, size: ART_SIZE });
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = ART_SIZE;
      canvas.getContext('2d').putImageData(result.imageData, 0, 0);
      return { ...style, ...result, preview: canvas.toDataURL('image/png') };
    });
    const result = candidates.find((candidate) => candidate.id === photoStyle);
    ctx().putImageData(result.imageData, 0, 0);
    setPhotoCandidates(candidates);
    setPhotoAnalysis({ confidence: result.confidence, coverage: result.coverage });
    changed();
  }, [photo, photoStyle, photoCrop.zoom, photoCrop.x, photoCrop.y, kind]);

  // ---------- 그리기 ----------
  const pen = useRef(null);
  const at = (e) => { const r = canvasRef.current.getBoundingClientRect(); return [(e.clientX - r.left) * (ART_SIZE / r.width), (e.clientY - r.top) * (ART_SIZE / r.height)]; };
  const stroke = (a, b) => {
    const g = ctx();
    g.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    g.strokeStyle = g.fillStyle = color; g.lineWidth = size; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.globalCompositeOperation = 'source-over';
  };
  const onDown = (e) => {
    e.preventDefault();
    canvasRef.current.setPointerCapture(e.pointerId);
    pushUndo();
    const p = at(e);
    if (tool === 'fill') { floodFill(ctx(), p, color); changed(); return; }
    pen.current = p; stroke(p, p);
  };
  const onMove = (e) => {
    if (!pen.current) return;
    const evs = e.nativeEvent.getCoalescedEvents?.() || [e.nativeEvent];
    for (const ev of evs) { const p = at(ev); stroke(pen.current, p); pen.current = p; }
  };
  const onUp = () => { if (pen.current) { pen.current = null; changed(); } };
  const doUndo = () => { const d = undo.current.pop(); if (d) { ctx().putImageData(d, 0, 0); setUndoN(undo.current.length); changed(); sfx.click(); } };
  const clear = () => { pushUndo(); ctx().clearRect(0, 0, ART_SIZE, ART_SIZE); changed(); sfx.click(); };
  const importTopImage = async (file) => {
    if (!file) return;
    const url = URL.createObjectURL(file), image = new Image();
    try {
      image.src = url; await image.decode(); validateTopImage(file, image.naturalWidth, image.naturalHeight);
      pushUndo(); setPhotoError(''); setPhotoStyle('faithful'); setPhotoCrop({ zoom: 1, x: 0, y: 0 });
      setPhoto({ image, url, name: file.name });
      if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, '').slice(0, NAME_MAX));
    } catch (error) {
      URL.revokeObjectURL(url); setPhotoError(shownMessage(error.message, 'creatorPhotoReadFailed')); sfx.miss();
    }
  };

  // ---------- 3D로 바꾸기 ----------
  const empty = () => { const d = ctx().getImageData(0, 0, ART_SIZE, ART_SIZE).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return false; return true; };
  const convert = async () => {
    if (empty()) { sfx.miss(); toast(t('creatorDrawFirst')); return; }
    sfx.open(); setConverting(true); setConvertError('');
    const art = canvasRef.current.toDataURL('image/png'), at0 = dirty, b = base;
    if (kind === 'car') return convertCar(art, at0);
    try {
      const r = await requestConversion({ kind, art });
      if (r.status !== 'ready') throw new Error(r.message);
      setDraft({ kind, art, base: b, modelUrl: r.modelUrl || null, at: at0 }); sfx.gold();
    } catch (e) {
      setDraft(null); setConvertError(shownMessage(e?.message || '', null)); sfx.miss();
    } finally { setConverting(false); }
  };
  // 자동차: 흰 바탕에 키운 그림을 올려 AI 생성 → 다 되면 3D 미리보기 · 작업 id 는 '내가 갖기'에서 저장할 때 씀
  const convertCar = async (art, at0) => {
    watcher.current?.stop();
    setJob({ status: 'QUEUED', progressPercent: 0 });
    try {
      const file = await uploadImage(await genBlob(canvasRef.current));
      const created = await createJob(file.fileId);
      watcher.current = watchJob(created.jobId, setJob);
      const done = await watcher.current.promise;
      if (!done) return; // 창을 닫음
      if (done.status !== 'SUCCEEDED' || !done.artifact?.previewUrl) throw new Error(done.errorMessage || jobLabel(done.status));
      setDraft({ kind, art, base: '#ffffff', modelUrl: done.artifact.previewUrl, jobId: created.jobId, at: at0 }); sfx.gold();
    } catch (e) {
      setDraft(null); setConvertError(e?.code === 'UNAUTHORIZED' || e?.status === 401 ? t('creatorLoginToConvert') : shownMessage(e?.message || '', null)); sfx.miss();
    } finally { setConverting(false); setJob(null); }
  };
  const stale = draft && (draft.at !== dirty || (kind === 'top' && draft.base !== base));

  // ---------- 갖기 · 올리기 ----------
  const nm = name.trim();
  const selling = goal === 'sell';
  const priceOk = Number.isFinite(price) && price >= PRICE.min && price <= PRICE.max;
  const why = !draft ? t('creatorWhyConvert') : stale ? t('creatorWhyStale') : !nm ? t('creatorWhyName')
    : selling && !priceOk ? t('creatorWhyPrice', { min: PRICE.min, max: PRICE.max }) : null;
  const submit = async () => {
    if (why || busy) return;
    setBusy(true);
    const d = { kind, name: nm, art: draft.art, base: kind === 'top' ? draft.base : '#ffffff', modelUrl: draft.modelUrl, jobId: draft.jobId };
    const r = selling ? await engine.marketRegister({ ...d, price }) : await engine.marketKeep(d);
    setBusy(false);
    if (r.ok) onDone(r.listing || r.work);
  };

  // Esc: 작업실만 닫기 (가게 창까지 닫히지 않게)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div id="studio" role="dialog" aria-label={t('creatorAria', { kind: info.name })}>
      <div className="panel studio-panel">
        <div className="shop-head">
          <h2>{t('creatorTitle', { kind: info.name })}</h2>
          <span className="pill shop-coins"><span className="coin" /><b>{formatNumber(player.coins)}</b> {t('currency')}</span>
          <button type="button" className="btn shop-x" onClick={onClose}>{t('close')}</button>
        </div>
        <ol className="studio-steps">
          <li className="on">{t('creatorStep1')}</li>
          <li className={draft && !stale ? 'on' : ''}>{t('creatorStep2')}</li>
          <li className={draft && !stale && nm ? 'on' : ''}>{t('creatorStep3')}</li>
          <li>{selling ? t('creatorStep4Sell') : t('creatorStep4Keep')}</li>
        </ol>
        <div className="studio-body">
          <section className="studio-draw">
            <p className="shop-desc">{info.hint}</p>
            <div className={`studio-canvas ${kind}`} style={kind === 'top' ? { background: base } : undefined}>
              <canvas ref={canvasRef} width={ART_SIZE} height={ART_SIZE}
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} aria-label={t('creatorCanvasAria')} />
              <canvas ref={guideRef} width={ART_SIZE} height={ART_SIZE} className="studio-guide" aria-hidden="true" />
            </div>
            {kind === 'top' && <section className="studio-photo-import" aria-label={t('creatorPhotoAria')}>
              <label className="btn studio-file">{t('creatorPhotoAdd')}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { importTopImage(event.target.files?.[0]); event.target.value = ''; }} />
              </label>
              <small>{t('creatorPhotoNote')}</small>
              {photo && <>
                <div className="studio-photo-name"><b>{photo.name}</b>{photoAnalysis && <span>{t('creatorPhotoConfidence', { percent: photoAnalysis.confidence })}</span>}</div>
                <div className="studio-photo-candidates" role="radiogroup" aria-label={t('creatorPhotoStylesAria')}>
                  {photoCandidates.map((candidate) => <button key={candidate.id} type="button" role="radio" aria-checked={photoStyle === candidate.id}
                    className={photoStyle === candidate.id ? 'on' : ''} onClick={() => setPhotoStyle(candidate.id)}>
                    <img src={candidate.preview} alt="" /><span>{PHOTO_STYLE_KEYS[candidate.id] ? t(PHOTO_STYLE_KEYS[candidate.id]) : candidate.label}</span>
                  </button>)}
                </div>
                <label className="studio-range"><span>{t('creatorPhotoZoom')}</span><input type="range" min="1" max="2.5" step="0.05" value={photoCrop.zoom} onChange={(event) => setPhotoCrop((crop) => ({ ...crop, zoom: Number(event.target.value) }))} /></label>
                <label className="studio-range"><span>{t('creatorPhotoX')}</span><input type="range" min="-1" max="1" step="0.05" value={photoCrop.x} onChange={(event) => setPhotoCrop((crop) => ({ ...crop, x: Number(event.target.value) }))} /></label>
                <label className="studio-range"><span>{t('creatorPhotoY')}</span><input type="range" min="-1" max="1" step="0.05" value={photoCrop.y} onChange={(event) => setPhotoCrop((crop) => ({ ...crop, y: Number(event.target.value) }))} /></label>
              </>}
              {photoError && <p className="studio-photo-error" role="alert">{photoError}</p>}
            </section>}
            <div className="studio-tools">
              <div className="chips">
                {TOOLS.map(([k, label]) => (
                  <button key={k} type="button" className={`chip${tool === k ? ' on' : ''}`} onClick={() => setTool(k)}>{t(label)}</button>
                ))}
                <button type="button" className="chip" disabled={!undoN} onClick={doUndo}>{t('creatorUndo')}</button>
                <button type="button" className="chip" onClick={clear}>{t('creatorClear')}</button>
              </div>
              <div className="chips">
                {SIZES.map(([s, label]) => (
                  <button key={s} type="button" className={`chip${size === s ? ' on' : ''}`} onClick={() => setSize(s)} aria-label={t(label)} title={t(label)}>
                    <i className="studio-dot" style={{ width: Math.max(6, s * 0.7), height: Math.max(6, s * 0.7) }} />
                  </button>
                ))}
              </div>
              <div className="chips">
                {PALETTE.map((c) => (
                  <button key={c} type="button" className={`chip swatch${color === c && tool !== 'eraser' ? ' on' : ''}`} aria-label={t('drawColorAria', { color: c })} onClick={() => { setColor(c); if (tool === 'eraser') setTool('pen'); }}><i style={{ background: c }} /></button>
                ))}
              </div>
              {kind === 'top' && (
                <div className="opt"><span>{t('creatorBase')}</span>
                  <div className="chips">{CLOTH_COLORS.map((c) => <button key={c} type="button" className={`chip swatch${base === c ? ' on' : ''}`} aria-label={t('creatorBaseColorAria', { color: c })} onClick={() => setBase(c)}><i style={{ background: c }} /></button>)}</div>
                </div>
              )}
            </div>
          </section>

          <section className="studio-side">
            <div className="studio-preview">
              {kind === 'car' && converting && job
                ? <div className="model-slot wait"><span className="studio-spin" />{jobLabel(job.status) || t('creatorConverting')}<small>{job.progressPercent ?? 0}%</small></div>
                : kind === 'car' && draft?.modelUrl && !converting
                  ? <VehiclePreview url={draft.modelUrl} height={240} />
                  : <ModelSlot item={draft} status={converting ? 'converting' : convertError ? 'failed' : draft ? 'ready' : 'idle'} message={convertError} />}
              {stale && !converting && <p className="studio-stale">{t('creatorStale')}</p>}
            </div>
            <button type="button" className="btn green" onClick={convert} disabled={converting}>✨ {draft ? t('creatorReconvert') : t('creatorConvert')}</button>

            <label className="opt"><span>{t('creatorName')}</span>
              <input value={name} maxLength={NAME_MAX} placeholder={t('creatorNamePlaceholder')} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="studio-goal" role="radiogroup" aria-label={t('creatorGoalAria')}>
              {[['keep', 'creatorGoalKeep'], ['sell', 'creatorGoalSell']].map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={goal === k} className={`chip${goal === k ? ' on' : ''}`} onClick={() => setGoal(k)}>{t(label)}</button>
              ))}
            </div>
            {!selling && <p className="studio-goal-note">{t('creatorKeepNote')}</p>}
            {selling && <>
            <div className="opt"><span>{t('creatorPrice')}</span>
              <div className="studio-price">
                <button type="button" className="chip" onClick={() => setPrice((p) => Math.max(PRICE.min, (Number(p) || 0) - 50))} aria-label={t('creatorPriceDown')}>−</button>
                <input type="number" min={PRICE.min} max={PRICE.max} step={PRICE.step} value={price} onChange={(e) => setPrice(Math.round(Number(e.target.value)))} aria-label={t('creatorPriceAria')} />
                <span>{t('currency')}</span>
                <button type="button" className="chip" onClick={() => setPrice((p) => Math.min(PRICE.max, (Number(p) || 0) + 50))} aria-label={t('creatorPriceUp')}>+</button>
              </div>
            </div>
            <dl className="studio-money">
              <div><dt>{t('creatorFee')}</dt><dd>−{priceOk ? shopFee(price) : '?'}</dd></div>
              <div className="mine"><dt>{t('creatorShare')}</dt><dd><i className="coin" />{priceOk ? creatorGets(price) : '?'}</dd></div>
            </dl>
            </>}
            <button type="button" className="btn big green" disabled={!!why || busy} onClick={submit}>
              {busy ? (selling ? t('creatorListing') : t('creatorKeeping')) : why || (selling ? t('creatorSubmitSell') : KEEP_LABEL[kind] && t(KEEP_LABEL[kind]))}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}

// 채우기: 누른 칸과 같은 색으로 이어진 곳을 한 번에 칠함
function floodFill(g, [px, py], hex) {
  const S = ART_SIZE, img = g.getImageData(0, 0, S, S), d = img.data;
  const x0 = Math.floor(px), y0 = Math.floor(py);
  if (x0 < 0 || y0 < 0 || x0 >= S || y0 >= S) return;
  const i0 = (y0 * S + x0) * 4, tr = d[i0], tg = d[i0 + 1], tb = d[i0 + 2], ta = d[i0 + 3];
  const n = parseInt(hex.slice(1), 16), fr = (n >> 16) & 255, fgc = (n >> 8) & 255, fb = n & 255;
  if (tr === fr && tg === fgc && tb === fb && ta === 255) return;
  const same = (i) => Math.abs(d[i] - tr) < 24 && Math.abs(d[i + 1] - tg) < 24 && Math.abs(d[i + 2] - tb) < 24 && Math.abs(d[i + 3] - ta) < 40;
  const stack = [x0, y0], seen = new Uint8Array(S * S);
  while (stack.length) {
    const y = stack.pop(), x = stack.pop();
    if (x < 0 || y < 0 || x >= S || y >= S) continue;
    const k = y * S + x;
    if (seen[k]) continue;
    seen[k] = 1;
    const i = k * 4;
    if (!same(i)) continue;
    d[i] = fr; d[i + 1] = fgc; d[i + 2] = fb; d[i + 3] = 255;
    stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  g.putImageData(img, 0, 0);
}

// 그림(투명 바탕 256) → AI 생성에 보낼 PNG: 흰 바탕에 키워서 (차 만들기 판과 같은 흰 바탕)
function genBlob(src) {
  const c = document.createElement('canvas'); c.width = c.height = GEN_SIZE;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, GEN_SIZE, GEN_SIZE);
  g.drawImage(src, 0, 0, GEN_SIZE, GEN_SIZE);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}
