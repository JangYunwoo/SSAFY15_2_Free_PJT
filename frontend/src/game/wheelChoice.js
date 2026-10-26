import * as THREE from 'three';
import { makeWheel } from './car.js';

// ============================================================
//  바퀴 선택 정책 (4단계): 자동 선택 · 생성된 바퀴 유지 · 안정적인 기본 바퀴
//  - GLB 장면 extras.seoulislandVehicle 이 정본: { wheels, body, wheelMask }
//      body 'model'    AI 가 만든 차체. 바퀴가 차체와 한 몸 → worker 가 바퀴 자리 정점(_SI_WHEEL_0)과 축(axles)을 표시
//      body 'template' 안정적인 기본 차체 (바퀴 형태가 불안정해 대신 만든 것) → 이미 기본 바퀴
//      표시 없음        예전 GLB → 예전 규칙 그대로 (wheels:'template' 이면 템플릿 바퀴, 아니면 GLB 바퀴)
//  - 기본 바퀴를 고르면: 이 차의 재질만 복제해 바퀴 원통 안쪽을 셰이더로 잘라 내고, 같은 축 자리에 기본 바퀴를 단다
//    기본 바퀴는 그 메시의 자식이라 fitBody · 섬 · 다른 주민 · 미리보기 어디서나 같은 자리에 보인다
//  - 바퀴가 두 벌 보이거나 하나도 안 보이는 경우를 만들지 않는다: 숨길 수 없으면 기본 바퀴를 고를 수 없음
//  - 겉모습만 바꾼다: 차 성능 · 충돌 크기 · 좌석 자리는 서버 템플릿 그대로 (car.tpl 을 건드리지 않음)
// ============================================================

export const WHEEL_ATTRIBUTE = '_SI_WHEEL_0';
const GEOMETRY_ATTRIBUTE = '_si_wheel_0'; // GLTFLoader 는 모르는 속성 이름을 소문자로 바꿔 둠

export const WHEEL_LABEL = {
  auto: '자동 선택',
  generated: '생성된 바퀴 유지',
  default: '안정적인 기본 바퀴',
};
export const WHEEL_HELP = {
  auto: '차에 맞는 쪽을 알아서 골라요.',
  generated: 'AI 가 그린 바퀴 모양을 그대로 써요.',
  default: '섬의 기본 바퀴로 바꿔 끼워요. 속도 · 크기는 그대로예요.',
};

/** GLB 장면에서 바퀴 정보 읽기 (모델 하나에 한 번) */
export function wheelInfo(root) {
  let declared = null;
  root?.traverse?.((o) => { if (!declared && o.userData?.seoulislandVehicle) declared = o.userData.seoulislandVehicle; });
  const meshes = [];
  root?.traverse?.((o) => { if (o.isMesh && o.geometry?.attributes?.[GEOMETRY_ATTRIBUTE]) meshes.push(o); });
  const mask = declared?.wheelMask;
  const axles = Array.isArray(mask?.axles) ? mask.axles.filter((a) => [a?.z, a?.y, a?.r].every(Number.isFinite) && a.r > 0) : [];
  return {
    legacy: !declared,
    declared: declared?.wheels ?? null,
    body: declared?.body ?? null,
    // 숨길 수 있다: 선언 ok · 속성 있음 · 축 둘 · 폭 숫자 (하나라도 아니면 기본 바퀴 불가)
    swappable: mask?.ok === true && mask?.attribute === WHEEL_ATTRIBUTE && meshes.length > 0 && axles.length === 2 && Number.isFinite(mask?.trackHalf),
    confident: mask?.ok === true && mask?.runs === 2,
    axles,
    trackHalf: Number(mask?.trackHalf) || 0,
  };
}

/**
 * 고른 방식(choice) → 실제로 보일 바퀴 (순수 함수 · 테스트)
 *  mode: 'generated' GLB 바퀴 · 'default' 바퀴 자리 숨기고 기본 바퀴 · 'template' 차체만 GLB → 섬 템플릿 바퀴
 *  options: 고를 수 있는 방식 · reason: 자동 선택 결과 이유(사용자 말)
 */
export function resolveWheels(info, choice = 'auto') {
  // GLB 에 바퀴가 없다고 선언(차체만) → 섬 템플릿 바퀴 한 벌. 차체 출처와 상관없이 먼저 본다
  if (info.declared === 'template') return { mode: 'template', choice: 'auto', options: ['auto'], reason: '이전에 만든 자동차라 안정적인 기본 바퀴를 사용해요.' };
  if (info.legacy || (info.body !== 'model' && info.body !== 'template')) {
    return { mode: 'generated', choice: 'auto', options: ['auto'], reason: '이전에 만든 자동차라 원래 바퀴를 그대로 써요.' };
  }
  if (info.body === 'template') {
    return { mode: 'generated', choice: 'auto', options: ['auto'], reason: '바퀴 형태가 불안정해 기본 바퀴를 사용해요.' };
  }
  // AI 차체
  if (!info.swappable) {
    return { mode: 'generated', choice: choice === 'generated' ? 'generated' : 'auto', options: ['auto', 'generated'],
      reason: '생성된 바퀴가 차체와 한 몸이라 그대로 써요.', blocked: { default: '이 자동차는 바퀴를 따로 떼어 낼 수 없어서 기본 바퀴로 바꿀 수 없어요.' } };
  }
  const options = ['auto', 'generated', 'default'];
  if (choice === 'generated') return { mode: 'generated', choice, options, reason: '고른 대로 생성된 바퀴를 써요.' };
  if (choice === 'default') return { mode: 'default', choice, options, reason: '고른 대로 안정적인 기본 바퀴를 써요.' };
  return info.confident
    ? { mode: 'generated', choice: 'auto', options, reason: '생성된 바퀴가 안정적이어서 그대로 사용해요.' }
    : { mode: 'default', choice: 'auto', options, reason: '바퀴 형태가 불안정해 기본 바퀴를 사용해요.' };
}

// ---------- three.js ----------
//  기본 바퀴: 지오메트리는 그대로(캐시 공유) 두고, 이 차의 재질만 복제해 셰이더에서 바퀴 원통 안쪽을 잘라 낸다
//  (옆에서 본 원 · 바깥쪽 폭만). 면을 빼면 계단 모양 구멍이 생겨서 매끈한 원으로 자른다
//  잘라 낸 자리에는 같은 크기의 기본 바퀴 + 안쪽 어두운 바퀴집 원판 (비스듬히 봐도 차 너머가 비치지 않게)
const WHEEL_SCALE = 1.1;   // 축 반지름 추정보다 조금 크게 (생성 타이어 테두리까지 덮게)
const TYRE = 0.24;         // makeWheel 의 타이어 폭
const states = new WeakMap(); // 메시 → { material(원래), owned(복제 재질들) } — userData 는 clone 때 JSON 으로 복사되므로 따로

function clipMaterial(base, cuts) {
  const m = base.clone(); // Material.copy 는 onBeforeCompile 을 옮기지 않으므로 원본 것을 이어서 부름
  const prior = base.onBeforeCompile, priorKey = base.customProgramCacheKey.call(base);
  const uniforms = { uSiWheelA: { value: cuts[0] }, uSiWheelB: { value: cuts[1] } };
  m.onBeforeCompile = (sh, renderer) => {
    prior.call(m, sh, renderer);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSiLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSiLocal = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSiLocal;
        uniform vec4 uSiWheelA;
        uniform vec4 uSiWheelB;
        bool siInWheel(vec4 w) { vec2 d = vec2(vSiLocal.z - w.x, vSiLocal.y - w.y); return dot(d, d) < w.z * w.z && abs(vSiLocal.x) > w.w; }`)
      .replace('void main() {', 'void main() {\n  if (siInWheel(uSiWheelA) || siInWheel(uSiWheelB)) discard;');
  };
  m.customProgramCacheKey = () => `${priorKey}|wheel-clip-v1`;
  m.userData = { ...base.userData, seoulislandWheelClip: true };
  return m;
}

const wellMaterial = new THREE.MeshBasicMaterial({ color: '#1d1b22', side: THREE.DoubleSide });

function undo(o) {
  const st = states.get(o);
  for (const w of o.children.filter((c) => c.userData?.seoulislandDefaultWheel)) {
    o.remove(w);
    w.traverse((m) => { if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose(); });
  }
  if (!st) return;
  st.owned.forEach((m) => m.dispose());
  o.material = st.material;
  states.delete(o);
}

/**
 * 차 인스턴스(root) 에 바퀴 방식 적용. 여러 번 불러도 됨 (방식이 바뀌면 이전 것을 되돌림)
 * 돌려주는 값: resolveWheels 결과 + templateWheels — 섬 차의 템플릿 바퀴를 보일지 ('template' 일 때만)
 */
export function applyWheelChoice(root, choice = 'auto', info = wheelInfo(root)) {
  const r = resolveWheels(info, choice);
  root?.traverse?.((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.[GEOMETRY_ATTRIBUTE] || o.userData?.seoulislandDefaultWheel) return;
    undo(o);
    if (r.mode !== 'default') return;
    // 바퀴 원통: (z, y, 반지름, 이 |x| 보다 바깥만) — 바퀴 안쪽 면보다 조금 더 안까지 잘라 생성 타이어 안쪽 면도 숨김
    const cuts = info.axles.map((a) => new THREE.Vector4(a.z, a.y, a.r * WHEEL_SCALE, Math.max(0, info.trackHalf - TYRE * 1.6)));
    const material = o.material;
    const owned = (Array.isArray(material) ? material : [material]).map((m) => clipMaterial(m, cuts));
    o.material = Array.isArray(material) ? owned : owned[0];
    states.set(o, { material, owned });
    for (const axle of info.axles) for (const side of [1, -1]) {
      const g = new THREE.Group();
      g.userData.seoulislandDefaultWheel = true;
      const wheel = makeWheel(axle.r * WHEEL_SCALE);
      wheel.position.x = side * Math.max(axle.r * 0.3, info.trackHalf - TYRE / 2);
      const well = new THREE.Mesh(new THREE.CircleGeometry(axle.r * WHEEL_SCALE, 28), wellMaterial);
      well.rotation.y = Math.PI / 2;
      well.position.x = side * Math.max(0, info.trackHalf - TYRE * 1.6);
      well.userData.meshTag = 'protected-wheel';
      g.add(wheel, well);
      g.position.set(0, axle.y, axle.z);
      o.add(g);
    }
  });
  return { ...r, templateWheels: r.mode === 'template' ? 'template' : 'embedded' };
}

/** 차 몸통을 버릴 때: 기본 바퀴 · 잘라 낸 재질 복제를 놓아 줌 (캐시 원본 · 공유 재질은 그대로) */
export function releaseWheelChoice(root) {
  root?.traverse?.((o) => { if (o.isMesh && states.has(o)) undo(o); });
}
