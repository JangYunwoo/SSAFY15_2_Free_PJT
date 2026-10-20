import { useCallback, useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import DrawCanvas from './DrawCanvas.jsx';
import { SMALL_TEXT } from './drawGuide.js';
import VehiclePreview from './VehiclePreview.jsx';
import { createJob, saveJob, uploadImage, watchJob } from '../api/generationApi.js';
import { chooseVehicle, myVehicles } from '../api/vehicleApi.js';

// ============================================================
//  🚗 내 차 만들기 (MVP 3)
//  그리기 → 올리기 → AI 생성 → 돌려 보기 → 저장(무료) → 섬에서 타기
//  - 저장하기 전까지는 전부 공짜. 마음에 안 들면 다시 그리면 됨
//  - 생성이 오래 걸려서 진행률을 보여 주고, 창을 닫아도 작업은 서버에서 계속 돎
// ============================================================

const STEP_LABEL = {
  presign: '올릴 자리를 받는 중…',
  upload: '그림을 올리는 중…',
  finalize: '그림을 확인하는 중…',
};
const JOB_LABEL = {
  QUEUED: '차례를 기다리는 중', PREPROCESSING: '그림을 다듬는 중', GENERATING: '3D 로 만드는 중',
  STYLING: '색을 입히는 중', OPTIMIZING: '가볍게 다듬는 중', VALIDATING: '검사하는 중',
  SUCCEEDED: '다 만들었어요!', FAILED: '만들지 못했어요', TIMEOUT: '시간이 너무 오래 걸렸어요', CANCELLED: '그만뒀어요',
};
// 옆모습 한 장으로는 폭을 알 수 없어 AI 가 차를 얇게 만들 때가 있다. 그림 탓이 아니므로
// 백엔드 검사의 너비 실패("너비가 너무 작습니다")에만 이 안내를 붙인다.
const THIN_WIDTH_FAIL = /너비가 너무 작/;
const THIN_WIDTH_HINT = '차량의 좌우 폭이 너무 얇게 생성됐어요. 자동 보정에 실패하여 다시 생성이 필요해요.';

export default function GaragePanel({ engine }) {
  const garage = useUi((s) => s.garage);
  const coins = useUi((s) => s.player?.coins ?? 0);
  const [tab, setTab] = useState('draw');
  const [board, setBoard] = useState(null);
  const [phase, setPhase] = useState('idle');     // idle | uploading | working | ready | saved | error
  const [note, setNote] = useState('');
  const [job, setJob] = useState(null);
  const [small, setSmall] = useState(false);   // 그림이 권장 크기보다 작다는 경고 (막지는 않음)
  const [mine, setMine] = useState(null);
  const watcher = useRef(null);

  const open = !!garage;

  const loadMine = useCallback(async () => {
    try { setMine(await myVehicles()); } catch { setMine([]); }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    setTab(garage.tab || 'draw');
    loadMine();
    return () => watcher.current?.stop();
  }, [open, garage?.tab, loadMine]);

  // 판에 획이 바뀌면 새 board 가 오므로 이전 크기 경고는 거둔다
  // (아래 early return 보다 위에 있어야 열고 닫을 때 훅 개수가 바뀌지 않는다)
  useEffect(() => { setSmall(false); }, [board]);

  if (!open) return null;

  const close = () => { watcher.current?.stop(); engine?.closeGarage(); };

  const reset = () => {
    watcher.current?.stop();
    setPhase('idle'); setNote(''); setJob(null);
  };

  async function make(anyway = false) {
    if (!board || board.isEmpty()) { setNote('먼저 자동차를 그려 주세요.'); return; }
    if (!anyway && board.measure?.().tooSmall) { setSmall(true); setNote(''); return; }
    setSmall(false);
    setPhase('uploading'); setNote(STEP_LABEL.presign); setJob(null);
    try {
      const file = await uploadImage(await board.toBlob(), (step) => setNote(STEP_LABEL[step] || ''));
      const created = await createJob(file.fileId);
      setPhase('working'); setJob({ jobId: created.jobId, status: created.status, progressPercent: 0 });

      watcher.current = watchJob(created.jobId, (j) => setJob(j));
      const done = await watcher.current.promise;
      if (!done) return;                                  // 창을 닫아 지켜보기를 멈춤
      if (done.status === 'SUCCEEDED') { setPhase('ready'); setNote(''); }
      else { setPhase('error'); setNote(done.errorMessage || JOB_LABEL[done.status] || '만들지 못했어요'); }
    } catch (e) {
      setPhase('error');
      setNote(e?.message || '문제가 생겼어요. 잠시 뒤에 다시 해 주세요.');
    }
  }

  async function keep() {
    setPhase('saving');
    try {
      const saved = await saveJob(job.jobId);
      setPhase('saved');
      setNote(saved.chargedCoins > 0 ? `${saved.chargedCoins} 벨을 내고 내 차가 됐어요!` : '내 차가 됐어요! V 로 불러서 E 로 타 보세요.');
      engine?.coinsChanged?.(saved.coinBalance);
      await loadMine();
      await engine?.refreshMyCar?.();
      setTab('mine');
    } catch (e) {
      setPhase('ready');
      setNote(e?.code === 'INSUFFICIENT_COIN' ? '벨이 모자라요. 미니게임으로 벨을 모아 보세요.' : (e?.message || '저장하지 못했어요'));
    }
  }

  async function pick(assetId) {
    try {
      await engine?.chooseMyCar?.(assetId);
      await loadMine();
    } catch (e) { setNote(e?.message || '고르지 못했어요'); }
  }

  const artifact = job?.artifact;
  const busy = phase === 'uploading' || phase === 'working' || phase === 'saving';

  return (
    <div id="garage" className="panel-back" role="dialog" aria-label="내 차 만들기">
      <div className="panel garage">
        <div className="shop-head">
          <h2>🚗 내 차 만들기</h2>
          <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> 벨</span>
          <button type="button" className="btn shop-x" onClick={close}>닫기</button>
        </div>

        <div className="garage-tabs">
          <button type="button" className={`btn${tab === 'draw' ? ' green' : ''}`} onClick={() => setTab('draw')}>그리기</button>
          <button type="button" className={`btn${tab === 'mine' ? ' green' : ''}`} onClick={() => { setTab('mine'); loadMine(); }}>
            내 차 {mine ? `(${mine.length})` : ''}
          </button>
        </div>

        {tab === 'draw' && (
          <div className="garage-body">
            {phase === 'idle' && <DrawCanvas onReady={setBoard} />}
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
                <b>{phase === 'uploading' ? note : (JOB_LABEL[job?.status] || '만드는 중')}</b>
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

            {phase === 'error' && <div className="garage-fail"><b>{note}</b>{THIN_WIDTH_FAIL.test(note) && <small>{THIN_WIDTH_HINT}</small>}</div>}

            <div className="garage-actions">
              {phase === 'idle' && <button type="button" className="btn green big" onClick={() => make()}>이 그림으로 만들기</button>}
              {busy && <button type="button" className="btn" onClick={reset}>그만두기</button>}
              {phase === 'ready' && <>
                <button type="button" className="btn" onClick={reset}>다시 그리기</button>
                <button type="button" className="btn green big" onClick={keep}>저장하고 내 차로 (무료)</button>
              </>}
              {phase === 'saved' && <button type="button" className="btn green big" onClick={reset}>한 대 더 만들기</button>}
              {phase === 'error' && <button type="button" className="btn green" onClick={reset}>다시 그리기</button>}
            </div>
            {note && phase !== 'uploading' && phase !== 'error' && <p className="garage-note">{note}</p>}
          </div>
        )}

        {tab === 'mine' && (
          <div className="garage-body">
            {!mine && <p className="garage-note">불러오는 중…</p>}
            {mine?.length === 0 && <p className="garage-note">아직 만든 차가 없어요. <b>그리기</b>에서 첫 차를 만들어 보세요!</p>}
            <div className="garage-list">
              {mine?.map((v) => (
                <button key={v.assetId} type="button" className="garage-card" onClick={() => pick(v.assetId)}>
                  {v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" /> : <span className="garage-noimg">🚗</span>}
                  <b>{v.vehicleTemplate?.code || '내 차'}</b>
                  <small>{new Date(v.createdAt).toLocaleDateString()}</small>
                  <em>이 차로 타기</em>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const fmt = (v) => (v == null ? '?' : Number(v).toFixed(2));
