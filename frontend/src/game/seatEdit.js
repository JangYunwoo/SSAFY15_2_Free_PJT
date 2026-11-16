import * as THREE from 'three';
import { randomId } from '../lib/secureCrypto.js';
import { readParts, readVisual, VISUAL_TYPES, visualCommandValue } from './visualEdit.js';

// v1: x/width, (y-bottom)/height, z/length after fitBody. +X driver's left, +Y up, +Z front.
export const SEAT_LIMITS = Object.freeze({ position: [[-2, 2], [-1, 3], [-2, 2]], yawDegrees: [-180, 180], avatarScale: [0.1, 2] });
export const SEAT_STEP = 0.05;
export function readSeat(value) {
  if (!value || value.schemaVersion !== 1 || Object.keys(value).length !== 4) return null;
  const { position: p, yawDegrees: y, avatarScale: k } = value;
  if (!Array.isArray(p) || p.length !== 3 || !p.every((n, i) => typeof n === 'number' && Number.isFinite(n) && n >= SEAT_LIMITS.position[i][0] && n <= SEAT_LIMITS.position[i][1])
    || !Number.isFinite(y) || y < -180 || y > 180 || !Number.isFinite(k) || k < 0.1 || k > 2) return null;
  return { schemaVersion: 1, position: [...p], yawDegrees: y, avatarScale: k };
}
export function validateSeat(value) {
  if (value === null) return null;
  const result = readSeat(value);
  if (!result) throw new Error('착석 값이 허용 범위를 벗어났습니다.');
  return result;
}

const boundsCache = new WeakMap();
const avatarSizes = new WeakMap();
/** Capture the real standing shape before any sit animation, including late-joining drivers. */
export function registerSeatAvatar(avatar) {
  avatar.root.updateWorldMatrix(true, true);
  const scale = avatar.root.scale.y || 1;
  const box = new THREE.Box3().setFromObject(avatar.root);
  const top = (box.max.y - avatar.root.getWorldPosition(new THREE.Vector3()).y) / scale;
  const hip = avatar.hipHeight() / scale;
  if (Number.isFinite(top) && Number.isFinite(hip) && top > hip && hip > 0) avatarSizes.set(avatar, { hip, height: top });
}
/** Body bounds in vehicle local space, independent of world transforms and root scale. */
export function seatBounds(body) {
  if (!body) return null;
  if (boundsCache.has(body)) return boundsCache.get(body);
  const box = new THREE.Box3();
  body.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(body.parent?.matrixWorld ?? new THREE.Matrix4()).invert();
  body.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry) return;
    mesh.geometry.computeBoundingBox();
    if (mesh.geometry.boundingBox) box.union(mesh.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)));
  });
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  if (box.isEmpty() || ![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 1e-6)) return null;
  const result = { size, origin: new THREE.Vector3(center.x, box.min.y, center.z) };
  boundsCache.set(body, result);
  return result;
}
export function seatAnchor(body, value) {
  const seat = readSeat(value), bounds = seatBounds(body);
  return seat && bounds ? new THREE.Vector3(...seat.position).multiply(bounds.size).add(bounds.origin) : null;
}
export function seatFromPoint(body, worldPoint, current) {
  const bounds = seatBounds(body);
  if (!bounds) throw new Error('차체 크기를 확인하지 못했습니다.');
  const point = body.parent ? body.parent.worldToLocal(worldPoint.clone()) : worldPoint.clone();
  const position = point.sub(bounds.origin).divide(bounds.size).toArray();
  return validateSeat({ ...(readSeat(current) ?? { schemaVersion: 1, yawDegrees: 0, avatarScale: 1 }), position });
}
/** Shared preview/local/remote hip placement. Passenger callers never invoke this. */
export function applySeat(avatar, car, value, { hip, height = 1.7 }) {
  const seat = readSeat(value), anchor = seatAnchor(car?.body, seat);
  if (!anchor) return false;
  car.root.updateWorldMatrix(true, false);
  const worldScale = car.root.getWorldScale(new THREE.Vector3());
  // 1x = standing avatar height at half the fitted body's largest dimension.
  // The server's 0.1..2 ratio therefore bounds character size against every model.
  const bounds = seatBounds(car.body);
  const modelSize = Math.max(bounds.size.x, bounds.size.y, bounds.size.z);
  ({ hip, height } = avatarSizes.get(avatar) ?? { hip, height });
  const scale = modelSize * 0.5 / height * seat.avatarScale * worldScale.y;
  const world = car.root.localToWorld(anchor);
  avatar.root.position.copy(world);
  avatar.root.position.y -= hip * scale;
  avatar.root.scale.setScalar(scale);
  const rotation = new THREE.Euler().setFromQuaternion(car.root.getWorldQuaternion(new THREE.Quaternion()), 'YXZ');
  avatar.root.rotation.y = rotation.y + seat.yawDegrees * Math.PI / 180;
  if (avatar.lodProxy) { avatar.lodProxy.position.copy(avatar.root.position); avatar.lodProxy.scale.copy(avatar.root.scale); }
  return true;
}

/** Authoritative driving pose remains on the original template seat. */
export function driverNetworkPose(car, fallback) {
  if (!readSeat(car?.body?.userData?.driverSeat) || !car.driving) return fallback;
  const [x, y, z] = car.tpl.attachment.seat, sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  const scale = car.root.scale.x;
  return { x: car.pos.x + (cos * x + sin * z) * scale,
    y: car.root.position.y + y * scale,
    z: car.pos.z + (-sin * x + cos * z) * scale };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function seatCommandValue(command, current, selected) {
  if (!command || typeof command !== 'object' || Array.isArray(command)) throw new Error('지원하지 않는 착석 명령입니다.');
  const fields = { move: ['type','axis','value'], position: ['type','value'], yaw: ['type','value','relative'], scale: ['type','value','relative'], select: ['type'], reset: ['type'], undo: ['type'], redo: ['type'], clarify: ['type'] }[command.type];
  if (!fields || Object.keys(command).length !== fields.length || fields.some(k => !Object.hasOwn(command,k))) throw new Error('지원하지 않는 착석 명령입니다.');
  if (['reset','undo','redo','clarify'].includes(command.type)) return null;
  if (command.type === 'select') {
    if (!selected) throw new Error('먼저 차체 표면을 선택하세요.');
    const point = validateSeat(selected);
    return validateSeat({ ...(current ? validateSeat(current) : point), position: point.position });
  }
  if (!current) throw new Error('먼저 차체 표면을 선택하세요.');
  const next = validateSeat(current), n = command.value;
  if (command.type === 'position') return validateSeat({ ...next, position: n });
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error('올바른 숫자가 필요합니다.');
  if (command.type === 'move') {
    const i = ['x','y','z'].indexOf(command.axis);
    if (i < 0 || Math.abs(n)>4) throw new Error('올바른 이동 축과 값이 필요합니다.');
    next.position[i] = Number((next.position[i] + n).toFixed(6));
  } else {
    if (typeof command.relative !== 'boolean') throw new Error('절대·상대 방식을 확인하세요.');
    if (Math.abs(n) > (command.type === 'yaw' ? 360 : 2)) throw new Error('변경 범위를 벗어났습니다.');
    const field = command.type === 'yaw' ? 'yawDegrees' : 'avatarScale';
    next[field] = Number((command.relative ? next[field]+n : n).toFixed(6));
    if (field === 'yawDegrees' && command.relative) next[field] = ((next[field]+180)%360+360)%360-180;
  }
  return validateSeat(next);
}
export function createSeatSession({ assetId, revision, seat, appearance, editCapability }, saveRequest, isCurrent = () => true) {
  const listeners = new Set();
  let active = true, flight = false;
  let wheels = appearance?.wheels;
  const primaryOf = a => /^#[0-9a-f]{6}$/i.test(a?.paint?.primary ?? '') ? a.paint.primary.toUpperCase() : null;
  const partsOf = a => readParts(a?.paint?.parts);
  let state = { assetId, revision, baseline: readSeat(seat), draft: readSeat(seat), primaryBaseline:primaryOf(appearance),primaryDraft:primaryOf(appearance),visualBaseline:readVisual(appearance?.visual),visualDraft:readVisual(appearance?.visual), partsBaseline:partsOf(appearance), partsDraft:partsOf(appearance), selected: null, past: [], future: [], saving: false, conflict: false, error: '', note: '' };
  const snapshot = () => ({draft:state.draft,primaryDraft:state.primaryDraft,visualDraft:state.visualDraft,partsDraft:state.partsDraft});
  const draftAppearance = () => ({schemaVersion:1,paint:{primary:state.primaryDraft, ...(state.partsDraft?{parts:state.partsDraft}:{})}, ...(wheels?{wheels}:{}), ...(state.draft?{seat:state.draft}:{}), ...(state.visualDraft?{visual:state.visualDraft}:{})});
  const emit = (patch) => {
    const edits = ['draft','baseline','saving','revision','selected','primaryDraft','visualDraft','partsDraft'].some(k => Object.hasOwn(patch,k));
    state = { ...state, ...(edits ? { chatNote: '' } : {}), ...patch }; listeners.forEach(fn => fn());
  };
  const current = () => active && isCurrent();
  const change = (value) => {
    if (!current() || state.saving || same(value, state.draft)) return;
    emit({ draft: validateSeat(value), past: [...state.past, snapshot()].slice(-100), future: [], error: '', note: '' });
  };
  const api = {
    get: () => state,
    appearance: draftAppearance,
    dirty: () => !same(state.draft,state.baseline) || state.primaryDraft!==state.primaryBaseline || !same(state.visualDraft,state.visualBaseline) || !same(state.partsDraft,state.partsBaseline),
    activate() { active = true; },
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    change,
    select(value) {
      if (!current() || state.saving) return;
      const selected = validateSeat(value);
      // A new surface selection invalidates an in-flight interpretation even
      // when it equals the current draft (the previous selected target may differ).
      emit({ selected });
      change(selected);
    },
    command(command, automatic = null, selected = state.selected) {
      if (VISUAL_TYPES.includes(command?.type)) {
        if (!current() || state.saving) return;
        if (!editCapability) throw new Error('외형 편집이 비활성화되어 있습니다.');
        const next=visualCommandValue(command,state.primaryDraft,state.visualDraft,editCapability,state.partsDraft);
        if (next.primary===state.primaryDraft && same(next.visual,state.visualDraft) && same(next.parts,state.partsDraft)) return;
        emit({primaryDraft:next.primary,visualDraft:next.visual,partsDraft:next.parts,past:[...state.past,snapshot()].slice(-100),future:[],error:'',note:''});
        return;
      }
      const next = seatCommandValue(command, state.draft ?? automatic, selected);
      if (command.type === 'undo') api.undo();
      else if (command.type === 'redo') api.redo();
      else if (command.type !== 'clarify') change(next);
    },
    async chat(text, request, automatic = null, selected = state.selected) {
      if (!current() || state.saving || flight) return null;
      if (!text.trim() || text.length > 400) throw new Error('명령은 1~400자로 입력하세요.');
      flight = true;
      emit({ chatPending: true, chatNote: '' });
      const snapshot = state, id = randomId();
      try {
        const reply = await request(assetId, { requestId: id, text, current: state.draft ?? automatic, selected, ...(editCapability?{appearance:draftAppearance()}:{}) });
        if (!current()) return null;
        if (state !== snapshot) { emit({ chatNote: '편집 상태가 바뀌어 이전 채팅 응답을 적용하지 않았습니다.' }); return null; }
        if (!reply || reply.vehicleAssetId !== assetId || reply.requestId !== id) throw new Error('채팅 응답 대상을 확인하지 못했습니다.');
        if (reply.status !== 'ok') throw new Error('LLM 연결 또는 응답을 확인하지 못했습니다. 수동 편집은 계속 사용할 수 있습니다.');
        api.command(reply.command, automatic, selected);
        emit({ chatNote: reply.command.type === 'clarify' ? (editCapability ? '위치가 모호하거나 이 모델에서 식별할 수 없는 외형입니다. 착석 위치는 표면을 선택해 주세요. 새 부품 생성과 형상 재생성은 지원하지 않습니다.' : '위치가 모호하거나 지원하지 않는 요청입니다. 차체 표면을 선택하고 착석 위치·방향·크기로 요청하세요. 실제 cm는 지원하지 않습니다.') : '미리보기에 적용했습니다. 확정하려면 저장하세요.' });
        return reply;
      } catch (error) {
        if (current() && state === snapshot) emit({ chatNote: error.message || '채팅 수정에 실패했습니다.' });
        return null;
      } finally { flight = false; if (current()) emit({ chatPending: false }); }
    },
    reset: () => change(null),
    undo() { if (!current() || state.saving || !state.past.length) return; emit({ ...state.past.at(-1), past: state.past.slice(0, -1), future: [snapshot(), ...state.future], note: '' }); },
    redo() { if (!current() || state.saving || !state.future.length) return; emit({ ...state.future[0], past: [...state.past, snapshot()], future: state.future.slice(1), note: '' }); },
    cancel() { if (!current() || state.saving) return; emit({ draft: state.baseline, primaryDraft:state.primaryBaseline, visualDraft:state.visualBaseline, partsDraft:state.partsBaseline, past: [], future: [], error: '', note: '' }); },
    // Requery adopts only the server baseline. The user's conflicting draft remains visible.
    rebase(result) { if (!current() || state.saving || result.vehicleAssetId !== assetId || !Number.isSafeInteger(result.appearanceRevision) || result.appearanceRevision < state.revision) return; wheels=result.appearance?.wheels; emit({ revision: result.appearanceRevision, baseline: readSeat(result.appearance?.seat),primaryBaseline:primaryOf(result.appearance),visualBaseline:readVisual(result.appearance?.visual),partsBaseline:partsOf(result.appearance), past: [], future: [], conflict: false, error: '', note: '최신 저장 상태를 확인했습니다. 초안을 검토하고 다시 저장하세요.' }); },
    dispose() { active = false; listeners.clear(); },
    async save() {
      if (!current() || state.saving || state.conflict || !api.dirty()) return null;
      const draft = validateSeat(state.draft);
      emit({ saving: true, error: '', note: '' });
      try {
        const sentAppearance=draftAppearance();
        const result = await saveRequest(assetId, state.revision, draft, ...(editCapability?[sentAppearance]:[]));
        if (!current()) return null;
        if (result.vehicleAssetId !== assetId || result.appearanceRevision !== state.revision + 1 || !same(readSeat(result.appearance?.seat), draft)) throw new Error('저장 응답을 확인하지 못했습니다. 다시 조회하세요.');
        if(editCapability && (primaryOf(result.appearance)!==state.primaryDraft || !same(readVisual(result.appearance?.visual),state.visualDraft) || !same(partsOf(result.appearance),state.partsDraft))) throw new Error('외형 저장 응답을 확인하지 못했습니다. 초안을 유지합니다.');
        emit({ baseline: draft, draft, primaryBaseline:state.primaryDraft,visualBaseline:state.visualDraft,partsBaseline:state.partsDraft, revision: result.appearanceRevision, past: [], future: [], saving: false, note: '저장했습니다.' });
        return result;
      } catch (error) {
        if (current()) emit({ saving: false, conflict: error?.code === 'APPEARANCE_REVISION_CONFLICT', error: error?.code === 'APPEARANCE_REVISION_CONFLICT' ? '다른 창에서 먼저 저장했습니다. 최신 상태를 다시 조회하세요. 초안은 유지됩니다.' : (error.message || '저장하지 못했습니다.') });
        return null;
      }
    },
  };
  return api;
}
