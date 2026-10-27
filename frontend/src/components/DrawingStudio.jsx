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

export default function DrawingStudio({ kind, player, engine, onClose }) {
  const owner = drawingOwner(player), info = DRAWING_KINDS[kind];
  const keptWhere = player?.member ? '보관한 그림은 내 계정에 저장됩니다.' : '손님이 보관한 그림은 이번 접속에서만 남아요.';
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
    readDrawings(player).then((list) => { if (!stopped) setLibrary(list); }).catch((e) => { if (!stopped) setMessage(e.message || '보관한 그림을 불러오지 못했어요.'); });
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
          setMessage(next.status === 'SUCCEEDED' ? '생성 결과가 준비됐어요.' : next.errorMessage || '생성하지 못했어요.');
        } else timer = setTimeout(poll, 2000);
      } catch (e) { if (!stopped) setMessage(e.message); }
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
    if (!name.trim()) throw new Error('그림 이름을 입력해 주세요.');
    if (!board || board.isEmpty()) throw new Error('먼저 그림을 그려 주세요.');
    const blob = await board.toBlob();
    const art = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
    requestKey.current = null; applyKey.current = null; setJob(null);
    return remember({ id: randomId(), kind, name, art, status: 'DRAFT', ...(board.data?.() || {}) });
  };
  const run = async (action) => {
    if (busy) return; setBusy(true); setMessage('');
    try { await action(); } catch (e) { if (active.current) setMessage(e.message || '처리하지 못했어요.'); }
    finally { if (active.current) setBusy(false); }
  };
  const generate = async () => {
    if (localSurface) {
      if (!draft) throw new Error('그림을 먼저 보관하거나 보관한 그림을 선택해 주세요.');
      const result = { jobId: draft.id, status: 'SUCCEEDED', progressPercent: 100, artifact: { kind: localHair ? 'DRAWN_HAIR' : 'DRAWN_TOP' } };
      setJob(result); await remember({ ...draft, jobId: result.jobId, status: result.status }); setMessage(localHair ? '3D 헤어가 준비됐어요.' : '3D 상의가 준비됐어요.'); return;
    }
    if (!designConnected()) throw new Error('생성 서비스 연결 대기 중이에요. 그림 보관은 지금도 사용할 수 있어요.');
    if (!draft) throw new Error('그림을 먼저 보관하거나 보관한 그림을 선택해 주세요.');
    requestKey.current ||= newKey();
    const result = await designApi.create({ kind: draft.kind, name: draft.name, image: draft.art,
      target: { slot: DRAWING_KINDS[draft.kind].slot, characterType: player.look.type, upAxis: 'Y', forwardAxis: '+Z' } }, requestKey.current);
    if (!active.current) return;
    setJob(result); await remember({ ...draft, jobId: result.jobId, status: result.status });
  };
  const apply = async () => {
    if (localHair && job?.status === 'SUCCEEDED' && draft) { await engine.applyDrawnHair(draft.id); setMessage('게임에 적용했어요.'); return; }
    if (localTop && job?.status === 'SUCCEEDED' && draft) { await engine.applyDrawnTop(draft.id); setMessage('게임에 적용했어요.'); return; }
    if (!readyDesign(job)) throw new Error('검증된 3D 생성 결과가 필요해요.');
    applyKey.current ||= newKey();
    const state = await designApi.apply(job.jobId, applyKey.current);
    if (!active.current || drawingOwner(engine.drawingPlayer()) !== owner) return;
    engine.applyDrawingState(state);
    setMessage(draft.kind === 'furniture' ? '가구가 보관함에 추가됐어요. 내 집에서 배치해 주세요.' : '게임에 적용했어요.');
  };
  const pick = (value) => {
    if (busy) return; setDraft(value); setName(value.name); setJob(null); requestKey.current = null; applyKey.current = null;
    if (localSurface && value.jobId) setJob({ jobId: value.jobId, status: 'SUCCEEDED', progressPercent: 100, artifact: { kind: localHair ? 'DRAWN_HAIR' : 'DRAWN_TOP' } });
    else if (value.jobId && designConnected()) run(async () => { const next = await designApi.get(value.jobId); if (active.current) setJob(next); });
  };
  return <div className="drawing-studio-backdrop" role="dialog" aria-modal="true" aria-label={`${info.name} 그리기 작업실`}>
    <div className="panel garage">
      <div className="shop-head"><h2>🎨 {info.name} 그리기</h2><button className="btn" onClick={onClose}>닫기</button></div>
      <p>{info.hint}</p><p className="shop-desc">{furnitureExperiment ? '그림 보관 → 가구 AI 생성 테스트 → 미리보기·다운로드' : '그림 보관 → 3D 생성 → 미리보기 → 게임 적용'}</p>
      <p role="status">{localSurface ? `브라우저 3D ${localHair ? '헤어' : '상의'} 꾸미기 준비됨 · ${keptWhere}` : designConnected() ? '생성 서비스 연결됨' : furnitureExperiment ? `가구 생성은 아래 테스트 기능을 사용해 주세요. ${keptWhere}` : `생성 서비스 연결 대기 · ${keptWhere}`}</p>
      {localHair ? <HairPaintStudio look={player.look} onReady={setBoard} /> : localTop ? <ClothingPaintStudio look={player.look} onReady={setBoard} /> : <DrawCanvas onReady={setBoard} vehicleGuide={false} label={info.name} />}
      <label className="opt">이름<input maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder="그림 이름" /></label>
      <div className="btn-row"><button className="btn" disabled={busy} onClick={() => run(async () => { await save(); setMessage('그림을 보관했어요.'); })}>그림 보관</button>
        {(!furnitureExperiment || designConnected()) && <button className="btn green" disabled={busy || !draft || (!localSurface && !designConnected())} onClick={() => run(generate)}>선택한 그림으로 3D 생성</button>}</div>
      {draft && <section><h3>선택한 그림: {draft.name}</h3><img src={draft.art} alt={draft.name} style={{ width: 160, background: '#fff', borderRadius: 12 }} /></section>}
      {furnitureExperiment && <FurnitureGenerationTest key={draft?.id || 'empty'} draft={draft} />}
      {job && <p>생성 상태: {job.status} · {job.progressPercent || 0}%</p>}
      {localHair && job?.status === 'SUCCEEDED' && draft ? <><DrawnHairPreview art={draft.art} look={player.look} mode={draft.paintMode} /><button className="btn green" disabled={busy || !player.member} onClick={() => run(apply)}>{player.member ? '게임에 적용' : '로그인하면 적용할 수 있어요'}</button></>
        : localTop && job?.status === 'SUCCEEDED' && draft ? <><DrawnTopPreview art={draft.art} look={player.look} /><button className="btn green" disabled={busy || !player.member} onClick={() => run(apply)}>{player.member ? '게임에 적용' : '로그인하면 적용할 수 있어요'}</button></>
        : readyDesign(job) && <><VehiclePreview url={job.artifact.modelUrl} fit="model" /><button className="btn green" disabled={busy} onClick={() => run(apply)}>게임에 적용</button></>}
      <p role="alert">{message}</p>
      <h3>보관한 그림</h3><div className="item-grid">{library.filter((value) => value.kind === kind).map((value) => <button className="item-card" key={value.id} onClick={() => pick(value)}><img src={value.art} alt="" style={{ width: 64 }} /><b>{value.name}</b><small>{value.jobId ? '생성 요청됨' : '그림 보관됨'}</small></button>)}</div>
    </div>
  </div>;
}
