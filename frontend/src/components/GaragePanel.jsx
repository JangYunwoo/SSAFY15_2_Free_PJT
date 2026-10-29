import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ui, useUi } from '../game/ui.js';
import DrawCanvas from './DrawCanvas.jsx';
import DrawnVehicleBuild from './DrawnVehicleBuild.jsx';
import DrawnRideActions from './DrawnRideActions.jsx';
import VehicleModelShop from './VehicleModelShop.jsx';
import DrawnVehicleList from './DrawnVehicleList.jsx';
import { ACCEPT, checkImageFile, readImage, UPLOAD_ERRORS } from '../vehicle/drawing3d/imageInput.js';
import { SLOT_LABEL, SMALL_TEXT, VIEW_LABEL } from './drawGuide.js';
import VehiclePreview from './VehiclePreview.jsx';
import VehicleCustomizationPanel from './vehicleCustomization/VehicleCustomizationPanel.jsx';
import VehiclePaintEditor from './VehiclePaintEditor.jsx';
import { cancelJob, createJob, getJob, recoverJob, retryJob, saveJob, uploadImage, JOB_LABEL } from '../api/generationApi.js';
import { npcOnboarding } from '../game/npcOnboarding.js';
import { createGarageJob } from '../game/garageJob.js';
import { deleteVehicle, myVehicles, saveAppearance, vehicleCreationOptions } from '../api/vehicleApi.js';
import { canDeleteVehicle, deleteConfirmText, firstGarageTab, garageTabs, gradeSummary } from '../vehicle/ownership.js';
import { GRADES } from '../game/vehicleModels.js';
import VehicleCreationEntry from './VehicleCreationEntry.jsx';
import ShowroomTutorial from './ShowroomTutorial.jsx';
import { markTutorialSeen, shouldShowTutorial } from '../vehicle/showroomTutorial.js';
import { createCreationOptions, entryTab, flowOn, MODE, MODE_TAB } from '../vehicle/creationFlow.js';
import { gaEvent } from '../lib/ga.js';
import { AiConfirm, AiFailure, AiProgress, AiResult } from './AiGenerationView.jsx';
import { singleFlight } from '../vehicle/singleFlight.js';
import { walletApi } from '../api/walletApi.js';
import '../styles/vehicleCreation.css';
import { market } from '../game/market.js';
import { rewardVehicleName, rewardVehicleThumbnail } from '../game/racingF1.js';

// ============================================================
//  🚗 내 차 만들기 (MVP 3)
//  그리기 → 올리기 → AI 생성 → 돌려 보기 → 저장(무료) → 섬에서 타기
//  - 저장하기 전까지는 전부 공짜. 마음에 안 들면 다시 그리면 됨
//  - 생성이 오래 걸려서 진행률을 보여 주고, 창을 닫아도 작업은 서버에서 계속 돎
//  - 다시 열면(새로고침·재로그인 뒤에도) 서버에서 내 작업을 찾아 이어서 보여 줌
//  그린 탈것: 그리기·올리기 → 배경 지우기·실루엣 → 두께 있는 3D 몸통 (브라우저에서 바로, 서버·냥 없음)
//  - 어떤 그림이든 탈것이 된다. 윤곽을 못 찾거나 AI 생성이 실패하면 기본 3D 실루엣으로 이어 감
// ============================================================

// 작업 상태는 창이 닫혀도 살아 있어야 하므로 컴포넌트 밖에 하나만 둔다.
// 회원이 바뀌거나 로그아웃하면 이전 회원 작업을 바로 지운다 (손님은 서버에 묻지 않는다).
const garageJob = createGarageJob({ recover: recoverJob, getJob, cancel: cancelJob, retry: retryJob });
const accountKey = (s) => (s.account?.authenticated ? s.account.id : null);
garageJob.setAccount(accountKey(ui.get()));
ui.subscribe(() => garageJob.setAccount(accountKey(ui.get())));
// 진입 화면 설정(새 화면 켜짐 · AI 비용 · 쓸 수 있는지). 창을 열 때마다 다시 묻고, 그동안은 지난 값을 보여 준다
const creationOptions = createCreationOptions(vehicleCreationOptions);
// 진행 중이거나 끝난 AI 작업이 있으면 진입 화면 대신 그 작업을 바로 보여 준다 (예전 차고와 같게)
const RESUME_PHASES = new Set(['uploading', 'working', 'ready', 'saving', 'error', 'cancelled']);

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
let lastAiUrl = null; // 같은 그림의 미리보기 주소 (새 화면: 결과와 비교 · 서버 주소가 없을 때)
// AI 접수는 한 번에 하나: 빨리 두 번 눌러도 그림 올리기 · 생성 접수(냥 차감)가 두 번 가지 않게
const submitOnce = singleFlight();
let drawnSeq = 0;
const blobImage = (blob) => async () => { const r = await readImage(blob); if (!r.ok) throw new Error(r.code); return r.image; };
// 그린 탈것을 어느 쪽에서 본 그림인지 (앞모습 · 옆모습 = 부풀린 몸, 앞+옆 = 두 장을 합친 몸). 다음 방문에도 남김 (실패해도 기본값: 앞모습)
//  (자동차 차체에 그림 색 입히기는 2026-10-24 피드백으로 뺐다 — 저장된 것은 불러오기만 됨)
const PICK_KEY = 'drawn:pick:v1';
const readPick = () => { try { const v = JSON.parse(localStorage.getItem(PICK_KEY))?.view; return { view: v === 'side' || v === 'both' ? v : 'front' }; } catch { return { view: 'front' }; } };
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
  const [counts, setCounts] = useState(null);     // 등급별 보유 대수 (차 + 그린 탈것 · 서버 값)
  const [listKey, setListKey] = useState(0);      // 차를 지우면 그린 탈것 목록(등급 대수)도 다시 받는다
  const [painting, setPainting] = useState(null); // 색을 바꾸는 중인 내 차 (목록 항목)
  const [upload, setUpload] = useState(null);     // 올린 그림 { blob, url, image } (판 대신 씀) · 앞+옆이면 앞모습
  const [sideBoard, setSideBoard] = useState(null);   // 앞+옆: 옆모습 판
  const [sideUpload, setSideUpload] = useState(null); // 앞+옆: 옆모습 올린 그림
  const [slot, setSlot] = useState('front');          // 앞+옆: 지금 그리는 판
  const [drawn, setDrawn] = useState(null);       // 그린 탈것 만들기 요청 { id, load, reason, view }
  const [{ view }, setPickState] = useState(readPick);  // { view: 'front' | 'side' }
  const setView = (v) => { setPickState({ view: v }); savePick({ view: v }); };
  const fileRef = useRef(null);
  const [toolsEl, setToolsEl] = useState(null);   // 그리기 판 도구가 들어갈 오른쪽(폰: 위) 칸
  const [aiAsk, setAiAsk] = useState(null);       // 새 화면: AI 로 보내기 전 확인 { blob, url }
  const [tour, setTour] = useState(false);        // 자동차 매장 안내 (입장 시 그림판 우선 · 매장 안내 단추로 다시 보기)
  const opts = useSyncExternalStore(creationOptions.subscribe, creationOptions.get);
  const flow = flowOn(opts) === true && !garage?.phone; // 새 진입 화면 (feature flag)
  const dealer = !!garage?.dealer; // 자동차 매장 안에서만 새 차 제작 탭을 연다.
  const showroom = !!garage?.showroom; // 매장 입장·직원 대화로 연 차고 — 그림판 직행과 매장 안내 다시 보기를 제공한다.
  const customDirty = useRef(false); // 꾸미기 탭에 저장 안 한 편집이 있음
  const resume = useRef(false);  // 이번에 연 뒤 아직 사용자가 탭을 고르지 않음 → 작업이 있으면 그리기 탭으로
  const note = hint || jobNote;

  const open = !!garage;

  const loadMine = useCallback(async () => {
    try { const list = await myVehicles(); setMine(list); return list; } catch { setMine([]); return []; }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const first = entryTab(firstGarageTab(garage.tab, { dealer: !!garage.dealer }), creationOptions.get(), { phone: !garage.dealer, direct: !!garage.directDraw });
    setTab(first);
    resume.current = true;
    creationOptions.refresh(accountKey(ui.get()));
    if (first === 'home') gaEvent('vehicle_creation_opened', {});
    setAiAsk(null);
    setPainting(null);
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

  // 설정을 받아 보니 새 화면이 꺼져 있으면(또는 못 받으면) 예전처럼 그리기 탭으로
  useEffect(() => {
    if (open && tab === 'home' && flowOn(opts) === false) setTab('draw');
  }, [open, tab, opts]);
  useEffect(() => {
    if (open && (tab === 'home' || tab === 'mine') && resume.current && RESUME_PHASES.has(phase)) { resume.current = false; setTab('draw'); }
  }, [open, tab, phase]);

  // 판에 획이 바뀌면 새 board 가 오므로 이전 크기 경고는 거둔다
  // (아래 early return 보다 위에 있어야 열고 닫을 때 훅 개수가 바뀌지 않는다)
  useEffect(() => { setSmall(false); }, [board]);

  // AI 생성이 실패하면 오류로 끝내지 않고 같은 그림으로 3D 실루엣 탈것을 바로 만든다
  // (새로고침 뒤 되찾은 실패 작업은 그림이 없으니 원래 오류 화면 + 다시 그리기)
  useEffect(() => {
    if (flow || phase !== 'error' || !lastAiSource) return; // 새 화면은 실패 · 환불을 먼저 보여 주고 "바로 탈것 만들기"를 고르게 함
    const src = lastAiSource;
    lastAiSource = null;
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

  // 매장 입장은 그림판을 먼저 보여 주고, 그 밖의 showroom 진입만 최초 안내를 자동으로 보여 준다.
  useEffect(() => {
    if (open && !garage?.directDraw && shouldShowTutorial({ showroom })) setTour(true);
    if (!open) setTour(false);
  }, [open, showroom, garage?.directDraw]);

  if (!open) return null;

  const closeTour = () => { markTutorialSeen(); setTour(false); };

  // 창 닫기: 화면과 지켜보기만 닫는다. 서버 작업은 계속 돈다 (서버 취소는 "생성 취소" 만)
  // 꾸미기에 저장 안 한 편집이 있으면 닫기 · 다른 탭 전에 묻는다 (사본은 이 탭에 남아 다음에 이어 고칠 수 있음)
  const leaveOk = () => !customDirty.current || typeof window === 'undefined'
    || window.confirm('저장 안 한 꾸미기가 있어요. 그래도 나갈까요? (이 탭에 사본이 남아서 다음에 이어 고칠 수 있어요)');
  const close = () => { if (!leaveOk()) return; customDirty.current = false; garageJob.detach(); engine?.closeGarage(); };
  // Esc 는 섬(engine)이 창을 닫는다. 저장 안 한 편집이 있으면 여기서 먼저 받아 물어본다
  const escape = (e) => { if (e.key === 'Escape' && customDirty.current) { e.preventDefault(); close(); } };

  const reset = () => { setHint(''); garageJob.dismiss(); };

  // 사용자가 탭을 직접 고르면 작업 이어 보기로 끌고 가지 않는다
  const choose = (t) => {
    if (tab === 'custom' && t !== 'custom' && !leaveOk()) return;
    if (t !== 'custom') customDirty.current = false;
    resume.current = false; setTab(t);
  };
  // 진입 화면에서 방식 고르기: AI 는 옆모습 그림이 있어야 AI 단추가 보여서 옆모습으로 맞춘다
  function pickMode(m) {
    gaEvent('vehicle_creation_mode_selected', { mode: m });
    if (m === MODE.AI) setView('side');
    if (m === MODE.CUSTOMIZE) loadMine();
    choose(MODE_TAB[m]);
  }
  const aiOff = flow && opts.status === 'ready' && !opts.ai.available;

  async function make(anyway = false) {
    if (!upload && (!board || board.isEmpty())) { setHint('먼저 자동차를 그려 주세요.'); return; }
    if (!upload && !anyway && board.measure?.().tooSmall) { setSmall(true); setHint(''); return; }
    setSmall(false); setHint('');
    if (flow) { // 새 화면: 비용 · 예상 시간 · 환불 규칙을 보여 주고 한 번 더 확인
      const blob = upload?.blob ?? await board.toBlob();
      setAiAsk({ blob, url: URL.createObjectURL(blob) });
      return;
    }
    await submitAi(upload?.blob ?? await board.toBlob());
  }
  const submitAi = submitOnce(async (blob) => {
    if (garageJob.get().phase !== 'idle') return; // 이미 보낸 작업이 있음
    const g = garageJob.begin(STEP_LABEL.presign);
    try {
      lastAiSource = blob;
      const file = await uploadImage(blob, (step) => garageJob.uploadNote(g, STEP_LABEL[step] || ''));
      const created = await createJob(file.fileId);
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
    lastAiUrl = ask.url;
    setAiAsk(null);
    submitAi(ask.blob);
  }
  function cancelAsk() { if (aiAsk?.url) URL.revokeObjectURL(aiAsk.url); setAiAsk(null); }
  // 새 화면 실패: 같은 그림으로 브라우저에서 바로 3D 탈것 (냥 없음)
  const drawnFromAi = lastAiSource ? () => { const src = lastAiSource; setDrawn({ id: ++drawnSeq, load: blobImage(src), blob: src, reason: 'ai-failed' }); } : null;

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
    const what = { view };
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
        catch { setHint('차는 저장했지만 바퀴 방식을 저장하지 못했어요. 내 차 > 색 바꾸기에서 다시 골라 주세요.'); }
      }
      garageJob.markSaved(saved.chargedCoins > 0 ? `${saved.chargedCoins} 냥을 내고 내 차가 됐어요!` : '내 차가 됐어요! V 로 불러서 E 로 타 보세요.');
      engine?.coinsChanged?.(saved.coinBalance);
      void npcOnboarding.refresh();
      const list = await loadMine();
      await engine?.refreshMyCar?.();
      setTab('mine');
      // AI 결과도 바로 확정으로 끝내지 않고 꾸미기(색 바꾸기)로 이어 간다
      const made = list.find((v) => v.assetId === saved.assetId);
      if (made) setPainting(made);
    } catch (e) {
      garageJob.saveFailed(e?.code === 'INSUFFICIENT_COIN' ? '냥이 모자라요. 미니게임으로 냥을 모아 보세요.' : (e?.message || '저장하지 못했어요'));
    }
  }

  // 내 차 지우기 (환불 없음 · 기본 차는 버튼 없음). 타던 차면 섬의 차도 기본 차로 바꾼다
  async function removeCar(v, name) {
    if (!window.confirm(deleteConfirmText(name))) return;
    setHint('');
    try {
      await deleteVehicle(v.assetId);
      await loadMine();
      setListKey((k) => k + 1);
      await engine?.refreshMyCar?.();
      setHint(`'${name}'을(를) 지웠어요.`);
    } catch (e) { setHint(e?.message || '지우지 못했어요'); }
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
  // 그리기 판이 보이는 동안은 창 높이를 고정하고 판이 남은 칸에 맞춰 줄어든다 (창 안 스크롤 없음)
  const drawFit = tab === 'draw' && !drawn && phase === 'idle' && dealer;
  const cells = view === 'both' ? ['front', 'side'] : ['front'];
  const tabs = garageTabs({ dealer, flow, busy: phase !== 'idle' || !!drawn });

  return (
    <div id="garage" className="panel-back" role="dialog" aria-label="내 차고" onKeyDown={escape}>
      <div className={`panel garage${drawFit ? ' draw-fit' : ''}${flow ? ' vce-on' : ''}`}>
        <div className="shop-head">
          <h2>🚗 내 차고</h2>
          <span className="pill shop-coins"><span className="coin" /><b>{coins.toLocaleString()}</b> 냥</span>
          {showroom && <button type="button" className="btn vct-open" onClick={() => setTour(true)}>❔ 매장 안내</button>}
          <button type="button" className="btn shop-x" onClick={close}>닫기</button>
        </div>

        <div className={`garage-tabs${flow ? ' vce-tabs' : ''}`}>
          {tabs.includes('home') && <button type="button" className={`btn${tab === 'home' ? ' green' : ''}`} aria-current={tab === 'home' ? 'page' : undefined} onClick={() => { choose('home'); loadMine(); }}>만드는 방식</button>}
          {tabs.includes('draw') && <button type="button" className={`btn${tab === 'draw' ? ' green' : ''}`} aria-current={flow && tab === 'draw' ? 'page' : undefined} onClick={() => choose('draw')}>그리기</button>}
          <button type="button" className={`btn${tab === 'mine' ? ' green' : ''}`} aria-current={flow && tab === 'mine' ? 'page' : undefined} onClick={() => { choose('mine'); loadMine(); }}>
            내 차 {mine ? `(${mine.length})` : ''}
          </button>
          <button type="button" className={`btn${tab === 'custom' ? ' green' : ''}`} aria-current={flow && tab === 'custom' ? 'page' : undefined} onClick={() => choose('custom')}>꾸미기</button>
          <button type="button" className={`btn${tab === 'shop' ? ' green' : ''}`} aria-current={flow && tab === 'shop' ? 'page' : undefined} onClick={() => choose('shop')}>성능 상점</button>
        </div>

        {tab === 'home' && <VehicleCreationEntry options={opts} coins={coins} vehicles={mine} onPick={pickMode} />}

        {tab === 'shop' && <VehicleModelShop engine={engine} coins={coins} />}

        {tab === 'custom' && <VehicleCustomizationPanel engine={engine} newFlow={flow} onDirtyChange={(d) => { customDirty.current = d; }} onShop={() => choose('shop')} />}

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
          <div className={`garage-body${drawn ? ' hidden' : ''}${phase === 'idle' ? ' garage-draw' : ''}`}>
            {/* 판(넓은 화면: 왼쪽 · 앞+옆이면 두 장 나란히) | 보기 방향 · 도구 · 만들기(오른쪽). 폰은 한 줄 도구 + 판 + 버튼, 앞+옆은 탭 */}
            {phase === 'idle' && !dealer && (
              <p className="garage-note" role="status">진행 중이던 제작 작업 결과를 확인하고 있어요.</p>
            )}
            {phase === 'idle' && dealer && aiAsk && (
              <AiConfirm preview={aiAsk.url} cost={opts.ai?.costCoins ?? 0} seconds={opts.ai?.estimatedSeconds} coins={coins}
                onCancel={cancelAsk} onConfirm={confirmAi} />
            )}
            {phase === 'idle' && dealer && (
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
                          toolsTo={toolsEl} active={on && !up} />
                      </div>
                    </div>
                  );
                })}
              </div></div>
            )}
            {phase === 'idle' && dealer && !aiAsk && (
              <div className="garage-draw-side">
                <div className="vc-chips drawn-view" role="radiogroup" aria-label="어느 쪽에서 본 그림인가요">
                  <span className="drawn-view-q">어느 쪽에서 봤나요?</span>
                  {['front', 'side', 'both'].map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={view === v} className={`vc-chip${view === v ? ' sel' : ''}`} onClick={() => setView(v)}>{VIEW_LABEL[v]}</button>
                  ))}
                </div>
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
                  {view === 'side' && <button type="button" className="btn" disabled={aiOff} onClick={() => make()}>AI로 정교하게 만들기</button>}
                  <button type="button" className="btn green big" onClick={buildDrawn}>3D 탈것 만들기</button>
                </div>
                {view === 'side' && aiOff && <p className="garage-note" role="status">지금은 AI 제작 서버가 쉬고 있어요. 3D 탈것 만들기와 꾸미기는 할 수 있어요.</p>}
                {note && <p className="garage-note">{note}</p>}
              </div>
            )}

            {flow && (phase === 'uploading' || phase === 'working') && (
              <AiProgress phase={phase} job={job} note={note} cancelling={cancelling} onCancel={() => garageJob.cancel()} onClose={close} />
            )}
            {flow && phase === 'working' && notice && <p className="garage-note" role="alert">{notice}</p>}
            {flow && (phase === 'error' || phase === 'cancelled') && (
              <AiFailure job={job} note={jobNote} notice={notice} retryable={retryable} onRedraw={reset} onRetry={() => garageJob.retry()}
                onCustomize={() => choose('custom')} onDrawn={drawnFromAi && (() => { reset(); drawnFromAi(); })} />
            )}
            {flow && (phase === 'ready' || phase === 'saving' || phase === 'saved') && artifact?.previewUrl && (
              <AiResult job={job} localOriginal={lastAiUrl} phase={phase} note={note} onRemake={reset} onSave={keep} onCustomize={() => choose('custom')} />
            )}

            {!flow && (phase === 'uploading' || phase === 'working') && (
              <div className="garage-wait">
                <div className="garage-spin" aria-hidden="true" />
                <b>{phase === 'uploading' ? note : cancelling ? '취소하는 중… 지금 단계가 끝나면 멈춰요' : (JOB_LABEL[job?.status] || '만드는 중')}</b>
                <i className="garage-bar"><i style={{ width: `${Math.max(4, job?.progressPercent ?? 0)}%` }} /></i>
                <small>{job?.progressPercent ?? 0}% · 창을 닫아도 계속 만들어져요</small>
              </div>
            )}

            {!flow && (phase === 'ready' || phase === 'saving' || phase === 'saved') && artifact?.previewUrl && (
              <div className="garage-done">
                <VehiclePreview url={artifact.previewUrl} />
                <p className="garage-size">
                  길이 {fmt(artifact.lengthM)}m · 폭 {fmt(artifact.widthM)}m · 높이 {fmt(artifact.heightM)}m
                </p>
              </div>
            )}

            {!flow && phase === 'error' && (
              <div className="garage-fail" role="alert">
                <b>{jobNote}</b>
                {THIN_WIDTH_FAIL.test(jobNote) && <small>{THIN_WIDTH_HINT}</small>}
                {notice && <small>{notice}</small>}
              </div>
            )}
            {!flow && phase === 'cancelled' && <div className="garage-fail"><b>{jobNote}</b></div>}
            {!flow && phase === 'working' && notice && <p className="garage-note" role="alert">{notice}</p>}

            {!flow && phase !== 'idle' && <div className="garage-actions">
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
            </div>}
            {!flow && note && !['idle', 'uploading', 'error', 'cancelled'].includes(phase) && <p className="garage-note">{note}</p>}
          </div>
        )}

        {tab === 'mine' && painting && (
          <div className="garage-body">
            <VehiclePaintEditor key={painting.assetId} item={painting} onSaved={painted} onClose={() => setPainting(null)} />
          </div>
        )}

        {tab === 'mine' && !painting && (
          <div className="garage-body">
            {member && counts && (
              <div className="garage-grades" role="status" aria-label="등급별 보유 대수">
                {gradeSummary(counts).map((g) => (
                  <span key={g.code} className={`garage-grade${g.full ? ' full' : ''}`} style={{ '--grade': g.color }}>{g.name} <b>{g.count}</b>/{g.limit}</span>
                ))}
                <small>등급마다 {gradeSummary(counts)[0].limit}대까지 가질 수 있어요 (차 + 그린 탈것)</small>
              </div>
            )}
            {!dealer && <p className="garage-note">새 차 그리기 · AI 로 만들기는 <b>노원구 자동차 매장</b>에서 할 수 있어요.</p>}
            {hint && <p className="garage-note" role="status">{hint}</p>}
            {member && <DrawnVehicleList key={listKey} engine={engine} onCounts={setCounts} />}
            {!mine && <p className="garage-note">불러오는 중…</p>}
            {mine?.length === 0 && <p className="garage-note">아직 만든 차가 없어요. 자동차 매장에서 첫 차를 만들어 보세요!</p>}
            <div className="garage-list">
              {mine?.map((v) => {
                const name = rewardVehicleName(v) || market.carName(v.assetId) || v.vehicleTemplate?.code || '내 차';
                const thumbnail = rewardVehicleThumbnail(v);
                const grade = GRADES[v.grade] ?? GRADES.COMMON;
                return (
                  <div key={v.assetId} className="garage-card-wrap" data-asset={v.assetId}>
                    <button type="button" className="garage-card" onClick={() => pick(v.assetId)}>
                      <span className="garage-card-pics">
                        {thumbnail ? <img src={thumbnail} alt="" /> : <span className="garage-noimg">🚗</span>}
                        {v.sourceUrl && <img className="garage-source" src={v.sourceUrl} alt="이 차를 만든 그림" />}
                      </span>
                      <b>{name}</b>
                      <small><i className="garage-grade-dot" style={{ background: grade.color }} />{grade.name} · {new Date(v.createdAt).toLocaleDateString()}</small>
                      <em>이 차로 타기</em>
                    </button>
                    <button type="button" className="btn garage-paint" onClick={() => setPainting(v)}>
                      {v.appearance?.paint?.primary && <i className="paint-dot" style={{ background: v.appearance.paint.primary }} />}
                      🎨 색 바꾸기
                    </button>
                    {canDeleteVehicle(v) && <button type="button" className="btn garage-delete" onClick={() => removeCar(v, name)}>지우기</button>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tour && <ShowroomTutorial onClose={closeTour} />}
      </div>
    </div>
  );
}

const fmt = (v) => (v == null ? '?' : Number(v).toFixed(2));
