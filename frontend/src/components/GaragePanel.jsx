import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ui, useUi } from '../game/ui.js';
import DrawCanvas from './DrawCanvas.jsx';
import DrawnVehicleBuild from './DrawnVehicleBuild.jsx';
import DrawnRideActions from './DrawnRideActions.jsx';
import GarageVehicleList from './GarageVehicleList.jsx';
import { ACCEPT, checkImageFile, readImage, UPLOAD_ERRORS } from '../vehicle/drawing3d/imageInput.js';
import { DRAW_COACH, normalizeTarget, SLOT_LABEL, SMALL_TEXT, TARGET_HINT, TARGET_LABEL, TARGET_VIEWS, TARGETS, VIEW_LABEL, viewFor } from './drawGuide.js';
import VehiclePreview from './VehiclePreview.jsx';
import { cancelJob, createJob, getJob, recoverJob, retryJob, saveJob, uploadImage, JOB_LABEL } from '../api/generationApi.js';
import { sessionVersion } from '../api/v1.js';
import { npcOnboarding } from '../game/npcOnboarding.js';
import { mainStory } from '../game/mainStory.js';
import { createGarageJob } from '../game/garageJob.js';
import { myVehicles, saveAppearance, vehicleCreationOptions } from '../api/vehicleApi.js';
import { firstGarageTab, garageTabs } from '../vehicle/ownership.js';
import ShowroomTutorial from './ShowroomTutorial.jsx';
import { markTutorialSeen, shouldShowTutorial } from '../vehicle/showroomTutorial.js';
import { createCreationOptions, flowOn } from '../vehicle/creationFlow.js';
import { gaEvent } from '../lib/ga.js';
import { AiConfirm, AiFailure, AiProgress, AiResult } from './AiGenerationView.jsx';
import { singleFlight } from '../vehicle/singleFlight.js';
import { captureVehicleDrawings, submitVehicleDrawings, supportsAiDrawing } from '../vehicle/drawingInputs.js';
import { walletApi } from '../api/walletApi.js';
import '../styles/vehicleCreation.css';

// ============================================================
//  🚗 내 차 만들기 (MVP 3)
//  그리기 → 올리기 → AI 생성 → 돌려 보기 → 저장(무료) → 섬에서 타기
//  - 저장하기 전까지는 전부 공짜. 마음에 안 들면 다시 그리면 됨
//  - 생성이 오래 걸려서 진행률을 보여 주고, 창을 닫아도 작업은 서버에서 계속 돎
//  - 다시 열면(새로고침·재로그인 뒤에도) 서버에서 내 작업을 찾아 이어서 보여 줌
//  그린 탈것: 그리기·올리기 → 배경 지우기·실루엣 → 두께 있는 3D 몸통 (브라우저에서 바로, 서버·냥 없음)
//  - 어떤 그림이든 탈것이 된다. 윤곽을 못 찾거나 AI 생성이 실패하면 기본 3D 실루엣으로 이어 감
//  1101 #18: 탭은 그리기 / 내 차 두 개. 그리기 탭은 언제나 그림판부터 (매장 밖 G 키 · 폰에서도)
//  - 먼저 그릴 대상(🚗 자동차 / 🐴 탈것)을 고른다. 실루엣 · 안내 · 보는 방향이 대상에 따라 바뀜
//  - AI 5단계 진행 화면은 이번에 "만들기"를 눌렀거나 "만들던 차 보기"를 누를 때만 (열자마자 가로채지 않음)
//  - 꾸미기 · 성능 상점 탭은 없앴다 (서버 API · 저장된 꾸미기는 그대로)
// ============================================================

// 작업 상태는 창이 닫혀도 살아 있어야 하므로 컴포넌트 밖에 하나만 둔다.
// 회원이 바뀌거나 로그아웃하면 이전 회원 작업을 바로 지운다 (손님은 서버에 묻지 않는다).
const garageJob = createGarageJob({ recover: recoverJob, getJob, cancel: cancelJob, retry: retryJob });
const accountKey = (s) => (s.account?.authenticated ? s.account.id : null);
garageJob.setAccount(accountKey(ui.get()));
ui.subscribe(() => garageJob.setAccount(accountKey(ui.get())));
// 진입 화면 설정(새 화면 켜짐 · AI 비용 · 쓸 수 있는지). 창을 열 때마다 다시 묻고, 그동안은 지난 값을 보여 준다
const creationOptions = createCreationOptions(vehicleCreationOptions);
// 처음 그리기 탭을 열 때 한 번만 보여 주는 짧은 안내 (이 브라우저에 기록)
const COACH_KEY = 'seoulisland.garageDrawCoach.v1';
const coachSeen = () => { try { return localStorage.getItem(COACH_KEY) === 'done'; } catch { return true; } };
const markCoach = () => { try { localStorage.setItem(COACH_KEY, 'done'); } catch { /* 못 남겨도 이번 판은 닫힘 */ } };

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
let lastAiSideSource = null;
let lastAiView = 'side';
let lastAiUrl = null; // 같은 그림의 미리보기 주소 (새 화면: 결과와 비교 · 서버 주소가 없을 때)
// AI 접수는 한 번에 하나: 빨리 두 번 눌러도 그림 올리기 · 생성 접수(냥 차감)가 두 번 가지 않게
const submitOnce = singleFlight();
let drawnSeq = 0;
const blobImage = (blob) => async () => { const r = await readImage(blob); if (!r.ok) throw new Error(r.code); return r.image; };
// 그린 탈것을 어느 쪽에서 본 그림인지 (앞모습 · 옆모습 = 부풀린 몸, 앞+옆 = 두 장을 합친 몸). 다음 방문에도 남김 (실패해도 기본값: 앞모습)
//  (자동차 차체에 그림 색 입히기는 2026-10-24 피드백으로 뺐다 — 저장된 것은 불러오기만 됨)
const PICK_KEY = 'drawn:pick:v2';
const readPick = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PICK_KEY)) ?? {}, target = normalizeTarget(p.target);
    return { target, view: viewFor(target, p.view) };
  } catch { return { target: 'car', view: 'side' }; }
};
const savePick = (pick) => { try { localStorage.setItem(PICK_KEY, JSON.stringify(pick)); } catch { /* 저장 못 해도 이번 판은 그대로 */ } };

export default function GaragePanel({ engine }) {
  const garage = useUi((s) => s.garage);
  const coins = useUi((s) => s.player?.coins ?? 0);
  const member = useUi((s) => !!s.account?.authenticated);
  const [tab, setTab] = useState('draw');
  const [board, setBoard] = useState(null);
  const { phase, job, note: jobNote, notice, retryable, cancelling } = useSyncExternalStore(garageJob.subscribe, garageJob.get);
  useEffect(() => {
    if (['working', 'ready', 'error', 'cancelled'].includes(phase)) void npcOnboarding.refresh();
  }, [phase]);
  const [hint, setHint] = useState('');        // 빈 판·차 고르기처럼 작업과 무관한 안내
  const [small, setSmall] = useState(false);   // 그림이 권장 크기보다 작다는 경고 (막지는 않음)
  const [mine, setMine] = useState(null);
  const [showJob, setShowJob] = useState(false);  // AI 진행 · 결과 화면을 보여 줄지 (만들기를 눌렀거나 "만들던 차 보기")
  const [coach, setCoach] = useState(false);      // 처음 한 번 안내
  const [upload, setUpload] = useState(null);     // 올린 그림 { blob, url, image } (판 대신 씀) · 앞+옆이면 앞모습
  const [sideBoard, setSideBoard] = useState(null);   // 앞+옆: 옆모습 판
  const [sideUpload, setSideUpload] = useState(null); // 앞+옆: 옆모습 올린 그림
  const [slot, setSlot] = useState('front');          // 앞+옆: 지금 그리는 판
  const [drawn, setDrawn] = useState(null);       // 그린 탈것 만들기 요청 { id, load, reason, view }
  const [{ target, view }, setPickState] = useState(readPick);  // { target: 'car' | 'ride', view: 'front' | 'side' | 'both' }
  const setPick = (next) => { setPickState(next); savePick(next); };
  const setView = (v) => setPick({ target, view: viewFor(target, v) });
  const setTarget = (t) => { const nt = normalizeTarget(t); setPick({ target: nt, view: viewFor(nt, view) }); setSlot('front'); };
  const fileRef = useRef(null);
  const [toolsEl, setToolsEl] = useState(null);   // 그리기 판 도구가 들어갈 오른쪽(폰: 위) 칸
  const [aiAsk, setAiAsk] = useState(null);       // AI 접수 전 확인 { drawings, url, sideUrl }
  const [tour, setTour] = useState(false);        // 자동차 매장 안내 (입장 시 그림판 우선 · 매장 안내 단추로 다시 보기)
  const opts = useSyncExternalStore(creationOptions.subscribe, creationOptions.get);
  const flow = flowOn(opts) === true && !garage?.phone; // 새 진입 화면 (feature flag)
  const showroom = !!garage?.showroom; // 매장 입장·직원 대화로 연 차고 — 그림판 직행과 매장 안내 다시 보기를 제공한다.
  const note = hint || jobNote;

  const open = !!garage;

  const loadMine = useCallback(async () => {
    try { const list = await myVehicles(); setMine(list); return list; } catch { setMine([]); return []; }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    // 매장 직원 대화(direct: !!garage.directDraw)는 그림판부터. 그 밖은 요청한 탭 (예전 꾸미기 · 성능 상점 링크는 내 차로)
    const first = garage.directDraw ? 'draw' : firstGarageTab(garage.tab);
    setTab(first);
    setShowJob(false);
    creationOptions.refresh(accountKey(ui.get()));
    if (first === 'draw') gaEvent('vehicle_creation_opened', {});
    setAiAsk(null);
    loadMine();
    garageJob.attach();
    return () => garageJob.detach();
  }, [open, garage?.tab, garage?.dealer, garage?.showroom, garage?.directDraw, loadMine]);

  // 미리보기 주소는 짧게 산다. 끝나기 전에 작업을 다시 조회해 새 주소를 받는다
  const previewExpiresAt = job?.artifact?.previewUrlExpiresAt;
  useEffect(() => {
    if (!open) return undefined;
    const ms = garageJob.previewRefreshIn();
    if (ms == null) return undefined;
    const t = setTimeout(() => garageJob.refreshPreview(), ms);
    return () => clearTimeout(t);
  }, [open, phase, previewExpiresAt]);

  // 작업이 끝나 비워지면(다시 그리기 · 저장 뒤 한 대 더) 다음 작업 전까지 그림판으로
  useEffect(() => { if (phase === 'idle') setShowJob(false); }, [phase]);
  // 처음 그리기 탭을 열면 짧은 안내를 판 위에 한 번만 (그림판을 가리지 않음)
  useEffect(() => { if (open && tab === 'draw' && !coachSeen()) setCoach(true); }, [open, tab]);

  // 판에 획이 바뀌면 새 board 가 오므로 이전 크기 경고는 거둔다
  // (아래 early return 보다 위에 있어야 열고 닫을 때 훅 개수가 바뀌지 않는다)
  useEffect(() => { setSmall(false); }, [board]);

  // AI 생성이 실패하면 오류로 끝내지 않고 같은 그림으로 3D 실루엣 탈것을 바로 만든다
  // (새로고침 뒤 되찾은 실패 작업은 그림이 없으니 원래 오류 화면 + 다시 그리기)
  useEffect(() => {
    if (flow || phase !== 'error' || !lastAiSource) return; // 새 화면은 실패 · 환불을 먼저 보여 주고 "바로 탈것 만들기"를 고르게 함
    const src = lastAiSource;
    lastAiSource = null;
    setShowJob(false);
    setDrawn({ id: ++drawnSeq, load: blobImage(src), blob: src, reason: 'ai-failed' });
  }, [phase]);

  // 작업이 끝나거나(환불 · 확정) 다시 시도로 새로 빠지면 지갑을 다시 받아 화면 냥을 서버 값으로 (회원만)
  const chargeKey = `${phase}:${job?.jobId ?? ''}:${job?.charge?.status ?? ''}:${job?.userRetryCount ?? 0}`;
  useEffect(() => {
    if (!open || !member || !['working', 'error', 'cancelled', 'ready'].includes(phase) || !job?.jobId) return;
    walletApi.wallet().then((w) => engine?.coinsChanged?.(w?.coinBalance)).catch(() => {});
  }, [chargeKey]); // eslint-disable-line react-hooks/exhaustive-deps -- 정산 상태가 바뀔 때만

  // 올린 그림 미리보기 주소는 바뀌거나 창이 사라질 때 놓는다
  useEffect(() => () => { if (upload?.url) URL.revokeObjectURL(upload.url); }, [upload]);
  useEffect(() => () => { if (sideUpload?.url) URL.revokeObjectURL(sideUpload.url); }, [sideUpload]);
  useEffect(() => () => {
    if (aiAsk?.url) URL.revokeObjectURL(aiAsk.url);
    if (aiAsk?.sideUrl) URL.revokeObjectURL(aiAsk.sideUrl);
  }, [aiAsk]);

  // 매장 입장은 그림판을 먼저 보여 주고, 그 밖의 showroom 진입만 최초 안내를 자동으로 보여 준다.
  useEffect(() => {
    if (open && !garage?.directDraw && shouldShowTutorial({ showroom })) setTour(true);
    if (!open) setTour(false);
  }, [open, showroom, garage?.directDraw]);

  if (!open) return null;

  const closeTour = () => { markTutorialSeen(); setTour(false); };

  // 창 닫기: 화면과 지켜보기만 닫는다. 서버 작업은 계속 돈다 (서버 취소는 "생성 취소" 만)
  const close = () => { setAiAsk(null); garageJob.detach(); engine?.closeGarage(); };
  const closeCoach = () => { markCoach(); setCoach(false); };

  const reset = () => { setHint(''); setShowJob(false); garageJob.dismiss(); };
  const choose = (t) => setTab(t);
  const aiOff = flow && opts.status === 'ready' && !opts.ai.available;

  async function make(anyway = false) {
    if (!supportsAiDrawing(view)) { setHint('AI 생성은 옆모습 또는 앞+옆을 선택해 주세요. 앞모습만으로는 3D 자동차 만들기를 이용할 수 있어요.'); return; }
    let drawings;
    try { drawings = await captureVehicleDrawings(view, { board, upload, sideBoard, sideUpload }); }
    catch (error) { setHint(error.message); if (error.slot) setSlot(error.slot); return; }
    const smallDrawing = drawings.find(d => d.tooSmall);
    if (!anyway && smallDrawing) { setSlot(smallDrawing.slot); setSmall(true); setHint(''); return; }
    setSmall(false); setHint('');
    if (flow) { // 새 화면: 비용 · 예상 시간 · 환불 규칙을 보여 주고 한 번 더 확인
      setAiAsk({ drawings, url: URL.createObjectURL(drawings[0].blob),
        sideUrl: drawings[1] ? URL.createObjectURL(drawings[1].blob) : null });
      return;
    }
    await submitAi(drawings);
  }
  const submitAi = submitOnce(async (drawings) => {
    if (garageJob.get().phase !== 'idle') { setShowJob(true); return; } // 이미 보낸 작업이 있음 → 그 작업 화면을 보여 줌
    const account = accountKey(ui.get()), epoch = sessionVersion();
    setShowJob(true); // 만들기를 누른 뒤에만 5단계 진행 화면
    const g = garageJob.begin(STEP_LABEL.presign);
    try {
      lastAiSource = drawings[0].blob;
      lastAiSideSource = drawings[1]?.blob ?? null;
      lastAiView = drawings.length === 2 ? 'both' : 'side';
      const created = await submitVehicleDrawings(drawings, {
        upload: uploadImage, create: createJob,
        isCurrent: () => accountKey(ui.get()) === account && sessionVersion() === epoch,
        onStep: (drawing, step) => garageJob.uploadNote(g, `${drawings.length > 1 ? SLOT_LABEL[drawing.slot] + ' · ' : ''}${STEP_LABEL[step] || ''}`),
      });
      engine?.coinsChanged?.(created?.coinBalance); // 접수 때 빠진 냥을 바로 보여 줌
      garageJob.start(g, created);
    } catch (e) {
      garageJob.fail(g, e?.code === 'INSUFFICIENT_COIN' ? '냥이 모자라요. 미니게임으로 냥을 모아 보세요.' : (e?.message || '문제가 생겼어요. 잠시 뒤에 다시 해 주세요.'));
    }
  });
  function confirmAi() {
    const ask = aiAsk;
    if (!ask) return;
    if (lastAiUrl) URL.revokeObjectURL(lastAiUrl);
    // 확인창의 URL은 effect가 회수한다. 결과 비교용은 수명을 따로 둔다.
    lastAiUrl = URL.createObjectURL(ask.drawings[0].blob);
    setAiAsk(null);
    submitAi(ask.drawings);
  }
  function cancelAsk() { setAiAsk(null); }
  // 새 화면 실패: 같은 그림으로 브라우저에서 바로 3D 탈것 (냥 없음)
  const drawnFromAi = lastAiSource ? () => { const src = lastAiSource, side = lastAiSideSource;
    setDrawn({ id: ++drawnSeq, load: blobImage(src), blob: src, view: lastAiView, target: 'car',
      ...(side ? { loadSide: blobImage(side), sideBlob: side } : {}), reason: 'ai-failed' }); } : null;

  // 그림 파일 올리기: 형식(매직 바이트)·크기·해상도를 먼저 보고, 통과하면 판 대신 이 그림을 쓴다
  async function pickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setHint('');
    const head = await checkImageFile(file);
    const r = head.ok ? await readImage(file, { checked: head }) : head;
    if (!r.ok) { setHint(UPLOAD_ERRORS[r.code] || UPLOAD_ERRORS.decode); return; }
    const picked = { blob: file, url: URL.createObjectURL(file), image: r.image };
    if (view === 'both' && slot === 'side') setSideUpload(picked); else setUpload(picked);
  }

  // 그린 탈것 만들기 (브라우저에서 바로): 올린 그림이 있으면 그것, 없으면 판
  async function buildDrawn() {
    const what = { view, target };
    if (view === 'both') {
      // 앞+옆: 판마다 올린 그림이 있으면 그것, 없으면 그 판 그림. 둘 다 있어야 함
      const take = async (up, bd) => (up ? { blob: up.blob, load: async () => up.image } : bd && !bd.isEmpty() ? (async (blob) => ({ blob, load: blobImage(blob) }))(await bd.toBlob()) : null);
      const f = await take(upload, board), sd = await take(sideUpload, sideBoard);
      if (!f || !sd) { setHint('앞모습과 옆모습을 둘 다 그리거나 올려 주세요.'); setSlot(f ? 'side' : 'front'); return; }
      setHint(''); setSmall(false);
      setDrawn({ id: ++drawnSeq, load: f.load, loadSide: sd.load, blob: f.blob, sideBlob: sd.blob, ...what });
      return;
    }
    if (upload) { const image = upload.image; setDrawn({ id: ++drawnSeq, load: async () => image, blob: upload.blob, ...what }); return; }
    if (!board || board.isEmpty()) { setHint('먼저 탈것을 그리거나 그림을 올려 주세요.'); return; }
    setHint(''); setSmall(false);
    const blob = await board.toBlob();
    setDrawn({ id: ++drawnSeq, load: blobImage(blob), blob, ...what });
  }

  // 그린 탈것에서 돌아가기: 판(그림)은 그대로. AI 실패에서 넘어왔으면 그 작업 화면도 닫음
  const backFromDrawn = () => { if (drawn?.reason === 'ai-failed') reset(); setDrawn(null); };

  // wheels: 새 화면 결과에서 고른 바퀴 방식 (auto 면 따로 저장하지 않음 · 섬 · 다른 주민 · 레이스가 같은 바퀴)
  async function keep(wheels = 'auto') {
    const jobId = job?.jobId;
    if (!jobId) return;
    setHint('');
    garageJob.markSaving();
    try {
      const saved = await saveJob(jobId);
      if (typeof wheels === 'string' && wheels !== 'auto') { // 예전 화면은 onClick 이벤트가 들어오므로 문자열만
        try { await saveAppearance(saved.assetId, 0, { schemaVersion: 1, paint: { primary: null }, wheels }); }
        catch { setHint('차는 저장했지만 바퀴 방식을 저장하지 못했어요. 바퀴는 자동으로 맞춰서 보여 줘요.'); }
      }
      garageJob.markSaved(saved.chargedCoins > 0 ? `${saved.chargedCoins} 냥을 내고 내 차가 됐어요!` : '내 차가 됐어요! V 로 불러서 E 로 타 보세요.');
      engine?.coinsChanged?.(saved.coinBalance);
      void npcOnboarding.refresh();
      void mainStory.refresh().catch(() => {}); // 1101 #11: 냥을 내고 저장한 차 = 메인 미션 첫 차
      await loadMine();
      await engine?.refreshMyCar?.();
      setTab('mine');
    } catch (e) {
      garageJob.saveFailed(e?.code === 'INSUFFICIENT_COIN' ? '냥이 모자라요. 미니게임으로 냥을 모아 보세요.' : (e?.message || '저장하지 못했어요'));
    }
  }

  const artifact = job?.artifact;
  // 그리기 판이 보이는 동안은 창 높이를 고정하고 판이 남은 칸에 맞춰 줄어든다 (창 안 스크롤 없음)
  const jobOn = showJob && phase !== 'idle'; // AI 진행 · 결과 화면 (그 밖에는 그림판)
  const drawFit = tab === 'draw' && !drawn && !jobOn;
  const cells = view === 'both' ? ['front', 'side'] : ['front'];
  const tabs = garageTabs();
  const views = TARGET_VIEWS[target];
  const jobBanner = phase !== 'idle' && !jobOn && (
    <p className="garage-note garage-job-banner" role="status">
      {phase === 'ready' || phase === 'saved' ? '🎉 AI 로 만들던 차가 다 만들어졌어요.' : phase === 'error' || phase === 'cancelled' ? '만들던 AI 차를 끝내지 못했어요.' : '⏳ AI 로 만드는 차가 있어요. 창을 닫아도 계속 만들어져요.'}
      {' '}<button type="button" className="btn" onClick={() => { setTab('draw'); setShowJob(true); }}>만들던 차 보기</button>
    </p>
  );

  return (
    <div id="garage" className="panel-back" role="dialog" aria-label="내 차고">
      <div className={`panel garage${drawFit ? ' draw-fit' : ''}${flow ? ' vce-on' : ''}`}>
        <div className="shop-head">
          <h2>🚗 내 차고</h2>
          <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> 냥</span>
          {showroom && <button type="button" className="btn vct-open" onClick={() => setTour(true)}>❔ 매장 안내</button>}
          <button type="button" className="btn shop-x" onClick={close}>닫기</button>
        </div>

        <div className={`garage-tabs${flow ? ' vce-tabs' : ''}`}>
          {tabs.includes('draw') && <button type="button" className={`btn${tab === 'draw' ? ' green' : ''}`} aria-current={flow && tab === 'draw' ? 'page' : undefined} onClick={() => choose('draw')}>그리기</button>}
          <button type="button" className={`btn${tab === 'mine' ? ' green' : ''}`} aria-current={flow && tab === 'mine' ? 'page' : undefined} onClick={() => { choose('mine'); loadMine(); }}>
            내 차 {mine ? `(${mine.length})` : ''}
          </button>
        </div>

        {tab === 'draw' && drawn && (
          <div className="garage-body">
            <DrawnVehicleBuild request={drawn} onBack={backFromDrawn} actions={(model) => (
              <DrawnRideActions model={model} blob={drawn.blob} sideBlob={drawn.sideBlob} member={member} onCoins={(b) => engine?.coinsChanged?.(b)}
                onRide={(perf, savedId) => { if (engine?.rideDrawnVehicle?.(model, perf, savedId)) setDrawn(null); }} />
            )} />
          </div>
        )}

        {/* 그린 탈것을 보는 동안에도 판은 숨기기만 한다 (다시 그리기로 돌아오면 그림이 그대로) */}
        {tab === 'draw' && (
          <div className={`garage-body${drawn ? ' hidden' : ''}${!jobOn ? ' garage-draw' : ''}`}>
            {/* 판(넓은 화면: 왼쪽 · 앞+옆이면 두 장 나란히) | 보기 방향 · 도구 · 만들기(오른쪽). 폰은 한 줄 도구 + 판 + 버튼, 앞+옆은 탭 */}
            {!jobOn && (
              <div className="garage-draw-head">
            {jobBanner}
            {!aiAsk && (
              <div className="garage-target" role="radiogroup" aria-label="무엇을 그릴까요">
                <span className="garage-target-q">무엇을 그릴까요?</span>
                {TARGETS.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={target === t} className={`garage-target-btn${target === t ? ' sel' : ''}`} onClick={() => setTarget(t)}>
                    <b>{TARGET_LABEL[t]}</b><small>{TARGET_HINT[t]}</small>
                  </button>
                ))}
              </div>
            )}
            {!aiAsk && coach && (
              <div className="garage-coach" role="note" aria-label="그리기 안내">
                <ul>{DRAW_COACH.map((line) => <li key={line}>{line}</li>)}</ul>
                <button type="button" className="btn green" onClick={closeCoach}>알겠어요</button>
              </div>
            )}
              </div>
            )}
            {!jobOn && aiAsk && (
              <AiConfirm preview={aiAsk.url} sidePreview={aiAsk.sideUrl} cost={opts.ai?.costCoins ?? 0} seconds={opts.ai?.estimatedSeconds} coins={coins}
                onCancel={cancelAsk} onConfirm={confirmAi} />
            )}
            {!jobOn && (
              <div className={`garage-draw-boards${cells.length > 1 ? ' two' : ''}${aiAsk ? ' hidden' : ''}`}><div className="garage-draw-cells">
                {cells.map((sl) => {
                  const up = sl === 'side' ? sideUpload : upload;
                  const on = view !== 'both' || slot === sl;
                  return (
                    <div key={sl} className={`garage-draw-cell${on ? ' on' : ''}`} onPointerDown={() => { if (view === 'both') setSlot(sl); }}>
                      {up && (
                        <div className="drawn-upload">
                          <img src={up.url} alt="올린 그림" />
                          <button type="button" className="btn" onClick={() => (sl === 'side' ? setSideUpload(null) : setUpload(null))}>올린 그림 빼고 판에 그리기</button>
                        </div>
                      )}
                      <div className={up ? 'hidden' : 'garage-draw-pad'}>
                        <DrawCanvas onReady={sl === 'side' ? setSideBoard : setBoard} view={sl === 'side' ? 'side' : view === 'both' ? 'front' : view}
                          subject={target} label={target === 'ride' ? '탈것' : '자동차'} toolsTo={toolsEl} active={on && !up} />
                      </div>
                    </div>
                  );
                })}
              </div></div>
            )}
            {!jobOn && !aiAsk && (
              <div className="garage-draw-side">
                <p className="garage-target-now" aria-live="polite">지금 그리는 것: <b>{TARGET_LABEL[target]}</b></p>
                {views.length > 1 && (
                  <div className="vc-chips drawn-view" role="radiogroup" aria-label="어느 쪽에서 본 그림인가요">
                    <span className="drawn-view-q">어느 쪽에서 봤나요?</span>
                    {views.map((v) => (
                      <button key={v} type="button" role="radio" aria-checked={view === v} className={`vc-chip${view === v ? ' sel' : ''}`} onClick={() => setView(v)}>{VIEW_LABEL[v]}</button>
                    ))}
                  </div>
                )}
                {view === 'both' && (
                  <div className="vc-chips drawn-view" role="radiogroup" aria-label="지금 그리는 판">
                    {['front', 'side'].map((sl) => (
                      <button key={sl} type="button" role="radio" aria-checked={slot === sl} className={`vc-chip${slot === sl ? ' sel' : ''}`} onClick={() => setSlot(sl)}>
                        {SLOT_LABEL[sl]}{(sl === 'front' ? upload || (board && !board.isEmpty()) : sideUpload || (sideBoard && !sideBoard.isEmpty())) ? ' ✓' : ''}
                      </button>
                    ))}
                    <span className="vc-cap">앞에서 본 모양과 옆에서 본 모양을 합쳐 입체로 만들어요.</span>
                  </div>
                )}
                <div ref={setToolsEl} className="garage-draw-tools" />
                {small && (
                  <div className="draw-warn" role="alert">
                    <p>{SMALL_TEXT}</p>
                    <div>
                      <button type="button" className="btn" onClick={() => setSmall(false)}>다시 그리기</button>
                      <button type="button" className="btn green" onClick={() => make(true)}>그대로 생성</button>
                    </div>
                  </div>
                )}
                <div className="garage-actions">
                  <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={pickFile} aria-label="그림 파일 고르기" />
                  <button type="button" className="btn" onClick={() => fileRef.current?.click()}>📁 그림 올리기</button>
                  {target === 'car' && <button type="button" className="btn" disabled={aiOff || !supportsAiDrawing(view)} onClick={() => make()}>AI로 정교하게 만들기</button>}
                  {target === 'car' && !supportsAiDrawing(view) && <p className="garage-note">앞모습은 3D 자동차 만들기로 만들 수 있어요. AI 생성은 옆모습 또는 앞+옆을 선택해 주세요.</p>}
                  <button type="button" className="btn green big" onClick={buildDrawn}>{target === 'car' ? '3D 자동차 만들기' : '3D 탈것 만들기'}</button>
                </div>
                {target === 'car' && aiOff && <p className="garage-note" role="status">지금은 AI 제작 서버가 쉬고 있어요. 3D 자동차 만들기는 할 수 있어요.</p>}
                {note && <p className="garage-note">{note}</p>}
              </div>
            )}

            {jobOn && flow && (phase === 'uploading' || phase === 'working') && (
              <AiProgress phase={phase} job={job} note={note} cancelling={cancelling} onCancel={() => garageJob.cancel()} onClose={close} />
            )}
            {jobOn && flow && phase === 'working' && notice && <p className="garage-note" role="alert">{notice}</p>}
            {jobOn && flow && (phase === 'error' || phase === 'cancelled') && (
              <AiFailure job={job} note={jobNote} notice={notice} retryable={retryable} onRedraw={reset} onRetry={() => garageJob.retry()}
                onDrawn={drawnFromAi && (() => { reset(); drawnFromAi(); })} />
            )}
            {jobOn && flow && (phase === 'ready' || phase === 'saving' || phase === 'saved') && artifact?.previewUrl && (
              <AiResult job={job} localOriginal={lastAiUrl} phase={phase} note={note} onRemake={reset} onSave={keep} />
            )}

            {jobOn && !flow && (phase === 'uploading' || phase === 'working') && (
              <div className="garage-wait">
                <div className="garage-spin" aria-hidden="true" />
                <b>{phase === 'uploading' ? note : cancelling ? '취소하는 중… 지금 단계가 끝나면 멈춰요' : (JOB_LABEL[job?.status] || '만드는 중')}</b>
                <i className="garage-bar"><i style={{ width: `${Math.max(4, job?.progressPercent ?? 0)}%` }} /></i>
                <small>{job?.progressPercent ?? 0}% · 창을 닫아도 계속 만들어져요</small>
              </div>
            )}

            {jobOn && !flow && (phase === 'ready' || phase === 'saving' || phase === 'saved') && artifact?.previewUrl && (
              <div className="garage-done">
                <VehiclePreview url={artifact.previewUrl} />
                <p className="garage-size">
                  길이 {fmt(artifact.lengthM)}m · 폭 {fmt(artifact.widthM)}m · 높이 {fmt(artifact.heightM)}m
                </p>
              </div>
            )}

            {jobOn && !flow && phase === 'error' && (
              <div className="garage-fail" role="alert">
                <b>{jobNote}</b>
                {THIN_WIDTH_FAIL.test(jobNote) && <small>{THIN_WIDTH_HINT}</small>}
                {notice && <small>{notice}</small>}
              </div>
            )}
            {jobOn && !flow && phase === 'cancelled' && <div className="garage-fail"><b>{jobNote}</b></div>}
            {jobOn && !flow && phase === 'working' && notice && <p className="garage-note" role="alert">{notice}</p>}

            {jobOn && !flow && <div className="garage-actions">
              {phase === 'working' && <>
                <button type="button" className="btn" onClick={close}>창 닫기</button>
                <button type="button" className="btn" disabled={cancelling} onClick={() => garageJob.cancel()}>
                  {cancelling ? '취소하는 중…' : '생성 취소'}
                </button>
              </>}
              {phase === 'ready' && <>
                <button type="button" className="btn" onClick={reset}>다시 그리기</button>
                <button type="button" className="btn green big" onClick={keep}>내 차로 저장 (무료)</button>
              </>}
              {phase === 'saved' && <button type="button" className="btn green big" onClick={reset}>한 대 더 만들기</button>}
              {(phase === 'error' || phase === 'cancelled') && (
                <button type="button" className={`btn${retryable ? '' : ' green'}`} onClick={reset}>다시 그리기</button>
              )}
              {phase === 'error' && retryable && <button type="button" className="btn green" onClick={() => garageJob.retry()}>다시 시도</button>}
            </div>}
            {jobOn && !flow && note && !['idle', 'uploading', 'error', 'cancelled'].includes(phase) && <p className="garage-note">{note}</p>}
          </div>
        )}

        {tab === 'mine' && (
          <div className="garage-body">
            {jobBanner}
            {hint && <p className="garage-note" role="status">{hint}</p>}
            <GarageVehicleList engine={engine} cars={mine} member={member} onCarsChanged={loadMine} onDraw={() => choose('draw')} />
          </div>
        )}

        {tour && <ShowroomTutorial onClose={closeTour} />}
      </div>
    </div>
  );
}

const fmt = (v) => (v == null ? '?' : Number(v).toFixed(2));
