import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { npcOnboarding } from '../../game/npcOnboarding.js';
import { useUi } from '../../game/ui.js';
import { newKey } from '../../api/v1.js';
import { uploadImage } from '../../api/generationApi.js';
import { activeVehicle, findWorld, myVehicles } from '../../api/vehicleApi.js';
import {
  activateCustomization, cloneCustomization, createCustomization, createDecal, deleteCustomization, getCustomization,
  grantBaseVehicle, listAllCustomizations, patchCustomization, syncArtifacts,
} from '../../vehicle/customizationApi.js';
import { canonicalize, defaultCustomization, MAX_DECALS, PRESET_NAME_MAX, TEMPLATE_CODE, TEMPLATE_VERSION } from '../../vehicle/customization.js';
import { validateCustomization } from '../../vehicle/schema.js';
import { canRedo, canUndo, drafts, editorReducer, initEditor, isDirty } from '../../vehicle/editorState.js';
import { decodeVerified, fetchBytes, loadUploadDecals, sharedTemplate } from '../../vehicle/template.js';
import { compositeBoth } from '../../vehicle/compositor.js';
import { chassisTemplateFor } from '../../vehicle/chassisSides.js';
import { decalFit } from '../../vehicle/decalFit.js';
import { markActive, presetToOpen, removePreset, safeCustomization, upsertPreset } from '../../vehicle/presets.js';
import { singleFlight } from '../../vehicle/singleFlight.js';
import { placeDecal } from '../../vehicle/decalPlacement.js';
import { STEPS, MODES, MODE_FEATURES, flowStep, keepCompatible, loadMode, requestGuard, saveMode } from '../../vehicle/editorFlow.js';
import { applyVehicleModel, vehicleModels } from '../../api/vehicleModelApi.js';
import DrivingLook from './DrivingLook.jsx';
import VehicleList from './VehicleList.jsx';
import PresetBar from './PresetBar.jsx';
import ColorPanel from './ColorPanel.jsx';
import DecalPanel from './DecalPanel.jsx';
import DecalInspector from './DecalInspector.jsx';
import PreviewCanvas from './PreviewCanvas.jsx';
import PhotoAnalysis from './PhotoAnalysis.jsx';
import DesignMarket from './DesignMarket.jsx';
import BodyDesignPanel from './BodyDesignPanel.jsx';
import WheelPanel from './WheelPanel.jsx';
import { decalPngFromFile } from './imageFiles.js';
import '../../styles/vehicleCustomization.css';
import { localizedErrorMessage, useI18n } from '../../i18n.js';

// ============================================================
//  🎨 차 꾸미기 (차고 "꾸미기" 탭)
//  내 차 고르기 → 꾸미기(preset) 열기 → 색·마감·스티커 편집 → 저장 → 장착하고 섬에서 타기
//  - 정본은 서버 Customization v1 JSON. 미리보기·주행 texture 는 같은 compositor.js 가 만든다
//  - 저장 뒤 두 면 합성 PNG 를 cache 로 올린다 (실패해도 저장은 유효, 대신 알림으로 보여 줌)
//  - 늦은 저장이 최신을 덮지 않게 version 을 같이 보낸다. VERSION_CONFLICT 면 최신을 다시 불러오게 함
// ============================================================

// 아직 연 꾸미기가 없으면 null ('open' 에 doc 없이 오면 닫기)
const reducer = (s, a) => (a.type === 'open' ? (a.doc ? editorReducer(s, a) : null) : s ? editorReducer(s, a) : s);
const ask = (text) => typeof window === 'undefined' || window.confirm(text);

// newFlow: 새 자동차 만들기 화면(feature flag) — 3D 미리보기를 펼친 채 열고 차체 디자인 · 바퀴 자리를 보여 줌
// onDirtyChange: 저장 안 한 편집이 있는지 차고 창에 알림 (닫기 · 탭 바꾸기 전에 물어보려고)
export default function VehicleCustomizationPanel({ engine, newFlow = false, onDirtyChange, onShop }) {
  const { t } = useI18n();
  const owner = useUi((s) => (s.account?.authenticated ? s.account.id : null));
  const [vehicles, setVehicles] = useState(null);
  const [equipped, setEquipped] = useState(null);
  const [vehicle, setVehicle] = useState(null);
  const [presets, setPresets] = useState([]);
  const [meta, setMeta] = useState(null);           // 연 preset (CustomizationResponse). 저장 전 사본이면 null
  const [editor, dispatch] = useReducer(reducer, null);
  const [template, setTemplate] = useState(null);
  const [uploads, setUploads] = useState(() => new Map());
  const [side, setSide] = useState('left');
  const [busy, setBusy] = useState('');             // 진행 중인 서버 동작 이름
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState(null);       // { kind: error|warn|info|success, text, action? }
  const [conflict, setConflict] = useState(false);
  const [newName, setNewName] = useState('');
  const [mode, setMode] = useState(() => loadMode(owner)); // 초보 / 고급 (계정마다 기억)
  const [models, setModels] = useState([]);         // 차종 바꾸기: 성능 상점 목록 (owned 표시)
  const [showDrive, setShowDrive] = useState(newFlow); // 3D "주행 모습" 미리보기 (새 화면은 펼친 채)
  const grantKey = useRef(null), createKey = useRef(null), uploadMeta = useRef(new Map());
  const origin = useRef(null); // 사진 후보에서 연 저장 전 사본의 출처 { jobId, candidateId } (11단계 저장 기록)
  const guard = useRef(requestGuard()); // 계정 전환 · 차 바꾸기 뒤 늦게 온 응답은 버린다
  const once = useRef(singleFlight()).current; // 서버에 쓰는 단추 동작은 한 번에 하나 (busy 로 단추가 막히기 전 두 번째 클릭도 거름)
  const stepHeading = useRef(null);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;
  const features = MODE_FEATURES[mode];

  const fail = useCallback((e, fallback = 'vehicleCustomizationError') => setNotice({ kind: 'error', text: localizedErrorMessage(e, t, fallback) }), [t]);
  const dirty = editor ? isDirty(editor) : false;
  const draftId = meta?.customizationId ?? (vehicle ? `new:${vehicle.assetId}` : null);

  // ---------- 불러오기 ----------
  useEffect(() => {
    sharedTemplate().then(setTemplate).catch((e) => fail(e, 'vehicleTemplateLoadFailed'));
  }, []);

  const mergeUploads = (map) => { if (map.size) setUploads((m) => { const n = new Map(m); for (const [k, v] of map) n.set(k, v); return n; }); };

  async function openPreset(p, g = guard.current.now()) {
    setConflict(false);
    const draft = drafts.load(owner, p.customizationId);
    for (const f of p.decalFiles ?? []) uploadMeta.current.set(f.fileId, f);
    try { mergeUploads(await loadUploadDecals(p.data, p.decalFiles, { have: uploadsRef.current })); }
    catch (e) { if (guard.current.current(g)) setNotice({ kind: 'warn', text: localizedErrorMessage(e, t, 'vehicleUploadPartialFailed') }); }
    if (!guard.current.current(g)) return; // 그사이 계정 · 차가 바뀜
    setMeta(p);
    origin.current = null;
    // 11단계: 옛 · 깨진 문서는 안전한 기본값으로 연다 (알아볼 수 있는 색 · 마감만 살림). 저장하면 지금 계약의 문서가 된다
    const safe = safeCustomization(p.data, validateCustomization, defaultCustomization(p.vehicleAssetId));
    dispatch({ type: 'open', doc: safe.doc, saved: safe.fallback ? null : p.data });
    if (safe.fallback) setNotice({ kind: 'warn', text: t('vehicleLegacyCustomization') });
    if (draft && draft.baseVersion === p.version && JSON.stringify(draft.doc) !== JSON.stringify(p.data)) {
      setNotice({ kind: 'info', text: t('vehicleHasDraft'), action: { label: t('vehicleContinueEditing'), run: () => restoreDraft(draft, p.data) } });
    }
  }
  async function restoreDraft(draft, saved) {
    try { mergeUploads(await loadUploadDecals(draft.doc, draft.decalFiles ?? [], { have: uploadsRef.current })); }
    catch (e) { fail(e, 'vehicleDraftImagesFailed'); return; }
    dispatch({ type: 'open', doc: draft.doc, saved });
    setNotice(null);
  }

  async function selectVehicle(v) {
    if (vehicle?.assetId !== v.assetId && dirty && !ask(t('vehicleSwitchWithDraftConfirm'))) return;
    const g = guard.current.next(); // 이전 차의 늦은 응답은 버림
    setVehicle(v); setMeta(null); dispatch({ type: 'open', doc: null }); setPresets([]); setShowDrive(newFlow);
    if (v.appearanceKind !== 'PROCEDURAL' || v.customizable === false) return;
    setBusy(t('vehicleLoadingCustomizations'));
    try {
      const items = await listAllCustomizations(v.assetId);
      if (!guard.current.current(g)) return;
      setPresets(items);
      const open = presetToOpen(items);
      if (open) await openPreset(open, g);
    } catch (e) { if (guard.current.current(g)) fail(e); }
    finally { if (guard.current.current(g)) setBusy(''); }
  }

  async function loadVehicles(selectId) {
    const g = guard.current.now();
    try {
      const list = await myVehicles();
      if (!guard.current.current(g)) return;
      setVehicles(list);
      try {
        const w = await findWorld();
        const eq = w ? (await activeVehicle(w.id))?.vehicleAssetId ?? null : null;
        if (guard.current.current(g)) setEquipped(eq);
      } catch (e) { if (guard.current.current(g)) setNotice({ kind: 'warn', text: localizedErrorMessage(e, t, 'vehicleActiveCheckFailed') }); }
      const pick = list.find((v) => v.assetId === selectId) ?? list.find((v) => v.appearanceKind === 'PROCEDURAL');
      if (pick && guard.current.current(g)) await selectVehicle(pick);
    } catch (e) { if (guard.current.current(g)) { setVehicles([]); fail(e); } }
  }

  // 창을 열 때 · 계정이 바뀔 때: 이전 계정의 상태를 모두 버리고(늦은 응답도) 새 계정 것으로 다시 읽는다.
  //  서버 정본은 그대로이고, 이전 계정의 저장 안 한 사본은 그 계정 열쇠로 탭에 남는다
  useEffect(() => {
    guard.current.next();
    setVehicles(null); setVehicle(null); setEquipped(null); setPresets([]); setMeta(null); dispatch({ type: 'open', doc: null });
    setUploads(new Map()); uploadMeta.current = new Map(); setNotice(null); setConflict(false); setBusy(''); setModels([]); setShowDrive(newFlow);
    setMode(loadMode(owner));
    loadVehicles();
    const who = owner;
    vehicleModels().then((r) => { if (ownerRef.current === who) setModels(r?.models ?? []); }).catch(() => {});
  }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps -- 계정마다 한 번

  // 저장 안 한 편집은 이 탭에 사본으로 (편의 기능 · 정본은 서버)
  useEffect(() => {
    if (!editor?.doc || !draftId) return;
    if (dirty) {
      const decalFiles = editor.doc.decals.filter((d) => d.ref.kind === 'upload').map((d) => uploadMeta.current.get(d.ref.fileId)).filter(Boolean);
      drafts.save(owner, draftId, { doc: editor.doc, baseVersion: meta?.version ?? 0, decalFiles });
    } else drafts.clear(owner, draftId);
  }, [editor?.doc, dirty, draftId, owner, meta?.version]);

  // 저장 안 한 편집: 차고 창에 알리고, 새로고침 · 탭 닫기 전에 브라우저가 묻게 한다
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps -- 알림 함수는 바뀌어도 됨
  useEffect(() => () => onDirtyChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!dirty || typeof window === 'undefined') return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // ---------- 기준 차량 받기 ----------
  async function grant() {
    grantKey.current ??= newKey(); // 응답을 못 받고 다시 눌러도 같은 키 → 한 대만
    setBusy(t('vehicleGrantingBase'));
    try {
      const r = await grantBaseVehicle(grantKey.current);
      grantKey.current = null;
      setNotice({ kind: 'success', text: t(r.created ? 'vehicleBaseGranted' : 'vehicleBaseAlreadyOwned') });
      await loadVehicles(r.vehicleAssetId);
    } catch (e) { fail(e); }
    finally { setBusy(''); }
  }

  // ---------- 저장 ----------
  function prepared() {
    const data = canonicalize({ ...editor.doc, vehicleAssetId: vehicle.assetId });
    const v = validateCustomization(data);
    if (!v.ok) { setNotice({ kind: 'error', text: t('vehicleInvalidCustomization', { path: v.errors[0].path || '/' }) }); return null; }
    return data;
  }
  // 같은 요청을 다시 보낼 때만 같은 키 (내용이 바뀌면 새 키: IDEMPOTENCY_KEY_REUSED 방지)
  const keyFor = (body) => {
    const text = JSON.stringify(body);
    if (createKey.current?.text !== text) createKey.current = { text, key: newKey() };
    return createKey.current.key;
  };

  function cacheArtifacts(res) {
    let sides;
    // 지금 차종 · 실제 차 모델 옆면으로 합성 (다른 주민에게는 차종 · 모델이 같은 cache 만 간다). 안 맞는 꾸미기는 cache 를 만들지 않음
    if (!decalFit(res.data, bodyClass, uploadsRef.current, realModel).ok) return;
    try { sides = compositeBoth(chassisTpl, res.data, { uploads: uploadsRef.current }); }
    catch { setNotice({ kind: 'warn', text: t('vehiclePreviewBuildFailed') }); return; }
    syncArtifacts({ customizationId: res.customizationId, version: res.version, sides, bodyClass, realModel: chassisTpl.realModel ?? null }).then((results) => {
      const bad = results.filter((r) => !r.ok);
      if (bad.length) setNotice({ kind: 'warn', text: t('vehiclePreviewUploadFailed') });
    });
  }

  function adopt(res) {
    setMeta(res);
    setPresets((list) => upsertPreset(list, res));
  }

  async function save() {
    const data = prepared();
    if (!data) return null;
    setBusy(t('drawnSaving')); setNotice(null);
    const who = owner;
    try {
      let res;
      if (meta) res = await patchCustomization(meta.customizationId, { version: meta.version, data });
      else {
        const body = { vehicleAssetId: vehicle.assetId, data, activate: false, name: newName.trim() || undefined, origin: origin.current };
        res = await createCustomization(body, keyFor(body));
        if (ownerRef.current !== who) return null;
        drafts.clear(owner, `new:${vehicle.assetId}`);
        setNewName('');
      }
      // 저장하는 사이 계정이 바뀌었으면 이전 계정의 응답을 새 화면에 섞지 않는다 (서버에는 이미 그 계정 것으로 저장됨)
      if (ownerRef.current !== who) return null;
      adopt(res);
      dispatch({ type: 'saved', doc: res.data });
      drafts.clear(owner, res.customizationId);
      setNotice({ kind: 'success', text: t('vehicleSaved') });
      cacheArtifacts(res);
      return res;
    } catch (e) {
      // 실패 · 버전 충돌: 편집 중 사본과 마지막 서버 상태(meta)를 그대로 둔다 — 다시 저장하거나 최신을 불러올 수 있음
      if (ownerRef.current !== who) return null;
      if (e?.code === 'VERSION_CONFLICT') setConflict(true);
      fail(e);
      return null;
    } finally { if (ownerRef.current === who) setBusy(''); }
  }

  async function saveAsNew() {
    const data = prepared();
    if (!data) return;
    setBusy(t('vehicleSavingAsNew')); setNotice(null);
    try {
      const body = { vehicleAssetId: vehicle.assetId, data, activate: false, name: newName.trim() || undefined, origin: origin.current };
      const res = await createCustomization(body, keyFor(body));
      if (meta) drafts.clear(owner, meta.customizationId);
      setNewName('');
      adopt(res);
      dispatch({ type: 'open', doc: res.data, saved: res.data });
      setNotice({ kind: 'success', text: t('vehicleSavedAs', { name: res.name }) });
      cacheArtifacts(res);
    } catch (e) { fail(e); }
    finally { setBusy(''); }
  }

  async function reloadLatest() {
    if (!meta) return;
    setBusy(t('vehicleLoadingLatest'));
    try { const res = await getCustomization(meta.customizationId); adopt(res); await openPreset(res); setNotice({ kind: 'info', text: t('vehicleLatestLoaded') }); }
    catch (e) { fail(e); }
    finally { setBusy(''); }
  }

  // ---------- 12단계: 산 디자인을 이 차에 (서버가 새 preset 을 만들고 맞으면 장착까지) ----------
  async function licenseApplied(res) {
    const who = owner;
    adopt(res);
    if (res.active) setPresets((list) => markActive(list, res.customizationId));
    await openPreset(res);
    if (ownerRef.current !== who) return;
    cacheArtifacts(res); // 13단계 P2-1: 산 디자인도 저장할 때처럼 합성 그림을 올려 다른 주민 화면에 스티커가 보이게
    if (!res.active) return;
    if (equipped !== vehicle.assetId) { await engine?.chooseMyCar?.(vehicle.assetId); setEquipped(vehicle.assetId); }
    else await engine?.refreshMyCar?.();
  }

  // ---------- 장착 ----------
  async function equip() {
    let target = meta;
    if (!target || dirty) { target = await save(); if (!target) return; }
    setBusy(t('vehicleEquipping'));
    const who = owner;
    try {
      const r = await activateCustomization(vehicle.assetId, { customizationId: target.customizationId, version: target.version });
      if (ownerRef.current !== who) return;
      setPresets((list) => markActive(list, r.customizationId));
      setMeta((m) => (m && m.customizationId === r.customizationId ? { ...m, active: true } : m));
      // 섬의 내 차에 바로 반영: 다른 차를 타고 있었으면 이 차로 바꾸고, 같은 차면 다시 받아 입힌다
      if (equipped !== vehicle.assetId) { await engine?.chooseMyCar?.(vehicle.assetId); setEquipped(vehicle.assetId); }
      else {
        const res = await engine?.refreshMyCar?.();
        if (res && res.applied === false && res.reason) { setNotice({ kind: 'warn', text: t('vehicleIslandApplyFailed') }); return; }
      }
      void npcOnboarding.refresh();
      setNotice({ kind: 'success', text: t('vehicleEquipped') });
    } catch (e) {
      if (ownerRef.current !== who) return;
      if (e?.code === 'VERSION_CONFLICT') setConflict(true);
      fail(e);
    } finally { if (ownerRef.current === who) setBusy(''); }
  }

  // ---------- 차종 바꾸기 (가진 성능 모델 중에서) ----------
  //  새 차종에 맞는 스티커는 그대로 두고, 안 맞는 스티커만 이유를 보여 주고 뺀다 (되돌리기 가능).
  //  장착 중인 꾸미기가 안 맞으면 서버가 막으므로 먼저 맞게 고쳐 저장한 뒤 차종을 바꾼다
  async function switchChassis(m) {
    if (!vehicle || m.modelCode === vehicle.modelCode) return;
    const { doc: kept, removed } = keepCompatible(editor.doc, m.bodyClass, uploadsRef.current, m.appearance?.realModel ?? null);
    if (removed.length) {
      if (!ask(t('vehicleRemoveIncompatibleConfirm', { body: m.bodyClassName ?? m.bodyClass, count: removed.length }))) return;
      dispatch({ type: 'keepDecals', decals: kept.decals });
    }
    const who = owner;
    setBusy(t('vehicleChangingBody')); setNotice(null);
    try {
      if (removed.length && meta?.active) {
        const res = await patchCustomization(meta.customizationId, { version: meta.version, data: canonicalize({ ...kept, vehicleAssetId: vehicle.assetId }) });
        if (ownerRef.current !== who) return;
        adopt(res); dispatch({ type: 'saved', doc: res.data }); drafts.clear(owner, res.customizationId);
      }
      await applyVehicleModel(vehicle.assetId, m.modelCode);
      if (ownerRef.current !== who) return;
      const next = { ...vehicle, modelCode: m.modelCode, bodyClass: m.bodyClass, grade: m.grade?.code ?? 'COMMON' };
      setVehicle(next);
      setVehicles((list) => list?.map((v) => (v.assetId === next.assetId ? next : v)) ?? list);
      if (equipped === vehicle.assetId) await engine?.refreshMyCar?.();
      setNotice({ kind: 'success', text: t(removed.length ? 'vehicleBodyChangedRemoved' : 'vehicleBodyChanged', { name: m.name, count: removed.length }) });
    } catch (e) { if (ownerRef.current === who) fail(e); }
    finally { if (ownerRef.current === who) setBusy(''); }
  }
  // 차종 · 성능 모델이 바뀌면 그 차체로 합성한 cache 를 다시 올린다 (다른 주민 화면의 스티커 · 같은 차종 안 슈퍼카끼리도 차체가 다름)
  useEffect(() => {
    if (meta && template && editor && !dirty) cacheArtifacts(meta);
  }, [vehicle?.bodyClass, vehicle?.modelCode]); // eslint-disable-line react-hooks/exhaustive-deps -- 차종 · 모델이 바뀔 때만

  // ---------- preset 관리 ----------
  async function open(p) {
    if (p.customizationId === meta?.customizationId) return;
    if (dirty && !ask(t('vehicleOpenWithDraftConfirm'))) return;
    await openPreset(p);
  }
  async function rename(p, name) {
    setBusy(t('vehicleRenaming'));
    try { const res = await patchCustomization(p.customizationId, { version: p.version, name }); adopt(res); setNotice({ kind: 'success', text: t('vehicleRenamed') }); }
    catch (e) { if (e?.code === 'VERSION_CONFLICT') setConflict(true); fail(e); }
    finally { setBusy(''); }
  }
  async function clone(p) {
    setBusy(t('vehicleCloning'));
    try {
      const res = await cloneCustomization(p.customizationId, { name: t('vehicleCopyName', { name: p.name }).slice(0, PRESET_NAME_MAX) });
      adopt(res);
      await openPreset(res);
      setNotice({ kind: 'success', text: t('vehicleCloned') });
    } catch (e) { fail(e); }
    finally { setBusy(''); }
  }
  async function remove(p) {
    if (!ask(t('vehicleCustomizationDeleteConfirm', { name: p.name }))) return;
    setBusy(t('vehicleDeleting'));
    try {
      await deleteCustomization(p.customizationId, p.version);
      drafts.clear(owner, p.customizationId);
      // 장착 중이던 디자인이면 서버가 안전한 기본 디자인을 만들어 장착했다 → 목록을 다시 받아 그것을 연다 (섬의 내 차도 다시 입힘)
      const rest = p.active ? await listAllCustomizations(vehicle.assetId) : removePreset(presets, p.customizationId);
      setPresets(rest);
      const next = presetToOpen(rest);
      if (next) await openPreset(next); else { setMeta(null); dispatch({ type: 'open', doc: null }); }
      if (p.active && equipped === vehicle.assetId) await engine?.refreshMyCar?.();
      setNotice({ kind: 'success', text: t(p.active ? 'vehicleCustomizationDeletedActive' : 'vehicleCustomizationDeleted') });
    } catch (e) { if (e?.code === 'VERSION_CONFLICT') setConflict(true); fail(e); }
    finally { setBusy(''); }
  }

  // ---------- 사진 분석 후보 → 저장 전 사본 ----------
  function pickCandidate(c) {
    if (dirty && !ask(t('vehiclePhotoReplaceDraftConfirm'))) return;
    const doc = { ...c.customization, vehicleAssetId: vehicle.assetId };
    const v = validateCustomization(doc);
    if (!v.ok || doc.templateCode !== TEMPLATE_CODE || doc.templateVersion !== TEMPLATE_VERSION) {
      setNotice({ kind: 'error', text: t('vehicleCandidateInvalid') }); return;
    }
    setMeta(null);
    dispatch({ type: 'open', doc, saved: null });
    origin.current = c.jobId ? { jobId: c.jobId, candidateId: c.candidateId } : null; // 저장할 때 사진 출처로 남김
    // 사진이 가리키는 차종(확신할 때만)을 가지고 있고 지금 차종과 다르면 바꿀지 묻는다 — 성능은 산 모델 그대로, 강제하지 않음
    const hinted = !c.metrics?.bodyClassReason && c.metrics?.bodyClass;
    const target = hinted && hinted !== bodyClass ? ownedByClass.find((m) => m.bodyClass === hinted) : null;
    setNotice({
      kind: 'info',
      text: t(target ? 'vehicleCandidateOpenedBody' : 'vehicleCandidateOpened', { label: c.label, body: target?.bodyClassName ?? hinted }),
      action: target ? { label: t('vehicleChangeToModel', { name: target.name }), run: () => switchChassis(target) } : undefined,
    });
  }

  // ---------- 내 그림 스티커 ----------
  async function uploadDecal(file) {
    setUploading(true); setNotice(null);
    try {
      const { blob } = await decalPngFromFile(file);
      const up = await uploadImage(blob);
      const der = await createDecal(up.fileId); // 서버가 다시 인코딩한 불변 사본의 fileId 만 쓸 수 있다
      const img = Object.assign(await decodeVerified(t('vehicleMyDrawing'), await fetchBytes(der.url), der.rawRgbaSha256), { tint: 'none' });
      uploadMeta.current.set(der.fileId, der);
      setUploads((m) => new Map(m).set(der.fileId, img));
      decalDispatch({ type: 'addDecal', ref: { kind: 'upload', fileId: der.fileId }, side, scale: 0.2 }, new Map(uploadsRef.current).set(der.fileId, img));
    } catch (e) { fail(e, 'vehicleAttachDrawingFailed'); }
    finally { setUploading(false); }
  }

  // ---------- 단축키 ----------
  function keys(e) {
    if (!editor || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 'z' && !e.shiftKey) { dispatch({ type: 'undo' }); e.preventDefault(); e.stopPropagation(); }
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { dispatch({ type: 'redo' }); e.preventDefault(); e.stopPropagation(); }
    else if (k === 'delete' && editor.selected >= 0 && e.target.tagName !== 'INPUT') { dispatch({ type: 'remove', index: editor.selected }); e.preventDefault(); }
  }

  const locked = vehicle && (vehicle.appearanceKind !== 'PROCEDURAL' || vehicle.customizable === false);
  const working = !!busy;
  // 고른 차의 지금 차종 · 실제 차 모델 옆면 템플릿 (미리보기 · cache 합성 · 맞음 판정이 모두 같은 것)
  const bodyClass = vehicle?.bodyClass ?? 'OPEN';
  const realModel = models.find((m) => m.modelCode === vehicle?.modelCode)?.appearance?.realModel ?? null;
  const chassisTpl = template ? chassisTemplateFor(bodyClass, template, realModel) : null;
  const fit = editor?.doc ? decalFit(editor.doc, bodyClass, uploads, realModel) : null;
  // 새 스티커는 지금 차종에 맞는 자리에 붙인다 (편집기 · 저장 검사와 같은 decalFit)
  function decalDispatch(a, sizes = uploadsRef.current) {
    if (a.type !== 'addDecal' || !editor?.doc) { dispatch(a); return; }
    const d = placeDecal(editor.doc, { ref: a.ref, side: a.side, scale: a.scale ?? 0.2, rotation: 0, flipX: false, opacity: 1 },
      (doc) => decalFit(doc, bodyClass, sizes, realModel).ok);
    dispatch({ ...a, x: d.x, y: d.y });
  }
  const showEditor = vehicle && !locked && editor?.doc && template;
  const errMsg = editor?.error === 'MAX_DECALS' ? t('vehicleMaxStickers', { count: MAX_DECALS }) : '';
  const flow = flowStep({ vehicle, doc: editor?.doc, opened: editor?.opened, dirty, saved: !!meta, active: !!meta?.active,
    equipped: !!vehicle && equipped === vehicle.assetId, compare: editor?.compare });
  // 갈아탈 수 있는 차종: 가진 모델 (차종마다 가장 높은 등급 하나)
  const ownedByClass = Object.values(models.filter((m) => m.owned).reduce((acc, m) => {
    const prev = acc[m.bodyClass];
    if (!prev || (m.sortOrder ?? 0) > (prev.sortOrder ?? 0)) acc[m.bodyClass] = m;
    return acc;
  }, {}));

  // 단계가 바뀌면 단계 제목으로 포커스 (화면 읽기 · 키보드 사용자가 어디인지 알게)
  useEffect(() => { stepHeading.current?.focus?.({ preventScroll: true }); }, [flow.current]);

  function chooseMode(next) { setMode(next); saveMode(owner, next); }

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="vc" onKeyDown={keys}>
      <nav className="vc-steps" aria-label={t('vehicleCustomizationSteps')}>
        <ol>
          {STEPS.map((s, i) => (
            <li key={s.id} className={`${flow.done.has(s.id) ? 'done' : ''}${flow.current === s.id ? ' now' : ''}`} aria-current={flow.current === s.id ? 'step' : undefined}>
              <span aria-hidden="true">{flow.done.has(s.id) ? '✓' : i + 1}</span> {t(`vehicleStep${s.id[0].toUpperCase()}${s.id.slice(1)}`)}
            </li>
          ))}
        </ol>
        <h3 className="vc-step-now" tabIndex={-1} ref={stepHeading}>
          {t('vehicleCurrentStep', { step: t(`vehicleStep${flow.current[0].toUpperCase()}${flow.current.slice(1)}`) })}
        </h3>
        <div className="garage-tabs" role="radiogroup" aria-label={t('vehicleEditMode')}>
          {Object.keys(MODES).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} className={`btn${mode === k ? ' green' : ''}`} onClick={() => chooseMode(k)}>
              {t(k === 'beginner' ? 'vehicleModeBeginner' : 'vehicleModeAdvanced')}
            </button>
          ))}
        </div>
      </nav>
      <VehicleList vehicles={vehicles} selectedId={vehicle?.assetId} equippedId={equipped} onSelect={selectVehicle} onGrant={once(grant)} granting={busy === t('vehicleGrantingBase')} />

      {notice && (
        <div className={`vc-notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          {notice.action && <button type="button" className="btn" onClick={notice.action.run}>{notice.action.label}</button>}
          {conflict && meta && <button type="button" className="btn green" onClick={reloadLatest}>{t('vehicleLoadLatest')}</button>}
          <button type="button" className="btn" aria-label={t('vehicleCloseNotice')} onClick={() => setNotice(null)}>×</button>
        </div>
      )}
      {busy && <p className="garage-note" role="status">{busy}</p>}
      {locked && <p className="garage-note">🔒 {t('vehicleAiLocked')}</p>}
      {vehicle && !locked && !template && !notice && <p className="garage-note">{t('vehiclePreparingTools')}</p>}
      {vehicle && !locked && template && !editor?.doc && !busy && <p className="garage-note">{t('vehicleCustomizationLoadFailed')}</p>}

      {showEditor && <>
        <PresetBar presets={presets} openId={meta?.customizationId} draft={!meta} busy={working} onOpen={open} onRename={once(rename)} onClone={once(clone)} onDelete={once(remove)} />
        <div className="vc-main">
          <div className="vc-stage">
            <div className="vc-row vc-toolbar">
              <div className="garage-tabs" role="tablist" aria-label={t('vehicleSide')}>
                {['left', 'right'].map((s) => (
                  <button key={s} type="button" role="tab" aria-selected={side === s} className={`btn${side === s ? ' green' : ''}`} onClick={() => setSide(s)}>{t(s === 'left' ? 'vehicleLeftSide' : 'vehicleRightSide')}</button>
                ))}
              </div>
              <button type="button" className="btn" disabled={!canUndo(editor)} onClick={() => dispatch({ type: 'undo' })} title="Ctrl+Z">{t('drawnUndo')}</button>
              <button type="button" className="btn" disabled={!canRedo(editor)} onClick={() => dispatch({ type: 'redo' })} title="Ctrl+Y">{t('drawnRedo')}</button>
              <button type="button" className={`btn${editor.compare ? ' green' : ''}`} aria-pressed={editor.compare} onClick={() => dispatch({ type: 'compare' })}>{t('vehicleCompare')}</button>
            </div>
            {editor.compare && <>
              <small className="vc-cap">{t('vehicleBefore')}</small>
              <PreviewCanvas template={chassisTpl} doc={editor.opened} side={side} uploads={uploads} selected={-1} dispatch={dispatch} readOnly />
              <small className="vc-cap">{t('vehicleNow')}</small>
            </>}
            <PreviewCanvas template={chassisTpl} doc={editor.doc} side={side} uploads={uploads} selected={editor.selected} dispatch={dispatch} />
            {fit && !fit.ok && (
              <p className="garage-note vc-fit" role="alert">
                ⚠️ {t('vehicleStickerFitError')}
              </p>
            )}
            <p className="garage-note">
              {side === 'left' ? t('vehicleLeftSideHelp') : ''}
              {t('vehicleSource', { source: t(`vehicleCustomizationSource${editor.doc.source[0].toUpperCase()}${editor.doc.source.slice(1)}`) })}{dirty ? t('vehicleUnsavedSuffix') : ''}
            </p>
            <div className="vc-row">
              <button type="button" className="btn" disabled={working} onClick={() => dispatch({ type: 'resetToOpened' })}>{t('vehicleResetOpened')}</button>
              <button type="button" className="btn" disabled={working} onClick={() => dispatch({ type: 'resetToDefault' })}>{t('vehicleResetDefault')}</button>
              <button type="button" className={`btn${showDrive ? ' green' : ''}`} aria-pressed={showDrive} onClick={() => setShowDrive((v) => !v)}>🚗 {t('vehicleDrivingLook')}</button>
            </div>
            {showDrive && <DrivingLook template={chassisTpl} doc={editor.doc} uploads={uploads} grade={vehicle.grade ?? 'COMMON'} realModel={realModel} fits={!fit || fit.ok} interactive={newFlow} />}
            {!newFlow && ownedByClass.length > 1 && (
              <section className="vc-section" aria-label={t('vehicleChangeBody')}>
                <h4>{t('vehicleChangeBody')}</h4>
                <div className="vc-row" role="radiogroup" aria-label={t('vehicleOwnedBodies')}>
                  {ownedByClass.map((m) => (
                    <button key={m.modelCode} type="button" role="radio" aria-checked={m.bodyClass === bodyClass} disabled={working}
                      className={`btn${m.bodyClass === bodyClass ? ' green' : ''}`} onClick={() => once(switchChassis)(m)}>{m.name}</button>
                  ))}
                </div>
                <small className="garage-note">{t('vehicleChangeBodyHelp')}</small>
              </section>
            )}
          </div>
          <div className="vc-side">
            <ColorPanel doc={editor.doc} dispatch={dispatch} disabled={working} />
            {newFlow && <WheelPanel />}
            {newFlow && <BodyDesignPanel bodyClass={bodyClass} models={models} owned={ownedByClass} disabled={working} onSwitch={once(switchChassis)} onShop={onShop} />}
            {bodyClass === 'OPEN'
              ? <p className="garage-note">{t('vehicleKartColorOnly')}</p>
              : <DecalPanel doc={editor.doc} side={side} selected={editor.selected} dispatch={decalDispatch} onUpload={uploadDecal} uploading={uploading} disabled={working} />}
            {errMsg && <p className="garage-note" role="alert">{errMsg}</p>}
            {features.inspector
              ? <DecalInspector doc={editor.doc} index={editor.selected} dispatch={dispatch} disabled={working} />
              : editor.selected >= 0 && (
                <div className="vc-row">
                  <small className="garage-note">{t('vehicleBeginnerStickerHelp')}</small>
                  <button type="button" className="btn" disabled={working} onClick={() => dispatch({ type: 'remove', index: editor.selected })}>{t('vehicleDeleteSelectedSticker')}</button>
                </div>
              )}
            {features.photo && <PhotoAnalysis vehicleAssetId={vehicle.assetId} onPick={pickCandidate} disabled={working} />}
            <DesignMarket key={`${owner}|${vehicle.assetId}`} vehicleAssetId={vehicle.assetId} bodyClass={bodyClass} preset={meta && !dirty ? meta : null}
              disabled={working} onApplied={licenseApplied} />
          </div>
        </div>
        <div className="garage-actions vc-actions">
          <input className="vc-name" value={newName} maxLength={PRESET_NAME_MAX} placeholder={t('vehicleNewCustomizationName')} aria-label={t('vehicleNewCustomizationName')} onChange={(e) => setNewName(e.target.value)} />
          <button type="button" className="btn" disabled={working} onClick={once(saveAsNew)}>{t('vehicleSaveAsNew')}</button>
          <button type="button" className="btn" disabled={working || (!dirty && !!meta)} onClick={once(save)}>{t(meta ? 'vehicleSave' : 'vehicleSaveAction')}</button>
          <button type="button" className="btn green big" disabled={working || (fit && !fit.ok)} title={fit && !fit.ok ? t('vehicleStickerFitError') : undefined} onClick={once(equip)}>{t(dirty || !meta ? 'vehicleSaveEquip' : meta.active && equipped === vehicle.assetId ? 'vehicleReapply' : 'vehicleEquipRide')}</button>
        </div>
      </>}
    </div>
  );
}
