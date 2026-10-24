import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ui, useUi } from '../game/ui.js';
import DrawCanvas from './DrawCanvas.jsx';
import DrawnVehicleBuild from './DrawnVehicleBuild.jsx';
import DrawnRideActions from './DrawnRideActions.jsx';
import VehicleModelShop from './VehicleModelShop.jsx';
import DrawnVehicleList from './DrawnVehicleList.jsx';
import { ACCEPT, checkImageFile, readImage, UPLOAD_ERRORS } from '../vehicle/drawing3d/imageInput.js';
import { SMALL_TEXT, VIEW_LABEL } from './drawGuide.js';
import { CAR_BODIES, CAR_LABEL } from '../vehicle/drawing3d/carBody.js';
import { vehicleModels } from '../api/vehicleModelApi.js';
import VehiclePreview from './VehiclePreview.jsx';
import VehicleCustomizationPanel from './vehicleCustomization/VehicleCustomizationPanel.jsx';
import VehiclePaintEditor from './VehiclePaintEditor.jsx';
import { cancelJob, createJob, getJob, recoverJob, retryJob, saveJob, uploadImage, JOB_LABEL } from '../api/generationApi.js';
import { createGarageJob } from '../game/garageJob.js';
import { chooseVehicle, myVehicles } from '../api/vehicleApi.js';
import { market } from '../game/market.js';

// ============================================================
//  🚗 내 차 만들기 (MVP 3)
//  그리기 → 올리기 → AI 생성 → 돌려 보기 → 저장(무료) → 섬에서 타기
//  - 저장하기 전까지는 전부 공짜. 마음에 안 들면 다시 그리면 됨
//  - 생성이 오래 걸려서 진행률을 보여 주고, 창을 닫아도 작업은 서버에서 계속 돎
//  - 다시 열면(새로고침·재로그인 뒤에도) 서버에서 내 작업을 찾아 이어서 보여 줌
//  그린 탈것: 그리기·올리기 → 배경 지우기·실루엣 → 두께 있는 3D 몸통 (브라우저에서 바로, 서버·벨 없음)
//  - 어떤 그림이든 탈것이 된다. 윤곽을 못 찾거나 AI 생성이 실패하면 기본 3D 실루엣으로 이어 감
// ============================================================

// 작업 상태는 창이 닫혀도 살아 있어야 하므로 컴포넌트 밖에 하나만 둔다.
// 회원이 바뀌거나 로그아웃하면 이전 회원 작업을 바로 지운다 (손님은 서버에 묻지 않는다).
const garageJob = createGarageJob({ recover: recoverJob, getJob, cancel: cancelJob, retry: retryJob });
const accountKey = (s) => (s.account?.authenticated ? s.account.id : null);
garageJob.setAccount(accountKey(ui.get()));
ui.subscribe(() => garageJob.setAccount(accountKey(ui.get())));

const STEP_LABEL = {
  presign: '올릴 자리를 받는 중…',
  upload: '그림을 올리는 중…',
  finalize: '그림을 확인하는 중…',
};
// 옆모습 한 장으로는 폭을 알 수 없어 AI 가 차를 얇게 만들 때가 있다. 그림 탓이 아니므로
// 백엔드 검사의 너비 실패("너비가 너무 작습니다")에만 이 안내를 붙인다.
const THIN_WIDTH_FAIL = /너비가 너무 작/;
const THIN_WIDTH_HINT = '차량의 좌우 폭이 너무 얇게 생성됐어요. 자동 보정에 실패하여 다시 생성이 필요해요.';

// AI 생성에 보낸 마지막 그림 (이번 판에서만). AI 가 실패하면 이 그림으로 3D 실루엣 탈것을 바로 만든다
let lastAiSource = null;
let drawnSeq = 0;
const blobImage = (blob) => async () => { const r = await readImage(blob); if (!r.ok) throw new Error(r.code); return r.image; };
// 그린 탈것: 무엇을 그렸나(캐릭터 · 물건 = 부풀린 몸 / 자동차 = 차체 + 그림 색) · 어느 쪽에서 봤나(앞 · 옆)
//  다음 방문에도 남김 (실패해도 기본값: 캐릭터 · 앞모습)
const PICK_KEY = 'drawn:pick:v1';
const CATEGORY_LABEL = { character: '🐱 캐릭터 · 물건', car: '🚗 자동차' };
const readPick = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PICK_KEY)) ?? {};
    return { category: p.category === 'car' ? 'car' : 'character', view: p.view === 'side' ? 'side' : p.view === 'front' ? 'front' : (p.category === 'car' ? 'side' : 'front') };
  } catch { return { category: 'character', view: 'front' }; }
};
const savePick = (pick) => { try { localStorage.setItem(PICK_KEY, JSON.stringify(pick)); } catch { /* 저장 못 해도 이번 판은 그대로 */ } };
// 슈퍼카 차체는 상점에서 슈퍼카(차종 SPORTS) 성능 모델을 산 사람만 (서버도 저장 때 확인)
const ownsSupercar = (models) => models.some((m) => m.owned && m.bodyClass === 'SPORTS');

export default function GaragePanel({ engine }) {
  const garage = useUi((s) => s.garage);
  const coins = useUi((s) => s.player?.coins ?? 0);
  const member = useUi((s) => !!s.account?.authenticated);
  const [tab, setTab] = useState('draw');
  const [board, setBoard] = useState(null);
  const { phase, job, note: jobNote, notice, retryable, cancelling } = useSyncExternalStore(garageJob.subscribe, garageJob.get);
  const [hint, setHint] = useState('');        // 빈 판·차 고르기처럼 작업과 무관한 안내
  const [small, setSmall] = useState(false);   // 그림이 권장 크기보다 작다는 경고 (막지는 않음)
  const [mine, setMine] = useState(null);
  const [painting, setPainting] = useState(null); // 색을 바꾸는 중인 내 차 (목록 항목)
  const [upload, setUpload] = useState(null);     // 올린 그림 { blob, url, image } (판 대신 씀)
  const [drawn, setDrawn] = useState(null);       // 그린 탈것 만들기 요청 { id, load, reason, view }
  const [drawPick, setPickState] = useState(readPick);  // { category, view }
  const { view, category } = drawPick;
  const setPick = (patch) => setPickState((p) => { const next = { ...p, ...patch }; savePick(next); return next; });
  const setView = (v) => setPick({ view: v });
  // 무엇을 그렸나를 바꾸면 그 그림에 흔한 쪽으로 (캐릭터 = 앞, 자동차 = 옆). 쪽은 다시 바꿀 수 있음
  const setCategory = (c) => setPick({ category: c, view: c === 'car' ? 'side' : 'front' });
  const [carBody, setCarBody] = useState('OPEN');
  const [supercar, setSupercar] = useState(null);   // 슈퍼카를 샀는지 (null = 아직 모름)
  const fileRef = useRef(null);
  const note = hint || jobNote;

  const open = !!garage;

  // 자동차를 고르면 슈퍼카 보유를 한 번 확인 (손님 · 실패 = 잠김)
  useEffect(() => {
    if (!open || category !== 'car' || supercar !== null) return undefined;
    let live = true;
    vehicleModels().then((res) => { if (live) setSupercar(ownsSupercar(res.models ?? [])); }).catch(() => { if (live) setSupercar(false); });
    return () => { live = false; };
  }, [open, category, supercar]);

  const loadMine = useCallback(async () => {
    try { const list = await myVehicles(); setMine(list); return list; } catch { setMine([]); return []; }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    setTab(garage.tab || 'draw');
    setPainting(null);
    loadMine();
    garageJob.attach();
    return () => garageJob.detach();
  }, [open, garage?.tab, loadMine]);

  // 미리보기 주소는 짧게 산다. 끝나기 전에 작업을 다시 조회해 새 주소를 받는다
  const previewExpiresAt = job?.artifact?.previewUrlExpiresAt;
  useEffect(() => {
    if (!open) return undefined;
    const ms = garageJob.previewRefreshIn();
    if (ms == null) return undefined;
    const t = setTimeout(() => garageJob.refreshPreview(), ms);
    return () => clearTimeout(t);
  }, [open, phase, previewExpiresAt]);

  // 판에 획이 바뀌면 새 board 가 오므로 이전 크기 경고는 거둔다
  // (아래 early return 보다 위에 있어야 열고 닫을 때 훅 개수가 바뀌지 않는다)
  useEffect(() => { setSmall(false); }, [board]);

  // AI 생성이 실패하면 오류로 끝내지 않고 같은 그림으로 3D 실루엣 탈것을 바로 만든다
  // (새로고침 뒤 되찾은 실패 작업은 그림이 없으니 원래 오류 화면 + 다시 그리기)
  useEffect(() => {
    if (phase !== 'error' || !lastAiSource) return;
    const src = lastAiSource;
    lastAiSource = null;
    setDrawn({ id: ++drawnSeq, load: blobImage(src), blob: src, reason: 'ai-failed' });
  }, [phase]);

  // 올린 그림 미리보기 주소는 바뀌거나 창이 사라질 때 놓는다
  useEffect(() => () => { if (upload?.url) URL.revokeObjectURL(upload.url); }, [upload]);

  if (!open) return null;

  // 창 닫기: 화면과 지켜보기만 닫는다. 서버 작업은 계속 돈다 (서버 취소는 "생성 취소" 만)
  const close = () => { garageJob.detach(); engine?.closeGarage(); };

  const reset = () => { setHint(''); garageJob.dismiss(); };

  async function make(anyway = false) {
    if (!upload && (!board || board.isEmpty())) { setHint('먼저 자동차를 그려 주세요.'); return; }
    if (!upload && !anyway && board.measure?.().tooSmall) { setSmall(true); setHint(''); return; }
    setSmall(false); setHint('');
    const g = garageJob.begin(STEP_LABEL.presign);
    try {
      const blob = upload?.blob ?? await board.toBlob();
      lastAiSource = blob;
      const file = await uploadImage(blob, (step) => garageJob.uploadNote(g, STEP_LABEL[step] || ''));
      garageJob.start(g, await createJob(file.fileId));
    } catch (e) {
      garageJob.fail(g, e?.message || '문제가 생겼어요. 잠시 뒤에 다시 해 주세요.');
    }
  }

  // 그림 파일 올리기: 형식(매직 바이트)·크기·해상도를 먼저 보고, 통과하면 판 대신 이 그림을 쓴다
  async function pickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setHint('');
    const head = await checkImageFile(file);
    const r = head.ok ? await readImage(file, { checked: head }) : head;
    if (!r.ok) { setHint(UPLOAD_ERRORS[r.code] || UPLOAD_ERRORS.decode); return; }
    setUpload({ blob: file, url: URL.createObjectURL(file), image: r.image });
  }

  // 그린 탈것 만들기 (브라우저에서 바로): 올린 그림이 있으면 그것, 없으면 판
  async function buildDrawn() {
    const what = { view, category, chassisClass: category === 'car' && carBody === 'SPORTS' && supercar ? 'SPORTS' : 'OPEN' };
    if (upload) { const image = upload.image; setDrawn({ id: ++drawnSeq, load: async () => image, blob: upload.blob, ...what }); return; }
    if (!board || board.isEmpty()) { setHint('먼저 탈것을 그리거나 그림을 올려 주세요.'); return; }
    setHint(''); setSmall(false);
    const blob = await board.toBlob();
    setDrawn({ id: ++drawnSeq, load: blobImage(blob), blob, ...what });
  }

  // 그린 탈것에서 돌아가기: 판(그림)은 그대로. AI 실패에서 넘어왔으면 그 작업 화면도 닫음
  const backFromDrawn = () => { if (drawn?.reason === 'ai-failed') reset(); setDrawn(null); };

  async function keep() {
    const jobId = job?.jobId;
    if (!jobId) return;
    setHint('');
    garageJob.markSaving();
    try {
      const saved = await saveJob(jobId);
      garageJob.markSaved(saved.chargedCoins > 0 ? `${saved.chargedCoins} 벨을 내고 내 차가 됐어요!` : '내 차가 됐어요! V 로 불러서 E 로 타 보세요.');
      engine?.coinsChanged?.(saved.coinBalance);
      const list = await loadMine();
      await engine?.refreshMyCar?.();
      setTab('mine');
      // AI 결과도 바로 확정으로 끝내지 않고 꾸미기(색 바꾸기)로 이어 간다
      const made = list.find((v) => v.assetId === saved.assetId);
      if (made) setPainting(made);
    } catch (e) {
      garageJob.saveFailed(e?.code === 'INSUFFICIENT_COIN' ? '벨이 모자라요. 미니게임으로 벨을 모아 보세요.' : (e?.message || '저장하지 못했어요'));
    }
  }

  async function pick(assetId) {
    try {
      await engine?.chooseMyCar?.(assetId);
      await loadMine();
    } catch (e) { setHint(e?.message || '고르지 못했어요'); }
  }

  // 색 저장이 확정됨: 목록 항목을 서버 값으로 바꾸고, 지금 타는 차면 섬에서도 바로 바꿈 (GLB 다시 안 받음)
  function painted(vehicleAssetId, saved) {
    const patch = (v) => (v.assetId === vehicleAssetId ? { ...v, appearance: saved.appearance, appearanceRevision: saved.revision } : v);
    setMine((list) => list?.map(patch) ?? list);
    setPainting((p) => (p ? patch(p) : p));
    engine?.myCarAppearanceSaved?.(vehicleAssetId, saved.appearance);
  }

  const artifact = job?.artifact;

  return (
    <div id="garage" className="panel-back" role="dialog" aria-label="내 차 만들기">
      <div className="panel garage">
        <div className="shop-head">
          <h2>🚗 내 차 만들기</h2>
          <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> 벨</span>
          <button type="button" className="btn shop-x" onClick={close}>닫기</button>
        </div>

        <div className="garage-tabs">
          {!garage.phone && <button type="button" className={`btn${tab === 'draw' ? ' green' : ''}`} onClick={() => setTab('draw')}>그리기</button>}
          <button type="button" className={`btn${tab === 'mine' ? ' green' : ''}`} onClick={() => { setTab('mine'); loadMine(); }}>
            내 차 {mine ? `(${mine.length})` : ''}
          </button>
          <button type="button" className={`btn${tab === 'custom' ? ' green' : ''}`} onClick={() => setTab('custom')}>꾸미기</button>
          <button type="button" className={`btn${tab === 'shop' ? ' green' : ''}`} onClick={() => setTab('shop')}>성능 상점</button>
        </div>

        {tab === 'shop' && <VehicleModelShop engine={engine} coins={coins} />}

        {tab === 'custom' && <VehicleCustomizationPanel engine={engine} />}

        {tab === 'draw' && drawn && (
          <div className="garage-body">
            <DrawnVehicleBuild request={drawn} onBack={backFromDrawn} actions={(model) => (
              <DrawnRideActions model={model} blob={drawn.blob} member={member}
                onRide={(perf, savedId) => { if (engine?.rideDrawnVehicle?.(model, perf, savedId)) setDrawn(null); }} />
            )} />
          </div>
        )}

        {/* 그린 탈것을 보는 동안에도 판은 숨기기만 한다 (다시 그리기로 돌아오면 그림이 그대로) */}
        {tab === 'draw' && (
          <div className={`garage-body${drawn ? ' hidden' : ''}`}>
            {phase === 'idle' && upload && (
              <div className="drawn-upload">
                <img src={upload.url} alt="올린 그림" />
                <button type="button" className="btn" onClick={() => setUpload(null)}>올린 그림 빼고 판에 그리기</button>
              </div>
            )}
            {phase === 'idle' && (
              <div className="vc-chips drawn-view" role="radiogroup" aria-label="무엇을 그렸나요">
                <span className="drawn-view-q">무엇을 그렸나요?</span>
                {['character', 'car'].map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={category === c} className={`vc-chip${category === c ? ' sel' : ''}`} onClick={() => setCategory(c)}>{CATEGORY_LABEL[c]}</button>
                ))}
              </div>
            )}
            {phase === 'idle' && category === 'car' && (
              <div className="vc-chips drawn-view" role="radiogroup" aria-label="차체">
                <span className="drawn-view-q">차체</span>
                {CAR_BODIES.map((b) => {
                  const locked = b === 'SPORTS' && !supercar;
                  return (
                    <button key={b} type="button" role="radio" aria-checked={carBody === b} disabled={locked} title={locked ? '상점에서 슈퍼카를 사면 열려요' : undefined}
                      className={`vc-chip${carBody === b ? ' sel' : ''}`} onClick={() => setCarBody(b)}>{CAR_LABEL[b]}{locked ? ' 🔒' : ''}</button>
                  );
                })}
                <span className="vc-cap">그림 모양 대신 이 차체에 그림 색을 입혀요.{!supercar ? ' 슈퍼카는 성능 상점에서 사면 열려요.' : ''}</span>
              </div>
            )}
            {phase === 'idle' && (
              <div className="vc-chips drawn-view" role="radiogroup" aria-label="어느 쪽에서 본 그림인가요">
                <span className="drawn-view-q">어느 쪽에서 봤나요?</span>
                {['front', 'side'].map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={view === v} className={`vc-chip${view === v ? ' sel' : ''}`} onClick={() => setView(v)}>{VIEW_LABEL[v]}</button>
                ))}
              </div>
            )}
            {phase === 'idle' && <div className={upload ? 'hidden' : ''}><DrawCanvas onReady={setBoard} view={view} /></div>}
            {phase === 'idle' && small && (
              <div className="draw-warn" role="alert">
                <p>{SMALL_TEXT}</p>
                <div>
                  <button type="button" className="btn" onClick={() => setSmall(false)}>다시 그리기</button>
                  <button type="button" className="btn green" onClick={() => make(true)}>그대로 생성</button>
                </div>
              </div>
            )}

            {(phase === 'uploading' || phase === 'working') && (
              <div className="garage-wait">
                <div className="garage-spin" aria-hidden="true" />
                <b>{phase === 'uploading' ? note : cancelling ? '취소하는 중… 지금 단계가 끝나면 멈춰요' : (JOB_LABEL[job?.status] || '만드는 중')}</b>
                <i className="garage-bar"><i style={{ width: `${Math.max(4, job?.progressPercent ?? 0)}%` }} /></i>
                <small>{job?.progressPercent ?? 0}% · 창을 닫아도 계속 만들어져요</small>
              </div>
            )}

            {(phase === 'ready' || phase === 'saving' || phase === 'saved') && artifact?.previewUrl && (
              <div className="garage-done">
                <VehiclePreview url={artifact.previewUrl} />
                <p className="garage-size">
                  길이 {fmt(artifact.lengthM)}m · 폭 {fmt(artifact.widthM)}m · 높이 {fmt(artifact.heightM)}m
                </p>
              </div>
            )}

            {phase === 'error' && (
              <div className="garage-fail" role="alert">
                <b>{jobNote}</b>
                {THIN_WIDTH_FAIL.test(jobNote) && <small>{THIN_WIDTH_HINT}</small>}
                {notice && <small>{notice}</small>}
              </div>
            )}
            {phase === 'cancelled' && <div className="garage-fail"><b>{jobNote}</b></div>}
            {phase === 'working' && notice && <p className="garage-note" role="alert">{notice}</p>}

            <div className="garage-actions">
              {phase === 'idle' && <>
                <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={pickFile} aria-label="그림 파일 고르기" />
                <button type="button" className="btn" onClick={() => fileRef.current?.click()}>📁 그림 올리기</button>
                {view === 'side' && <button type="button" className="btn" onClick={() => make()}>AI로 정교하게 만들기</button>}
                <button type="button" className="btn green big" onClick={buildDrawn}>3D 탈것 만들기</button>
              </>}
              {phase === 'working' && <>
                <button type="button" className="btn" onClick={close}>창 닫기</button>
                <button type="button" className="btn" disabled={cancelling} onClick={() => garageJob.cancel()}>
                  {cancelling ? '취소하는 중…' : '생성 취소'}
                </button>
              </>}
              {phase === 'ready' && <>
                <button type="button" className="btn" onClick={reset}>다시 그리기</button>
                <button type="button" className="btn green big" onClick={keep}>저장하고 꾸미기 (무료)</button>
              </>}
              {phase === 'saved' && <button type="button" className="btn green big" onClick={reset}>한 대 더 만들기</button>}
              {(phase === 'error' || phase === 'cancelled') && (
                <button type="button" className={`btn${retryable ? '' : ' green'}`} onClick={reset}>다시 그리기</button>
              )}
              {phase === 'error' && retryable && <button type="button" className="btn green" onClick={() => garageJob.retry()}>다시 시도</button>}
            </div>
            {note && !['uploading', 'error', 'cancelled'].includes(phase) && <p className="garage-note">{note}</p>}
          </div>
        )}

        {tab === 'mine' && painting && (
          <div className="garage-body">
            <VehiclePaintEditor key={painting.assetId} item={painting} onSaved={painted} onClose={() => setPainting(null)} />
          </div>
        )}

        {tab === 'mine' && !painting && (
          <div className="garage-body">
            {member && <DrawnVehicleList engine={engine} />}
            {!mine && <p className="garage-note">불러오는 중…</p>}
            {mine?.length === 0 && <p className="garage-note">아직 만든 차가 없어요. <b>그리기</b>에서 첫 차를 만들어 보세요!</p>}
            <div className="garage-list">
              {mine?.map((v) => (
                <div key={v.assetId} className="garage-card-wrap">
                  <button type="button" className="garage-card" onClick={() => pick(v.assetId)}>
                    {v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" /> : <span className="garage-noimg">🚗</span>}
                    <b>{market.carName(v.assetId) || v.vehicleTemplate?.code || '내 차'}</b>
                    <small>{new Date(v.createdAt).toLocaleDateString()}</small>
                    <em>이 차로 타기</em>
                  </button>
                  <button type="button" className="btn garage-paint" onClick={() => setPainting(v)}>
                    {v.appearance?.paint?.primary && <i className="paint-dot" style={{ background: v.appearance.paint.primary }} />}
                    🎨 색 바꾸기
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const fmt = (v) => (v == null ? '?' : Number(v).toFixed(2));
