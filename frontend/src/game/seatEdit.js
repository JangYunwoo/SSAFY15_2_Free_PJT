import * as THREE from 'three';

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
export function createSeatSession({ assetId, revision, seat }, saveRequest, isCurrent = () => true) {
  const listeners = new Set();
  let active = true;
  let state = { assetId, revision, baseline: readSeat(seat), draft: readSeat(seat), past: [], future: [], saving: false, conflict: false, error: '', note: '' };
  const emit = (patch) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };
  const current = () => active && isCurrent();
  const change = (value) => {
    if (!current() || state.saving || same(value, state.draft)) return;
    emit({ draft: validateSeat(value), past: [...state.past, state.draft].slice(-100), future: [], error: '', note: '' });
  };
  return {
    get: () => state,
    activate() { active = true; },
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    change,
    reset: () => change(null),
    undo() { if (!current() || state.saving || !state.past.length) return; emit({ draft: state.past.at(-1), past: state.past.slice(0, -1), future: [state.draft, ...state.future], note: '' }); },
    redo() { if (!current() || state.saving || !state.future.length) return; emit({ draft: state.future[0], past: [...state.past, state.draft], future: state.future.slice(1), note: '' }); },
    cancel() { if (state.saving) return; emit({ draft: state.baseline, past: [], future: [], error: '', note: '' }); },
    // Requery adopts only the server baseline. The user's conflicting draft remains visible.
    rebase(result) { if (!current() || state.saving || result.vehicleAssetId !== assetId || !Number.isSafeInteger(result.appearanceRevision) || result.appearanceRevision < state.revision) return; emit({ revision: result.appearanceRevision, baseline: readSeat(result.appearance?.seat), past: [], future: [], conflict: false, error: '', note: '최신 저장 상태를 확인했습니다. 초안을 검토하고 다시 저장하세요.' }); },
    dispose() { active = false; listeners.clear(); },
    async save() {
      if (!current() || state.saving || state.conflict || same(state.draft, state.baseline)) return null;
      const draft = validateSeat(state.draft);
      emit({ saving: true, error: '', note: '' });
      try {
        const result = await saveRequest(assetId, state.revision, draft);
        if (!current()) return null;
        if (result.vehicleAssetId !== assetId || result.appearanceRevision !== state.revision + 1 || !same(readSeat(result.appearance?.seat), draft)) throw new Error('저장 응답을 확인하지 못했습니다. 다시 조회하세요.');
        emit({ baseline: draft, draft, revision: result.appearanceRevision, past: [], future: [], saving: false, note: '저장했습니다.' });
        return result;
      } catch (error) {
        if (current()) emit({ saving: false, conflict: error?.code === 'APPEARANCE_REVISION_CONFLICT', error: error?.code === 'APPEARANCE_REVISION_CONFLICT' ? '다른 창에서 먼저 저장했습니다. 최신 상태를 다시 조회하세요. 초안은 유지됩니다.' : (error.message || '저장하지 못했습니다.') });
        return null;
      }
    },
  };
}
