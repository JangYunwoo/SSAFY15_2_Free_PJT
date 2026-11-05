import { useEffect, useRef, useState } from 'react';
import DrawCanvas from './DrawCanvas.jsx';
import VehiclePreview from './VehiclePreview.jsx';
import FurnitureGenerationTest from './FurnitureGenerationTest.jsx';
import DrawnHairPreview from './DrawnHairPreview.jsx';
import HairPaintStudio from './HairPaintStudio.jsx';
import ClothingPaintStudio from './ClothingPaintStudio.jsx';
import DrawnTopPreview from './DrawnTopPreview.jsx';
import { designApi, designConnected } from '../api/designApi.js';
import { newKey } from '../api/v1.js';
import { DRAWING_KINDS, drawingOwner, readDrawings, saveDrawing, readyDesign } from '../game/drawingDesigns.js';
import { randomId } from '../lib/secureCrypto.js';
import { useI18n } from '../i18n.js';
import { drawingKindText, shownMessage } from './creatorText.js';

export default function DrawingStudio({ kind, player, engine, onClose }) {
  const { t } = useI18n();
  const owner = drawingOwner(player), info = drawingKindText(kind, DRAWING_KINDS[kind]);
  const keptWhere = player?.member ? t('drawKeptMember') : t('drawKeptGuest');
  const furnitureExperiment = kind === 'furniture' && import.meta.env.DEV;
  const localHair = kind === 'hair';
  const localTop = kind === 'top', localSurface = localHair || localTop;
  const [board, setBoard] = useState(null), [name, setName] = useState('');
  const [draft, setDraft] = useState(null), [job, setJob] = useState(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [library, setLibrary] = useState([]);
  const active = useRef(true), requestKey = useRef(null), applyKey = useRef(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  // 보관한 그림: 회원은 서버에서 읽어 옴 (손님은 이번 판 메모리)
  useEffect(() => {
    let stopped = false;
    readDrawings(player).then((list) => { if (!stopped) setLibrary(list); }).catch((e) => { if (!stopped) setMessage(shownMessage(e.message, 'drawLoadFailed')); });
    return () => { stopped = true; };
  }, [owner]);
  useEffect(() => {
    if (!job?.jobId || ['SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMEOUT'].includes(job.status)) return;
    let stopped = false, timer;
    const poll = async () => {
      try {
        const next = await designApi.get(job.jobId);
        if (stopped) return;
        setJob(next);
        if (['SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMEOUT'].includes(next.status)) {
          setMessage(next.status === 'SUCCEEDED' ? t('drawGenReady') : shownMessage(next.errorMessage, 'drawGenFailed'));
        } else timer = setTimeout(poll, 2000);
      } catch (e) { if (!stopped) setMessage(shownMessage(e.message, null, 'drawActionFailed')); }
    };
    timer = setTimeout(poll, 1000); return () => { stopped = true; clearTimeout(timer); };
  }, [job?.jobId]);
  const remember = async (value) => {
    const saved = await saveDrawing(player, value);
    if (!active.current) return saved;
    setDraft(saved); setLibrary((list) => [saved, ...list.filter((d) => d.id !== saved.id)].slice(0, 20));
    return saved;
  };
  const save = async () => {
    if (!name.trim()) throw new Error(t('drawNeedName'));
    if (!board || board.isEmpty()) throw new Error(t('drawNeedDrawing'));
    const blob = await board.toBlob();
    const art = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
    requestKey.current = null; applyKey.current = null; setJob(null);
    return remember({ id: randomId(), kind, name, art, status: 'DRAFT', ...(board.data?.() || {}) });
  };
  const run = async (action) => {
    if (busy) return; setBusy(true); setMessage('');
    try { await action(); } catch (e) { if (active.current) setMessage(shownMessage(e.message, 'drawActionFailed')); }
    finally { if (active.current) setBusy(false); }
  };
  const generate = async () => {
    if (localSurface) {
      if (!draft) throw new Error(t('drawNeedDraft'));
      const result = { jobId: draft.id, status: 'SUCCEEDED', progressPercent: 100, artifact: { kind: localHair ? 'DRAWN_HAIR' : 'DRAWN_TOP' } };
      setJob(result); await remember({ ...draft, jobId: result.jobId, status: result.status }); setMessage(localHair ? t('drawHairReady') : t('drawTopReady')); return;
    }
    if (!designConnected()) throw new Error(t('drawServiceWaiting'));
    if (!draft) throw new Error(t('drawNeedDraft'));
    requestKey.current ||= newKey();
    const result = await designApi.create({ kind: draft.kind, name: draft.name, image: draft.art,
      target: { slot: DRAWING_KINDS[draft.kind].slot, characterType: player.look.type, upAxis: 'Y', forwardAxis: '+Z' } }, requestKey.current);
    if (!active.current) return;
    setJob(result); await remember({ ...draft, jobId: result.jobId, status: result.status });
  };
  const apply = async () => {
    if (localHair && job?.status === 'SUCCEEDED' && draft) { await engine.applyDrawnHair(draft.id); setMessage(t('drawApplied')); return; }
    if (localTop && job?.status === 'SUCCEEDED' && draft) { await engine.applyDrawnTop(draft.id); setMessage(t('drawApplied')); return; }
    if (!readyDesign(job)) throw new Error(t('drawNeedVerified'));
    applyKey.current ||= newKey();
    const state = await designApi.apply(job.jobId, applyKey.current);
    if (!active.current || drawingOwner(engine.drawingPlayer()) !== owner) return;
    engine.applyDrawingState(state);
    setMessage(draft.kind === 'furniture' ? t('drawFurnitureAdded') : t('drawApplied'));
  };
  const pick = (value) => {
    if (busy) return; setDraft(value); setName(value.name); setJob(null); requestKey.current = null; applyKey.current = null;
    if (localSurface && value.jobId) setJob({ jobId: value.jobId, status: 'SUCCEEDED', progressPercent: 100, artifact: { kind: localHair ? 'DRAWN_HAIR' : 'DRAWN_TOP' } });
    else if (value.jobId && designConnected()) run(async () => { const next = await designApi.get(value.jobId); if (active.current) setJob(next); });
  };
  return <div className="drawing-studio-backdrop" role="dialog" aria-modal="true" aria-label={t('drawStudioAria', { kind: info.name })}>
    <div className="panel garage">
      <div className="shop-head"><h2>{t('drawStudioTitle', { kind: info.name })}</h2><button className="btn" onClick={onClose}>{t('close')}</button></div>
      <p>{info.hint}</p><p className="shop-desc">{furnitureExperiment ? t('drawFlowFurnitureTest') : t('drawFlow')}</p>
      <p role="status">{localSurface ? t('drawLocalReady', { part: localHair ? t('drawPartHair') : t('drawPartTop'), kept: keptWhere }) : designConnected() ? t('drawServiceConnected') : furnitureExperiment ? t('drawFurnitureUseTest', { kept: keptWhere }) : t('drawServiceWaitingStatus', { kept: keptWhere })}</p>
      {localHair ? <HairPaintStudio look={player.look} onReady={setBoard} /> : localTop ? <ClothingPaintStudio look={player.look} onReady={setBoard} /> : <DrawCanvas onReady={setBoard} vehicleGuide={false} label={info.name} />}
      <label className="opt">{t('drawName')}<input maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('drawNamePlaceholder')} /></label>
      <div className="btn-row"><button className="btn" disabled={busy} onClick={() => run(async () => { await save(); setMessage(t('drawSaved')); })}>{t('drawSave')}</button>
        {(!furnitureExperiment || designConnected()) && <button className="btn green" disabled={busy || !draft || (!localSurface && !designConnected())} onClick={() => run(generate)}>{t('drawGenerate')}</button>}</div>
      {draft && <section><h3>{t('drawSelected', { name: draft.name })}</h3><img src={draft.art} alt={draft.name} style={{ width: 160, background: '#fff', borderRadius: 12 }} /></section>}
      {furnitureExperiment && <FurnitureGenerationTest key={draft?.id || 'empty'} draft={draft} />}
      {job && <p>{t('drawJobStatus', { status: job.status, percent: job.progressPercent || 0 })}</p>}
      {localHair && job?.status === 'SUCCEEDED' && draft ? <><DrawnHairPreview art={draft.art} look={player.look} mode={draft.paintMode} /><button className="btn green" disabled={busy || !player.member} onClick={() => run(apply)}>{player.member ? t('drawApply') : t('drawLoginToApply')}</button></>
        : localTop && job?.status === 'SUCCEEDED' && draft ? <><DrawnTopPreview art={draft.art} look={player.look} /><button className="btn green" disabled={busy || !player.member} onClick={() => run(apply)}>{player.member ? t('drawApply') : t('drawLoginToApply')}</button></>
        : readyDesign(job) && <><VehiclePreview url={job.artifact.modelUrl} fit="model" /><button className="btn green" disabled={busy} onClick={() => run(apply)}>{t('drawApply')}</button></>}
      <p role="alert">{message}</p>
      <h3>{t('drawLibrary')}</h3><div className="item-grid">{library.filter((value) => value.kind === kind).map((value) => <button className="item-card" key={value.id} onClick={() => pick(value)}><img src={value.art} alt="" style={{ width: 64 }} /><b>{value.name}</b><small>{value.jobId ? t('drawRequested') : t('drawStored')}</small></button>)}</div>
    </div>
  </div>;
}
