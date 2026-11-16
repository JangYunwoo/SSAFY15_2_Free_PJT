import BoatGarage from './BoatGarage.jsx';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ui, useUi } from '../game/ui.js';
import DrawCanvas from './DrawCanvas.jsx';
import DrawnVehicleBuild from './DrawnVehicleBuild.jsx';
import DrawnRideActions from './DrawnRideActions.jsx';
import GarageVehicleList from './GarageVehicleList.jsx';
import { ACCEPT, checkImageFile, readImage, UPLOAD_ERRORS } from '../vehicle/drawing3d/imageInput.js';
import { TARGET_VIEWS, viewFor } from './drawGuide.js';
import VehiclePreview from './VehiclePreview.jsx';
import { cancelJob, createJob, getJob, recoverJob, retryJob, saveJob, uploadImage } from '../api/generationApi.js';
import { sessionVersion } from '../api/v1.js';
import { npcOnboarding } from '../game/npcOnboarding.js';
import { createGarageJob } from '../game/garageJob.js';
import { draftSeatEditor, myVehicles, seatEditorOptions, vehicleCreationOptions } from '../api/vehicleApi.js';
import { pendingEdits, resultEditCandidate } from '../game/resultEdit.js';
import { resultSave } from '../vehicle/resultSave.js';
import { firstGarageTab, garageTabs } from '../vehicle/ownership.js';
import ShowroomTutorial from './ShowroomTutorial.jsx';
import { markTutorialSeen, shouldShowTutorial } from '../vehicle/showroomTutorial.js';
import { createCreationOptions, flowOn } from '../vehicle/creationFlow.js';
import { gaEvent } from '../lib/ga.js';
import { AiFailure, AiProgress, AiResult } from './AiGenerationView.jsx';
import GameInputConfirm from './GameInputConfirm.jsx';
import { AiModeBar, AiModePicker, AiPhotoSlot, AiPhotoTips } from './AiModePicker.jsx';
import { currentMode, isPhotoMode, isV2Mode, requestMode, v2On } from '../vehicle/generationModes.js';
import { singleFlight } from '../vehicle/singleFlight.js';
import { captureVehicleDrawings, submitVehicleDrawings, supportsAiDrawing } from '../vehicle/drawingInputs.js';
import { walletApi } from '../api/walletApi.js';
import '../styles/vehicleCreation.css';
import { useI18n } from '../i18n.js';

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
// AI 자동차 2단계 베타: 고른 만들기 방식 (창을 닫았다 열어도 · 다시 만들기에도 남는다). 계정이 바뀌면 지운다
let lastAiMode = null;
let modeAccount = accountKey(ui.get());
ui.subscribe(() => {
  const account = accountKey(ui.get());
  garageJob.setAccount(account);
  if (account !== modeAccount) { modeAccount = account; lastAiMode = null; }
});
// 저장하지 못한 결과 편집(1116 기능 2)도 다른 계정에 남기지 않는다
let editAccount = accountKey(ui.get());
ui.subscribe(() => { const account = accountKey(ui.get()); if (account !== editAccount) { editAccount = account; pendingEdits.clear(); } });
// 진입 화면 설정(새 화면 켜짐 · AI 비용 · 쓸 수 있는지). 창을 열 때마다 다시 묻고, 그동안은 지난 값을 보여 준다
const creationOptions = createCreationOptions(vehicleCreationOptions);
// 처음 그리기 탭을 열 때 한 번만 보여 주는 짧은 안내 (이 브라우저에 기록)
const COACH_KEY = 'seoulisland.garageDrawCoach.v1';
const coachSeen = () => { try { return localStorage.getItem(COACH_KEY) === 'done'; } catch { return true; } };
const markCoach = () => { try { localStorage.setItem(COACH_KEY, 'done'); } catch { /* 못 남겨도 이번 판은 닫힘 */ } };

const STEP_KEYS = { presign: 'garageUploadPresign', upload: 'garageUploading', finalize: 'garageUploadFinalize' };
// 옆모습 한 장으로는 폭을 알 수 없어 AI 가 차를 얇게 만들 때가 있다. 그림 탓이 아니므로
// 백엔드 검사의 너비 실패("너비가 너무 작습니다")에만 이 안내를 붙인다.
const THIN_WIDTH_FAIL = /너비가 너무 작/;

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
// 그릴 대상 고르기는 뺐다 (자동차 · 탈것 구분 없음): 늘 자동차 옆모습
const readPick = () => ({ target: 'car', view: viewFor('car', 'side') });
const savePick = (pick) => { try { localStorage.setItem(PICK_KEY, JSON.stringify(pick)); } catch { /* 저장 못 해도 이번 판은 그대로 */ } };

export default function GaragePanel({ engine }) {
  const { t, formatNumber } = useI18n();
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
  const fileRef = useRef(null);
  const [toolsEl, setToolsEl] = useState(null);   // 그리기 판 도구가 들어갈 오른쪽(폰: 위) 칸
  const [aiAsk, setAiAsk] = useState(null);       // AI 접수 전 확인 { drawings, url, sideUrl }
  const [tour, setTour] = useState(false);        // 자동차 매장 안내 (입장 시 그림판 우선 · 매장 안내 단추로 다시 보기)
  const opts = useSyncExternalStore(creationOptions.subscribe, creationOptions.get);
  const flow = flowOn(opts) === true && !garage?.phone; // 새 진입 화면 (feature flag)
  // AI 자동차 2단계 베타 (서버가 켜 준 사람만): 게임 디자인 / 실제 자동차. 아니면 예전 화면 그대로
  const v2 = v2On(opts, flow);
  const [chosenMode, setChosenModeState] = useState(() => lastAiMode);
  const setChosenMode = (m) => { lastAiMode = m; setChosenModeState(m); };
  const aiMode = currentMode(chosenMode, phase !== 'idle' ? job : null, v2, opts.ai?.v2?.modes);
  const photo = v2 && isPhotoMode(aiMode);
  const showroom = !!garage?.showroom; // 매장 입장·직원 대화로 연 차고 — 그림판 직행과 매장 안내 다시 보기를 제공한다.
  const note = hint || jobNote;
  const viewLabel = (id) => t(`garageView${id[0].toUpperCase()}${id.slice(1)}`);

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
    setChosenModeState(lastAiMode); // 계정이 바뀌었으면 이전 계정이 고른 방식은 지워져 있다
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

  // 저장 전 편집 (1116 기능 2): 플래그 · 착석 편집 대상 · AI v2 결과일 때 서버에 이 작업을 편집해도 되는지 묻는다.
  // 하나라도 아니면(꺼짐 · 403/404/400 · 오류) 예전 결과 화면
  const [draftEdit, setDraftEdit] = useState(null);
  const keeping = useRef(false); // 저장 단추 중복 클릭 막기 (훅은 아래 if (!open) return 보다 위)
  const readyJobId = phase === 'ready' && job?.artifact?.previewUrl ? job.jobId : null;
  useEffect(() => {
    if (!open || !readyJobId) return undefined;
    let live = true;
    (async () => {
      try {
        const options = await seatEditorOptions();
        if (!live || !resultEditCandidate(options, job)) return;
        const draft = await draftSeatEditor(readyJobId);
        if (live && draft?.jobId === readyJobId) setDraftEdit({ jobId: readyJobId, draft });
      } catch { /* 편집 없이 예전 결과 화면 */ }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, readyJobId]);
  const resultEdit = draftEdit && draftEdit.jobId === job?.jobId ? { draft: draftEdit.draft, look: engine?.seatPreviewLook } : null;

  // 작업이 끝나 비워지면(다시 그리기 · 저장 뒤 한 대 더) 다음 작업 전까지 그림판으로
  useEffect(() => { if (phase === 'idle') setShowJob(false); }, [phase]);
  // 되찾은 작업(새로고침 · 재로그인)이 베타 모드면 그 모드로 이어 간다 — 다시 만들기도 같은 모드
  const jobMode = job?.mode;
  useEffect(() => {
    if (v2 && isV2Mode(jobMode) && jobMode !== lastAiMode) setChosenMode(jobMode);
  }, [v2, jobMode]); // eslint-disable-line react-hooks/exhaustive-deps -- 작업 모드가 바뀔 때만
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
  const aiOff = flow && opts.status === 'ready' && !opts.ai.available && !v2;

  async function make(anyway = false) {
    if (!supportsAiDrawing(view)) { setHint(t('garageAiViewRequired')); return; }
    let drawings;
    try { drawings = await captureVehicleDrawings(view, { board, upload, sideBoard, sideUpload, photoOnly: photo }); }
    catch (error) { setHint(error.message); if (error.slot) setSlot(error.slot); return; }
    const smallDrawing = drawings.find(d => d.tooSmall);
    if (!anyway && smallDrawing) { setSlot(smallDrawing.slot); setSmall(true); setHint(''); return; }
    setSmall(false); setHint('');
    if (flow) { // 새 화면: 비용 · 예상 시간 · 환불 규칙을 보여 주고 한 번 더 확인
      setAiAsk({ drawings, url: URL.createObjectURL(drawings[0].blob),
        sideUrl: drawings[1] ? URL.createObjectURL(drawings[1].blob) : null, mode: requestMode(aiMode, v2) });
      return;
    }
    await submitAi(drawings);
  }
  // mode: 베타 만들기 방식. 베타 화면이 아니면 undefined -> 요청에 넣지 않는다 (서버 LEGACY)
  const submitAi = submitOnce(async (drawings, mode, sameSubjectConfirmed) => {
    if (garageJob.get().phase !== 'idle') { setShowJob(true); return; } // 이미 보낸 작업이 있음 → 그 작업 화면을 보여 줌
    const account = accountKey(ui.get()), epoch = sessionVersion();
    setShowJob(true); // 만들기를 누른 뒤에만 5단계 진행 화면
    const g = garageJob.begin(t(STEP_KEYS.presign));
    try {
      lastAiSource = drawings[0].blob;
      lastAiSideSource = drawings[1]?.blob ?? null;
      lastAiView = drawings.length === 2 ? 'both' : 'side';
      const created = await submitVehicleDrawings(drawings, {
        upload: uploadImage, create: (inputs) => createJob(inputs, undefined, mode, sameSubjectConfirmed),
        isCurrent: () => accountKey(ui.get()) === account && sessionVersion() === epoch,
        onStep: (drawing, step) => garageJob.uploadNote(g, `${drawings.length > 1 ? viewLabel(drawing.slot) + ' · ' : ''}${t(STEP_KEYS[step] || 'garageUploading')}`),
      });
      engine?.coinsChanged?.(created?.coinBalance); // 접수 때 빠진 냥을 바로 보여 줌
      garageJob.start(g, created);
    } catch (e) {
      garageJob.fail(g, e?.code === 'INSUFFICIENT_COIN' ? t('garageInsufficientCoin') : e?.code==='GENERATION_WORKER_UNAVAILABLE' ? e.message : t('garageGenericError'));
    }
  });
  function confirmAi(selectedDrawings, sameSubjectConfirmed) {
    const ask = aiAsk && { ...aiAsk, drawings: Array.isArray(selectedDrawings) ? selectedDrawings : aiAsk.drawings };
    if (!ask) return;
    if (lastAiUrl) URL.revokeObjectURL(lastAiUrl);
    // 확인창의 URL은 effect가 회수한다. 결과 비교용은 수명을 따로 둔다.
    lastAiUrl = URL.createObjectURL(ask.drawings[0].blob);
    setAiAsk(null);
    submitAi(ask.drawings, ask.mode, sameSubjectConfirmed);
  }
  // 만들기 방식 고르기 · 바꾸기 (베타). 실제 자동차는 사진 한 장(옆) 또는 앞+옆만 — 앞모습 한 장은 AI 로 못 만든다
  function pickMode(m) {
    setChosenMode(m); setHint(''); setSmall(false);
    if (isPhotoMode(m) && !supportsAiDrawing(view)) setView('side');
  }
  function changeMode() { setAiAsk(null); setHint(''); setSmall(false); setChosenMode(null); }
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
      if (!f || !sd) { setHint(t('garageBothViewsRequired')); setSlot(f ? 'side' : 'front'); return; }
      setHint(''); setSmall(false);
      setDrawn({ id: ++drawnSeq, load: f.load, loadSide: sd.load, blob: f.blob, sideBlob: sd.blob, ...what });
      return;
    }
    if (upload) { const image = upload.image; setDrawn({ id: ++drawnSeq, load: async () => image, blob: upload.blob, ...what }); return; }
    if (!board || board.isEmpty()) { setHint(t('garageDrawingRequired')); return; }
    setHint(''); setSmall(false);
    const blob = await board.toBlob();
    setDrawn({ id: ++drawnSeq, load: blobImage(blob), blob, ...what });
  }

  // 그린 탈것에서 돌아가기: 판(그림)은 그대로. AI 실패에서 넘어왔으면 그 작업 화면도 닫음
  const backFromDrawn = () => { if (drawn?.reason === 'ai-failed') reset(); setDrawn(null); };

  // wheels: 새 화면 결과에서 고른 바퀴 방식 (auto 면 따로 저장하지 않음 · 섬 · 다른 주민 · 레이스가 같은 바퀴)
  // edits: 결과 화면에서 고친 착석 · 외형 (없으면 null). 차 저장 → 바퀴 → 편집 순서. 편집만 실패하면 차는 저장된 채 안내
  async function keep(wheels = 'auto', edits = null) {
    const jobId = job?.jobId;
    if (!jobId || keeping.current) return;
    keeping.current = true;
    setHint('');
    garageJob.markSaving();
    try {
      // 예전 화면은 onClick 이벤트가 들어오므로 바퀴는 문자열만
      const result = await resultSave.save(jobId, { wheels: typeof wheels === 'string' ? wheels : 'auto', edits });
      const saved = result.saved;
      if (result.wheelFailed) setHint(t('garageWheelSaveFailed'));
      if (result.edits === 'failed') setHint(t('garageEditSaveFailed'));
      garageJob.markSaved(saved.chargedCoins > 0 ? t('garageSavedPaid', { cost: formatNumber(saved.chargedCoins) }) : t('garageSavedFree'));
      engine?.coinsChanged?.(saved.coinBalance);
      void npcOnboarding.refresh();
      await loadMine();
      await engine?.refreshMyCar?.();
      setTab('mine');
    } catch (e) {
      garageJob.saveFailed(e?.code === 'INSUFFICIENT_COIN' ? t('garageInsufficientCoin') : t('garageSaveFailed'));
    } finally { keeping.current = false; }
  }

  const artifact = job?.artifact;
  // 그리기 판이 보이는 동안은 창 높이를 고정하고 판이 남은 칸에 맞춰 줄어든다 (창 안 스크롤 없음)
  const jobOn = showJob && phase !== 'idle'; // AI 진행 · 결과 화면 (그 밖에는 그림판)
  const drawFit = tab === 'draw' && !drawn && !jobOn;
  const cells = view === 'both' ? ['front', 'side'] : ['front'];
  const tabs = garageTabs();
  const views = photo ? TARGET_VIEWS[target].filter(supportsAiDrawing) : TARGET_VIEWS[target];
  // 베타: 방식을 아직 안 골랐으면 카드 두 장만 (판은 숨기기만 해서 그림이 남는다)
  const picking = v2 && !aiMode && !jobOn;
  const pickPhoto = (sl) => { if (view === 'both') setSlot(sl); fileRef.current?.click(); };
  const jobBanner = phase !== 'idle' && !jobOn && (
    <p className="garage-note garage-job-banner" role="status">
      {phase === 'ready' || phase === 'saved' ? t('garageAiReady') : phase === 'error' || phase === 'cancelled' ? t('garageAiFailed') : t('garageAiWorking')}
      {' '}<button type="button" className="btn" onClick={() => { setTab('draw'); setShowJob(true); }}>{t('garageViewJob')}</button>
    </p>
  );

  return (
    <div id="garage" className="panel-back" role="dialog" aria-label={t('garageTitle')}>
      <div className={`panel garage${drawFit ? ' draw-fit' : ''}${flow ? ' vce-on' : ''}`}>
        <div className="shop-head">
          <h2>🚗 {t('garageTitle')}</h2>
          <span className="pill shop-coins"><span className="coin" /><b>{formatNumber(coins)}</b> {t('currencyNyang')}</span>
          {showroom && <button type="button" className="btn vct-open" onClick={() => setTour(true)}>❔ {t('garageShowroomGuide')}</button>}
          {engine.canTrade('car') && <button type="button" className="btn" onClick={() => { close(); engine.openMarket(); }}>{t('garageCarMarket')}</button>}
          <button type="button" className="btn shop-x" onClick={close}>{t('close')}</button>
        </div>

        <div className={`garage-tabs${flow ? ' vce-tabs' : ''}`}>
          {tabs.includes('draw') && <button type="button" className={`btn${tab === 'draw' ? ' green' : ''}`} aria-current={flow && tab === 'draw' ? 'page' : undefined} onClick={() => choose('draw')}>{t('garageDraw')}</button>}
          <button type="button" className={`btn${tab === 'mine' ? ' green' : ''}`} aria-current={flow && tab === 'mine' ? 'page' : undefined} onClick={() => { choose('mine'); loadMine(); }}>
            {t('garageMyCars')} {mine ? `(${mine.length})` : ''}
          </button>
          {tabs.includes('boats') && <button type="button" className={`btn${tab === 'boats' ? ' green' : ''}`} aria-current={flow && tab === 'boats' ? 'page' : undefined} onClick={() => choose('boats')}>⛵ 보트</button>}
        </div>

        {tab === 'boats' && <BoatGarage engine={engine} member={member} onCoins={(b) => engine?.coinsChanged?.(b)} />}

        {tab === 'draw' && drawn && (
          <div className="garage-body">
            <DrawnVehicleBuild request={drawn} symmetric onBack={backFromDrawn} actions={(model) => (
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
            {picking && <AiModePicker modes={opts.ai.v2.modes} availability={opts.ai.modeAvailability} onPick={pickMode} />}
            {v2 && aiMode && !aiAsk && <AiModeBar mode={aiMode} onChange={changeMode} />}
            {!aiAsk && !picking && !photo && coach && (
              <div className="garage-coach" role="note" aria-label={t('garageDrawGuide')}>
                <p className="garage-coach-line">{t('garageDrawCoach')}</p>
                <button type="button" className="btn green" onClick={closeCoach}>{t('garageGotIt')}</button>
              </div>
            )}
              </div>
            )}
            {!jobOn && aiAsk && (
              <GameInputConfirm ask={aiAsk} cost={opts.ai?.costCoins ?? 0} seconds={opts.ai?.estimatedSeconds} coins={coins}
                generationAvailable={opts.ai?.modeAvailability?.[aiAsk.mode ?? 'LEGACY']===true} unavailableReason={opts.ai?.unavailableReason}
                onRefreshAvailability={()=>creationOptions.refresh(accountKey(ui.get()))}
                onCancel={cancelAsk} onConfirm={confirmAi} />
            )}
            {!jobOn && (
              <div className={`garage-draw-boards${cells.length > 1 ? ' two' : ''}${aiAsk || picking ? ' hidden' : ''}`}><div className="garage-draw-cells">
                {cells.map((sl) => {
                  const up = sl === 'side' ? sideUpload : upload;
                  const on = view !== 'both' || slot === sl;
                  return (
                    <div key={sl} className={`garage-draw-cell${on ? ' on' : ''}`} onPointerDown={() => { if (view === 'both') setSlot(sl); }}>
                      {up && (
                        <div className="drawn-upload">
                          <img src={up.url} alt={t('garageUploadedDrawing')} />
                          <button type="button" className="btn" onClick={() => (sl === 'side' ? setSideUpload(null) : setUpload(null))}>{t('garageRemoveUpload')}</button>
                        </div>
                      )}
                      {photo && !up && <AiPhotoSlot side={sl === 'side'} onPick={() => pickPhoto(sl)} />}
                      {/* 실제 자동차(사진) 모드는 그림판을 보여 주지 않는다 (숨기기만 해서 게임 디자인으로 돌아오면 그림이 그대로) */}
                      <div className={up || photo ? 'hidden' : 'garage-draw-pad'}>
                        <DrawCanvas onReady={sl === 'side' ? setSideBoard : setBoard} view={sl === 'side' ? 'side' : view === 'both' ? 'front' : view}
                          subject={target} label={target === 'ride' ? t('garageVehicle') : t('garageCar')} toolsTo={toolsEl} active={on && !up && !photo} />
                      </div>
                    </div>
                  );
                })}
              </div></div>
            )}
            {!jobOn && !aiAsk && (
              <div className={`garage-draw-side${picking ? ' hidden' : ''}`}>
                {views.length > 1 && (
                  <div className="vc-chips drawn-view" role="radiogroup" aria-label={t('garageWhichView')}>
                    <span className="drawn-view-q">{t('garageWhichView')}</span>
                    {views.map((v) => (
                      <button key={v} type="button" role="radio" aria-checked={view === v} className={`vc-chip${view === v ? ' sel' : ''}`} onClick={() => setView(v)}>{viewLabel(v)}</button>
                    ))}
                  </div>
                )}
                {view === 'both' && (
                  <div className="vc-chips drawn-view" role="radiogroup" aria-label={t('garageCurrentCanvas')}>
                    {['front', 'side'].map((sl) => (
                      <button key={sl} type="button" role="radio" aria-checked={slot === sl} className={`vc-chip${slot === sl ? ' sel' : ''}`} onClick={() => setSlot(sl)}>
                        {viewLabel(sl)}{(sl === 'front' ? upload || (!photo && board && !board.isEmpty()) : sideUpload || (!photo && sideBoard && !sideBoard.isEmpty())) ? ' ✓' : ''}
                      </button>
                    ))}
                    <span className="vc-cap">{t('garageBothViewsHelp')}</span>
                  </div>
                )}
                <div ref={setToolsEl} className={`garage-draw-tools${photo ? ' hidden' : ''}`} />
                {photo && <AiPhotoTips />}
                {small && (
                  <div className="draw-warn" role="alert">
                    <p>{t('garageSmallDrawing')}</p>
                    <div>
                      <button type="button" className="btn" onClick={() => setSmall(false)}>{t('drawnDrawAgain')}</button>
                      <button type="button" className="btn green" onClick={() => make(true)}>{t('garageCreateAnyway')}</button>
                    </div>
                  </div>
                )}
                <div className="garage-actions">
                  <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={pickFile} aria-label={t('garageChooseFile')} />
                  <button type="button" className="btn" onClick={() => fileRef.current?.click()}>{photo ? `📷 ${t('aiModePhotoUpload')}` : `📁 ${t('garageUploadDrawing')}`}</button>
                  {target === 'car' && <button type="button" className="btn" disabled={aiOff || !supportsAiDrawing(view)} onClick={() => make()}>{t('garageCreateWithAi')}</button>}
                  {target === 'car' && !supportsAiDrawing(view) && <p className="garage-note">{t('garageAiViewRequired')}</p>}
                  {!photo && <button type="button" className="btn green big" onClick={buildDrawn}>{target === 'car' ? t('garageCreate3dCar') : t('garageCreate3dVehicle')}</button>}
                </div>
                {target === 'car' && aiOff && <p className="garage-note" role="status">{t('garageAiUnavailable')}</p>}
                {note && <p className="garage-note">{note}</p>}
              </div>
            )}

            {jobOn && flow && (phase === 'uploading' || phase === 'working') && (
              <AiProgress phase={phase} job={job} note={note} mode={v2 ? aiMode : null} cancelling={cancelling} onCancel={() => garageJob.cancel()} onClose={close} />
            )}
            {jobOn && flow && phase === 'working' && notice && <p className="garage-note" role="alert">{notice}</p>}
            {jobOn && flow && (phase === 'error' || phase === 'cancelled') && (
              <AiFailure job={job} note={jobNote} notice={notice} retryable={retryable} mode={v2 ? aiMode : null} onRedraw={reset} onRetry={() => garageJob.retry()}
                onDrawn={drawnFromAi && (() => { reset(); drawnFromAi(); })} />
            )}
            {jobOn && flow && (phase === 'ready' || phase === 'saving' || phase === 'saved') && artifact?.previewUrl && (
              <AiResult job={job} localOriginal={lastAiUrl} phase={phase} note={note} onRemake={reset} onSave={keep} edit={resultEdit} />
            )}

            {jobOn && !flow && (phase === 'uploading' || phase === 'working') && (
              <div className="garage-wait">
                <div className="garage-spin" aria-hidden="true" />
                <b>{phase === 'uploading' ? note : cancelling ? t('garageCancellingAfterStep') : t(`garageJob${job?.status || 'Working'}`)}</b>
                <i className="garage-bar"><i style={{ width: `${Math.max(4, job?.progressPercent ?? 0)}%` }} /></i>
                <small>{t('garageProgressBackground', { percent: job?.progressPercent ?? 0 })}</small>
              </div>
            )}

            {jobOn && !flow && (phase === 'ready' || phase === 'saving' || phase === 'saved') && artifact?.previewUrl && (
              <div className="garage-done">
                <VehiclePreview url={artifact.previewUrl} />
                <p className="garage-size">
                  {t('drawnDimensions', { body: '', length: fmt(artifact.lengthM), width: fmt(artifact.widthM), height: fmt(artifact.heightM) })}
                </p>
              </div>
            )}

            {jobOn && !flow && phase === 'error' && (
              <div className="garage-fail" role="alert">
                <b>{jobNote}</b>
                {THIN_WIDTH_FAIL.test(jobNote) && <small>{t('garageThinWidth')}</small>}
                {notice && <small>{notice}</small>}
              </div>
            )}
            {jobOn && !flow && phase === 'cancelled' && <div className="garage-fail"><b>{jobNote}</b></div>}
            {jobOn && !flow && phase === 'working' && notice && <p className="garage-note" role="alert">{notice}</p>}

            {jobOn && !flow && <div className="garage-actions">
              {phase === 'working' && <>
                <button type="button" className="btn" onClick={close}>{t('garageCloseWindow')}</button>
                <button type="button" className="btn" disabled={cancelling} onClick={() => garageJob.cancel()}>
                  {cancelling ? t('garageCancelling') : t('garageCancelGeneration')}
                </button>
              </>}
              {phase === 'ready' && <>
                <button type="button" className="btn" onClick={reset}>{t('drawnDrawAgain')}</button>
                <button type="button" className="btn green big" onClick={keep}>{t('garageSaveFree')}</button>
              </>}
              {phase === 'saved' && <button type="button" className="btn green big" onClick={reset}>{t('garageCreateAnother')}</button>}
              {(phase === 'error' || phase === 'cancelled') && (
                <button type="button" className={`btn${retryable ? '' : ' green'}`} onClick={reset}>{t('drawnDrawAgain')}</button>
              )}
              {phase === 'error' && retryable && <button type="button" className="btn green" onClick={() => garageJob.retry()}>{t('garageRetry')}</button>}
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
