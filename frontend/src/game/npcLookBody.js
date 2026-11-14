import * as THREE from 'three';
import { loadSavedModel } from '../vehicle/drawing3d/savedModel.js';
import { disposeModel } from '../vehicle/drawing3d/generate.js';

// ============================================================
//  🎨 주민 몸을 내 그린 캐릭터로 (설계 npc-life-companion 14-3, 내 화면에서만)
//  - NpcBodies: 탈것 몸(GPU 자원)을 열쇠(탈것 id:revision)마다 한 번만 받아 여러 주민이 같이 쓰고, 아무도 안 쓰면 놓는다
//  - characterBody: 주민 키에 맞춰 발이 땅에 닿게 세운 몸 (앞 +z — 아바타와 같은 쪽을 봄). 지오메트리 · 재질은 모델과 공유
//  - 팔다리가 없으니 걸을 땐 통통 튀며 좌우로 흔들고, 서 있을 땐 숨 쉬듯 (llmNpc.js WalkingNpc.animateLookBody)
// ============================================================

export class NpcBodies {
  // load(vehicleId) → 저장된 그린 탈것 (GET /me/drawn-vehicles/{id})
  constructor({ load }) {
    this.load = load;
    this.cache = new Map(); // key → { refs, promise }
  }

  // 몸 모델 하나 빌리기 (부른 만큼 release). 못 받으면 throw (빌린 수는 그대로 돌려놓음)
  async acquire(key, vehicleId) {
    let e = this.cache.get(key);
    if (!e) {
      e = { refs: 0, promise: Promise.resolve().then(() => this.load(vehicleId)).then((saved) => loadSavedModel(saved, { symmetric: true })).then((r) => r.model) };
      this.cache.set(key, e);
    }
    e.refs++;
    try {
      return await e.promise;
    } catch (err) {
      e.refs--;
      if (this.cache.get(key) === e) this.cache.delete(key);
      throw err;
    }
  }

  release(key) {
    const e = this.cache.get(key);
    if (!e) return;
    if (--e.refs > 0) return;
    this.cache.delete(key);
    e.promise.then((m) => disposeModel(m), () => {});
  }
}

// 몸 모델 → 주민 몸 묶음 (Avatar root 아래에 붙임 · root 비율(PERSON)은 root 가 곱함). height: 아바타 키 (Villager 와 같은 1.7)
export function characterBody(model, height = 1.7) {
  const outer = new THREE.Group();
  outer.name = 'npc-look-body';
  const src = model.kind === 'chassis' ? model.body : model.mesh;
  const body = src.clone();
  body.position.set(0, 0, 0);
  const box = new THREE.Box3().setFromObject(body);
  const h = Math.max(0.05, box.max.y - box.min.y);
  const k = height / h;
  body.scale.multiplyScalar(k);
  // 발(가장 낮은 곳)이 땅에, 몸 가운데가 서 있는 자리에
  body.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
  body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  outer.add(body);
  return outer;
}
