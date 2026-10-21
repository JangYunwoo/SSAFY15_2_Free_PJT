import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeBody, makeWheel } from '../src/game/car.js';
import { buildCustomizedBody, conformTargets } from '../src/vehicle/vehicleAppearance.js';
import { compositeBoth } from '../src/vehicle/compositor.js';
import { defaultCustomization } from '../src/vehicle/customization.js';
import { sharedJson, template, VEHICLE } from './vehicleTestUtil.js';

const POSES = sharedJson('fixtures/three-poses.v1.json');
const MANIFEST = sharedJson('templates/seoul-car.v1.json');
const tags = (root) => { const out = []; root.traverse((o) => { if (o.isMesh) out.push(o.userData.meshTag); }); return out; };

// 단색 업로드 decal: 색으로 decal 을 알아본다
const solid = (w, h, rgb) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) data.set([...rgb, 255], i * 4); return { width: w, height: h, data, tint: 'none' }; };
const ID = { green: 'aaaaaaaa-0000-4000-8000-00000000000a', blue: 'aaaaaaaa-0000-4000-8000-00000000000b', yellow: 'aaaaaaaa-0000-4000-8000-00000000000c' };
const UPLOADS = new Map([[ID.green, solid(240, 60, [0, 255, 0])], [ID.blue, solid(60, 60, [0, 0, 255])], [ID.yellow, solid(240, 60, [255, 255, 0])]]);
const up = (id, o) => ({ ref: { kind: 'upload', fileId: id }, flipX: false, opacity: 1, rotation: 0, ...o });
const GREEN = up(ID.green, { side: 'left', x: 0.5, y: 0.6, scale: 0.3, rotation: 15 });
const BLUE = up(ID.blue, { side: 'left', x: 0.6, y: 0.652, scale: 0.05 });
const YELLOW = up(ID.yellow, { side: 'right', x: 0.45, y: 0.6, scale: 0.3, rotation: -15 });
const docWith = (decals) => ({ ...defaultCustomization(VEHICLE), bodyColor: '#808080', secondaryColor: '#808080', decals });
const CLASS = {
  green: ([r, g, b]) => g >= 200 && r <= 40 && b <= 40,
  blue: ([r, g, b]) => b >= 200 && r <= 40 && g <= 40,
  yellow: ([r, g, b]) => r >= 200 && g >= 200 && b <= 40,
};

async function built(decals) {
  const T = await template();
  const doc = docWith(decals), sides = compositeBoth(T, doc, { uploads: UPLOADS });
  const body = buildCustomizedBody(T, doc, sides);
  body.updateMatrixWorld(true);
  return { T, doc, sides, body };
}

// ---------- 태그·재질 ----------
test('default car meshes carry manifest mesh tags without changing the look', () => {
  const g = makeBody('#ff8fa3');
  assert.deepEqual(tags(g), ['body', 'body', 'body', 'secondary', 'protected-glass', 'interior', 'protected-light', 'protected-light', 'protected-light', 'protected-light']);
  for (const t of tags(g)) assert.ok(MANIFEST.meshTags.includes(t));
  assert.deepEqual(tags(makeWheel(0.28)), ['protected-wheel', 'protected-wheel']);
});

test('body colour goes only to body meshes; secondary gets its colour; glass, lights, seat, wheels untouched', async () => {
  const T = await template();
  const doc = { ...docWith([]), bodyColor: '#12AB34', secondaryColor: '#FEDCBA' };
  const g = buildCustomizedBody(T, doc, compositeBoth(T, doc));
  const ref = makeBody('#ff8fa3'), refMeshes = [], meshes = [];
  ref.traverse((o) => o.isMesh && refMeshes.push(o)); g.traverse((o) => o.isMesh && meshes.push(o));
  const want = new THREE.Color('#12AB34'), sec = new THREE.Color('#FEDCBA');
  for (const [i, m] of meshes.entries()) {
    const tag = m.userData.meshTag;
    if (tag === 'body') assert.ok(m.material.color.equals(want), 'unsoftened body colour');
    else if (tag === 'secondary') assert.ok(m.material.color.equals(sec));
    else if (!tag.startsWith('decal-surface-')) {
      // 유리·등·좌석: 기본 차와 같은 재질 값
      const r = refMeshes[i];
      assert.equal(r.userData.meshTag, tag);
      assert.equal(m.material.type, r.material.type);
      assert.ok(m.material.color.equals(r.material.color), tag);
      assert.equal(m.material.opacity, r.material.opacity);
      assert.equal(m.material.transparent, r.material.transparent);
    }
  }
  // 차체색 재질은 기본 차와 공유하지 않는다 (toonMat 캐시를 오염시키지 않음)
  const refBody = refMeshes.find((m) => m.userData.meshTag === 'body').material;
  assert.notEqual(meshes.find((m) => m.userData.meshTag === 'body').material, refBody);
  assert.ok(!refBody.color.equals(want));
});

test('decal surfaces follow manifest material, texture and render order exactly', async () => {
  const { body, sides } = await built([GREEN]);
  const surf = [];
  body.traverse((o) => o.isMesh && o.userData.meshTag?.startsWith('decal-surface-') && surf.push(o));
  assert.deepEqual(surf.map((m) => m.userData.meshTag), ['decal-surface-left', 'decal-surface-right']);
  const M = MANIFEST.surface3d.material;
  for (const m of surf) {
    const mat = m.material, tex = mat.map;
    assert.equal(mat.type, 'MeshToonMaterial');
    assert.equal(mat.transparent, M.transparent); assert.equal(mat.alphaTest, M.alphaTest); assert.equal(mat.depthWrite, M.depthWrite);
    assert.equal(mat.depthTest, M.depthTest); assert.equal(mat.polygonOffset, true);
    assert.equal(mat.polygonOffsetFactor, -2); assert.equal(mat.polygonOffsetUnits, -2);
    assert.equal(mat.side, THREE.FrontSide);
    assert.ok(mat.color.equals(new THREE.Color('#ffffff')));
    assert.equal(m.renderOrder, 2);
    assert.equal(tex.flipY, true); assert.equal(tex.colorSpace, THREE.SRGBColorSpace);
    assert.equal(tex.minFilter, THREE.LinearFilter); assert.equal(tex.magFilter, THREE.LinearFilter); assert.equal(tex.generateMipmaps, false);
    assert.equal(tex.image.width, 1024); assert.equal(tex.image.height, 512);
  }
  // 같은 합성 버퍼를 그대로 씀
  const left = surf[0].material.map.image.data;
  assert.equal(left.buffer, sides.left.buffer);
});

test('every decal surface vertex sits minGap..maxGap off the body along its normal', async () => {
  const { body } = await built([]);
  const targets = conformTargets(body), { minGapM, maxGapM } = POSES.surfaceChecks;
  const ray = new THREE.Raycaster(), p = new THREE.Vector3();
  for (const side of ['left', 'right']) {
    const mesh = body.children.find((o) => o.userData.meshTag === `decal-surface-${side}`);
    const n = new THREE.Vector3(...MANIFEST.surface3d.sides[side].normal), dir = n.clone().negate();
    const pos = mesh.geometry.attributes.position;
    assert.ok(pos.count > 1000, `${side} has ${pos.count} vertices`);
    let worst = [Infinity, -Infinity];
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      ray.set(p, dir); ray.far = 1;
      const hit = ray.intersectObjects(targets, false)[0];
      assert.ok(hit, `${side} vertex ${i} floats over nothing`);
      worst = [Math.min(worst[0], hit.distance), Math.max(worst[1], hit.distance)];
    }
    assert.ok(worst[0] >= minGapM && worst[1] <= maxGapM, `${side} gap ${worst}`);
    // u·v 는 0..1, 앞면은 바깥(법선) 쪽
    const uv = mesh.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1);
    const nrm = new THREE.Vector3(), tri = new THREE.Triangle();
    const idx = mesh.geometry.index;
    let facing = 0;
    for (let t = 0; t < idx.count; t += 3) {
      tri.setFromAttributeAndIndices(pos, idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)).getNormal(nrm);
      if (nrm.dot(n) > 0) facing++;
    }
    assert.equal(facing, idx.count / 3, `${side}: every triangle faces outward`);
  }
});

test('FrontSide: a decal surface cannot be seen from the opposite side (through the car)', async () => {
  const { body } = await built([GREEN]);
  const left = body.children.find((o) => o.userData.meshTag === 'decal-surface-left');
  const ray = new THREE.Raycaster();
  ray.set(new THREE.Vector3(-5, 0.513, 0.0123), new THREE.Vector3(1, 0, 0)); // 오른쪽 바깥에서 왼쪽 면 뒤를 봄
  assert.equal(ray.intersectObject(left, false).length, 0);
  ray.set(new THREE.Vector3(5, 0.513, 0.0123), new THREE.Vector3(-1, 0, 0));
  assert.equal(ray.intersectObject(left, false).length, 1);
});

// ---------- raycast "screenshot" (조명 없는 화면: 맞은 mesh 와 decal UV 로 색을 읽음) ----------
const { width: RW, height: RH } = POSES.resolution;
function cameraFor(pose) {
  const c = POSES.camera, cam = new THREE.PerspectiveCamera(c.fov, RW / RH, c.near, c.far);
  cam.position.set(...pose.position); cam.lookAt(new THREE.Vector3(...c.target)); cam.updateMatrixWorld(true);
  return cam;
}
const ndc = (x, y) => new THREE.Vector2(((x + 0.5) / RW) * 2 - 1, -(((y + 0.5) / RH) * 2 - 1));
const texel = (rgba, u, v) => { const px = Math.min(1023, Math.floor(u * 1024)), py = Math.min(511, Math.floor(v * 512)), o = (py * 1024 + px) * 4; return [...rgba.subarray(o, o + 4)]; };

// 이상적인 평면(차체 옆면 + 0.003 m)에 2D 합성 결과를 붙였을 때의 화면 (가림 없음)
function idealShot(cam, sides, side) {
  const out = new Map(), ray = new THREE.Raycaster(), s = side === 'left' ? 1 : -1;
  const plane = new THREE.Plane(new THREE.Vector3(s, 0, 0), -0.753), hit = new THREE.Vector3();
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    ray.setFromCamera(ndc(x, y), cam);
    if (ray.ray.direction.x * s >= 0 || !ray.ray.intersectPlane(plane, hit)) continue;
    const u = (hit.z + 1.3) / 2.6, v = (1.3 - hit.y) / 1.3;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
    const c = texel(sides[side], u, v);
    if (c[3] >= 128) out.set(y * RW + x, c);
  }
  return out;
}
// 실제 mesh 에 쏜 화면 (window 안 픽셀만)
function meshShot(cam, body, sides, pixels) {
  const out = new Map(), ray = new THREE.Raycaster();
  for (const k of pixels) {
    ray.setFromCamera(ndc(k % RW, Math.floor(k / RW)), cam);
    for (const h of ray.intersectObject(body, true)) {
      const tag = h.object.userData.meshTag;
      if (tag?.startsWith('decal-surface-')) {
        const c = texel(sides[tag.slice(14)], h.uv.x, 1 - h.uv.y);
        if (c[3] < 128) continue; // alphaTest 0.5 밖은 뚫고 지나감
        out.set(k, { tag, color: c });
      } else out.set(k, { tag, color: null });
      break;
    }
  }
  return out;
}
const windowAround = (keys, margin = 6) => {
  let x0 = RW, y0 = RH, x1 = -1, y1 = -1;
  for (const k of keys) { const x = k % RW, y = Math.floor(k / RW); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const out = [];
  for (let y = Math.max(0, y0 - margin); y <= Math.min(RH - 1, y1 + margin); y++) for (let x = Math.max(0, x0 - margin); x <= Math.min(RW - 1, x1 + margin); x++) out.push(y * RW + x);
  return out;
};
// 덩어리 통계: 중심 · √넓이 · 주축 각도(y 아래, 시계 +, -90..90)
function blob(keys) {
  let n = 0, sx = 0, sy = 0;
  for (const k of keys) { n++; sx += k % RW; sy += Math.floor(k / RW); }
  const cx = sx / n, cy = sy / n;
  let a = 0, b = 0, c = 0;
  for (const k of keys) { const dx = (k % RW) - cx, dy = Math.floor(k / RW) - cy; a += dx * dx; b += dx * dy; c += dy * dy; }
  return { n, cx, cy, size: Math.sqrt(n), angle: (0.5 * Math.atan2(2 * b, a - c) * 180) / Math.PI };
}
const pick = (shot, cls, getColor = (v) => v) => [...shot].filter(([, v]) => { const c = getColor(v); return c && CLASS[cls](c); }).map(([k]) => k);

for (const pose of POSES.poses) {
  test(`raycast screenshot ${pose.name}: decal side, centre, size, rotation and z-order match the 2D composite`, async () => {
    const { body, sides } = await built([GREEN, BLUE, YELLOW]);
    const cam = cameraFor(pose), tol = POSES.tolerance;
    const side = pose.expectVisibleSide, other = side === 'left' ? 'right' : 'left';
    const main = side === 'left' ? 'green' : 'yellow', hidden = side === 'left' ? 'yellow' : 'green';
    const ideal = idealShot(cam, sides, side);
    const want = pick(ideal, main);
    assert.ok(want.length > 150, `ideal ${main} blob too small (${want.length})`);
    const ghost = pick(idealShot(cam, sides, other), hidden); // 반대 면 decal 이 (보인다면) 있을 자리
    const shot = meshShot(cam, body, sides, [...new Set([...windowAround(want), ...windowAround(ghost)])]);
    const got = pick(shot, main, (v) => v.color);
    // 보이는 면만 보인다
    for (const k of got) assert.equal(shot.get(k).tag, `decal-surface-${side}`);
    assert.equal(pick(shot, hidden, (v) => v.color).length, 0, `${hidden} decal on the far side must not show`);
    const A = blob(want), B = blob(got);
    assert.ok(Math.hypot(A.cx - B.cx, A.cy - B.cy) <= tol.decalCenterPx, `centre ${A.cx},${A.cy} vs ${B.cx},${B.cy}`);
    assert.ok(Math.abs(B.size / A.size - 1) <= tol.relativeSize, `size ${A.size} vs ${B.size}`);
    assert.ok(Math.abs(A.angle - B.angle) <= tol.rotationDeg, `angle ${A.angle} vs ${B.angle}`);
    // 옆에서 정면으로 볼 때: left 면은 거울상(시계 15° → 화면 -15°), right 면은 그대로(-15° → -15°)
    if (pose.name.endsWith('-side')) assert.ok(Math.abs(B.angle + 15) <= tol.rotationDeg, `${pose.name} screen angle ${B.angle}`);
    if (side === 'left') {
      // z-order: 파랑이 초록 위. 파랑 덩어리가 보이고, 그 중심 픽셀은 초록이 아니라 파랑
      const blue = pick(shot, 'blue', (v) => v.color), idealBlue = pick(ideal, 'blue');
      assert.ok(blue.length > 4 && idealBlue.length > 4);
      const bb = blob(blue), ib = blob(idealBlue);
      assert.ok(Math.hypot(bb.cx - ib.cx, bb.cy - ib.cy) <= tol.decalCenterPx);
      const centre = Math.round(bb.cy) * RW + Math.round(bb.cx);
      assert.ok(CLASS.blue(shot.get(centre).color));
    }
    // 2D 와 3D 색이 같음: 두 화면 모두 decal 안쪽(이웃 8칸까지 decal)인 픽셀은 채널 차이가 허용치 안
    let compared = 0;
    const inG = new Set(got), inW = new Set(want);
    const inner = (k) => [-RW - 1, -RW, -RW + 1, -1, 1, RW - 1, RW, RW + 1].every((d) => inG.has(k + d) && inW.has(k + d));
    for (const k of got) if (inW.has(k) && inner(k)) {
      const d = Math.max(...[0, 1, 2].map((c) => Math.abs(ideal.get(k)[c] - shot.get(k).color[c])));
      assert.ok(d <= tol.colorMaxChannelDelta, `colour delta ${d}`);
      compared++;
    }
    assert.ok(compared > 100);
  });
}

test('z-order reversed in JSON flips which decal is on top in 3D too', async () => {
  const { body, sides } = await built([BLUE, GREEN]);
  const cam = cameraFor(POSES.poses[0]);
  const want = pick(idealShot(cam, sides, 'left'), 'green');
  const shot = meshShot(cam, body, sides, windowAround(want));
  assert.equal(pick(shot, 'blue', (v) => v.color).length, 0);
  assert.ok(pick(shot, 'green', (v) => v.color).length > 150);
});
