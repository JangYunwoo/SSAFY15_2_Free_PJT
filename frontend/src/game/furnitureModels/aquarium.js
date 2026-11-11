// 집 수족관 3종 (작은 · 중간 · 큰): 받침장 · 유리 수조 · 물 · 모래 · 수초 · 뚜껑 조명
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js). 물 공간 크기는 aquariumSwim.AQUARIUMS (서버 수용량과 같은 표)
//  물고기는 집에 들어갈 때 수족관 API 로 받은 목록을 setFish(list) 로 넣는다 (interior.setAquariumFish).
//  헤엄은 userData.tick(t, viewer): 멀면 덜 자주 움직이고, 아주 멀면 물고기를 숨긴다 (aquariumLod)
import { THREE, box, cylinder, toonMat, glass, glowMat } from './kit.js';
import { AQUARIUMS, fishPose, fishSize, fishHabit, fishSlots, swimLanes, seedOf, aquariumLod, GRADE_GLOW } from '../aquariumSwim.js';
import { aquariumFishModel } from '../aquariumFish.js';

const _world = new THREE.Vector3();

// 모형을 못 만들 때(모르는 어종 · 오류) 쓰는 기본 물고기: 몸(구) + 꼬리(원뿔), 머리 = +X
export function fallbackFish(color = '#f2a65a') {
  const g = new THREE.Group();
  const mat = toonMat(color);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), mat);
  body.scale.set(1, 0.55, 0.32); g.add(body);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.45, 8), mat);
  tail.rotation.z = Math.PI / 2; tail.position.x = -0.62; g.add(tail);
  g.userData.fallback = true;
  return g;
}

// 어종 모형 (aquariumFish.js: 낚을 때 보는 그림체 · 모든 어종 · 체형). 못 만들면 기본 물고기
function fishModel(f, habit) {
  try {
    return aquariumFishModel(f, habit);
  } catch {
    const g = fallbackFish(f.color || '#f2a65a');
    g.scale.setScalar(1 / 1.35); // 기본 물고기 길이 약 1.35 (몸 1 + 꼬리) → 1
    g.userData.dims = { x: 1, y: 0.41, z: 0.24 };
    return g;
  }
}

// 칸 수까지만 그림 (큰 물고기는 여러 칸) — 서버가 막지만 화면도 넘치게 그리지 않음
function fitSlots(list, capacity) {
  const out = [];
  let used = 0;
  for (const f of list) {
    const n = fishSlots(Number(f.lengthCm) || 0);
    if (used + n > capacity) continue;
    used += n;
    out.push(f);
  }
  return out;
}

function build(g, item) {
  const spec = AQUARIUMS[item.id] || AQUARIUMS.aquarium_small;
  const { inner } = spec;
  const [wood, waterColor, sand] = item.colors || ['#3a3f46', '#7fd0e8', '#e8d9a8'];
  const W = inner.w + 0.08, D = inner.d + 0.08;
  // 받침장
  box(W + 0.06, inner.y0 - 0.04, D + 0.06, wood, 0, (inner.y0 - 0.04) / 2, 0, g);
  box(W + 0.1, 0.04, D + 0.1, wood, 0, inner.y0 - 0.02, 0, g);
  // 모래 · 물 · 유리
  box(inner.w, 0.05, inner.d, sand, 0, inner.y0 + 0.025, 0, g);
  const water = new THREE.Mesh(new THREE.BoxGeometry(inner.w, inner.h * 0.92, inner.d),
    toonMat({ color: waterColor, transparent: true, opacity: 0.28, depthWrite: false }));
  water.position.set(0, inner.y0 + inner.h * 0.46 + 0.02, 0); g.add(water);
  const pane = new THREE.Mesh(new THREE.BoxGeometry(W, inner.h + 0.06, D), glass('#dff4fa', 0.18));
  pane.position.set(0, inner.y0 + inner.h / 2 + 0.03, 0); g.add(pane);
  // 뚜껑 + 은은한 조명
  box(W + 0.02, 0.05, D + 0.02, wood, 0, inner.y0 + inner.h + 0.085, 0, g);
  box(W * 0.8, 0.012, D * 0.5, glowMat('#e9fbff', 0.6), 0, inner.y0 + inner.h + 0.055, 0, g);
  // 수초 · 돌
  const n = Math.max(2, Math.round(inner.w * 3));
  for (let i = 0; i < n; i++) {
    const x = -inner.w / 2 + 0.08 + (i + 0.5) * (inner.w - 0.16) / n, z = -inner.d / 2 + 0.07 + (i % 2) * 0.05;
    cylinder(0.012, 0.02, inner.h * (0.45 + 0.3 * ((i * 37) % 5) / 5), i % 2 ? '#3f9a5a' : '#5bb86e', x, inner.y0 + 0.05 + inner.h * 0.25, z, g, 6);
  }
  box(0.12, 0.07, 0.1, '#8a8e96', inner.w * 0.28, inner.y0 + 0.08, inner.d * 0.18, g);

  const school = new THREE.Group();
  g.add(school);
  let fish = [];
  let frame = 0;

  // 물고기 넣기 (집 수족관 API 목록 중 이 수조 몫). 예전 물고기는 치움 (모양 · 재질은 어종마다 같이 쓰므로 버리지 않음)
  g.userData.setFish = (list = []) => {
    school.clear();
    fish = fitSlots(list, spec.capacity).map((f) => {
      const holder = new THREE.Group();
      const habit = fishHabit(f.shape);
      const model = fishModel(f, habit);
      const size = fishSize(f.lengthCm, inner, model.userData.dims, habit);
      const outer = new THREE.Group(); // 모형 안쪽 크기(1/1.24 등)는 그대로 두고 바깥에서 실제 길이로
      outer.scale.setScalar(size.length);
      outer.add(model);
      holder.add(outer);
      const glowColor = GRADE_GLOW[f.grade];
      if (glowColor) { // 높은 등급은 몸 둘레에 은은한 빛 (몸을 가리지 않게 몸 높이 정도 · 옅게)
        const glow = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.03, size.height * 0.45), 10, 8),
          toonMat({ color: glowColor, emissive: glowColor, emissiveIntensity: 0.8, transparent: true, opacity: 0.16, depthWrite: false }));
        glow.scale.x = Math.max(1, size.length / Math.max(size.height, 1e-6) * 0.8);
        holder.add(glow);
      }
      holder.userData = { id: f.id, size, habit, seed: seedOf(f.id), fallback: !!model.userData.fallback, animateSwim: model.userData.animateSwim };
      school.add(holder);
      return holder;
    });
    const lanes = swimLanes(fish.map((h) => h.userData));
    fish.forEach((h, i) => { h.userData.lane = lanes[i]; });
    g.userData.fishCount = fish.length;
    place(0, true);
  };
  g.userData.fishCount = 0;

  function place(t) {
    for (const h of fish) {
      const p = fishPose(h.userData.seed, t, inner, h.userData.size, h.userData.habit, h.userData.lane);
      h.position.set(p.x, p.y, p.z);
      h.rotation.y = p.heading;
      h.userData.animateSwim?.(t, h.userData.seed);
    }
  }

  // viewer: 카메라 · 플레이어 위치 (THREE.Vector3). 멀면 4프레임에 한 번 · 아주 멀면 물고기 숨김
  g.userData.tick = (t, viewer) => {
    if (!fish.length) return;
    let lod = 'full';
    if (viewer) { g.getWorldPosition(_world); lod = aquariumLod(_world.distanceTo(viewer)); }
    g.userData.lod = lod;
    school.visible = lod !== 'hidden';
    if (lod === 'hidden') return;
    frame = (frame + 1) % 4;
    if (lod === 'slow' && frame !== 0) return;
    place(t);
  };
}

export const AQUARIUM_MODELS = {
  aquarium_small: build,
  aquarium_medium: build,
  aquarium_large: build,
};
