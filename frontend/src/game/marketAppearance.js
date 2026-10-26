import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MarketSession } from '../api/marketApi.js';
import { fitBody, toonify, showTemplateWheels } from './myVehicle.js';
import { applyWheelChoice } from './wheelChoice.js';

// 대상별 적용 기록은 서버에 남는다. 섬의 대표 차·모자·의자는 종류별 최근 적용 대상을 표시한다.
export function latestAppearances(targets) {
  const result = new Map();
  for (const target of [...targets].filter((t) => t.designVersionId).sort((a, b) =>
    Date.parse(b.appliedAt || b.createdAt) - Date.parse(a.appliedAt || a.createdAt) || b.id.localeCompare(a.id))) {
    const slot = target.templateId === 'top-v1' ? 'TOP' : target.category;
    if (!result.has(slot)) result.set(slot, target);
  }
  return result;
}

function release(object) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  object?.traverse((o) => {
    if (o.geometry) geometries.add(o.geometry);
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      materials.add(m); for (const [key, value] of Object.entries(m)) if (key !== 'gradientMap' && value?.isTexture) textures.add(value);
    }
  });
  for (const resource of [...geometries, ...materials, ...textures]) resource.dispose();
}

export class MarketAppearance {
  constructor(context) { this.context = context; this.models = new Map(); this.attachments = []; this.hats = []; this.owner = null; this.run = 0; this.base = null; }
  detach() {
    const { car } = this.context();
    for (const obj of this.attachments) obj.removeFromParent();
    for (const [hat, visible] of this.hats) hat.visible = visible;
    this.hats = [];
    this.attachments = [];
    if (this.base) {
      if (car.body === this.carBody) { car.setBody(this.base.body); car.wheels.forEach((w, i) => { w.visible = this.base.wheels[i] ?? true; }); }
      this.base = null; this.carBody = null;
    }
    const interior = this.chairInterior;
    if (interior) interior.marketCollider = null;
    this.chairInterior = null;
  }
  clear() {
    this.run++; this.detach();
    for (const model of this.models.values()) release(model);
    this.models.clear(); this.owner = null;
  }
  render() {
    this.detach();
    const { car, avatar, interior, owner } = this.context();
    if (!owner || owner !== this.owner) return;
    const vehicle = this.models.get('VEHICLE');
    if (vehicle) {
      this.base = { body: car.body, wheels: car.wheels.map((w) => w.visible) };
      this.carBody = fitBody(vehicle.clone(true)); car.setBody(this.carBody);
      showTemplateWheels(car.wheels, applyWheelChoice(this.carBody, 'auto').templateWheels); // 거래소 차는 자동 선택 (섬 · 미리보기와 같은 규칙)
    }
    const accessory = this.models.get('ACCESSORY');
    if (accessory) for (const person of [avatar, interior?.avatar].filter(Boolean)) {
      if (person.hatRoot && !this.hats.some(([hat]) => hat === person.hatRoot)) { this.hats.push([person.hatRoot, person.hatRoot.visible]); person.hatRoot.visible = false; }
      const object = accessory.clone(true); object.position.y = (person.hc + 5.4) * person.s;
      person.joints.head.add(object); this.attachments.push(object);
    }
    const top = this.models.get('TOP');
    if (top) for (const person of [avatar, interior?.avatar].filter(Boolean)) {
      const object = top.clone(true);
      object.scale.setScalar(person.P.bodyW * person.s * 1.6);
      object.position.set(0, person.P.bodyY[0] * person.s, person.frontZ() + 0.03);
      person.torso.add(object); this.attachments.push(object);
    }
    const chair = this.models.get('FURNITURE');
    if (chair && interior?.kind === 'home') {
      const object = chair.clone(true); object.position.set(2.7, 0, -2.5);
      interior.scene.add(object); this.attachments.push(object); this.chairInterior = interior;
      // 의자 템플릿의 고정 1m footprint. 외형 파일로 충돌이나 기능을 바꾸지 않는다.
      interior.marketCollider = { x0: 2.2, x1: 3.2, z0: -3, z1: -2 };
    }
  }
  async refresh(owner, snapshot) {
    if (this.owner !== owner) this.clear();
    if (!owner) return;
    const run = ++this.run, client = new MarketSession(owner);
    // 오류면 이전 파일을 계속 표시하지 않는다. 서버 정지·사용권 상태를 다시 확인한다.
    this.detach(); for (const obj of this.models.values()) release(obj); this.models.clear();
    const targets = latestAppearances(snapshot || await client.targets());
    const loaded = await Promise.allSettled([...targets].filter(([, t]) => t.designUsable).map(async ([kind, target]) => {
      const bytes = await (await client.artifact(target.designVersionId)).arrayBuffer();
      client.assertCurrent(); const gltf = await new GLTFLoader().parseAsync(bytes, '');
      return [kind, toonify(gltf.scene)];
    }));
    if (run !== this.run || this.context().owner !== owner) {
      for (const r of loaded) if (r.status === 'fulfilled') release(r.value[1]);
      return;
    }
    try { client.assertCurrent(); }
    catch (e) { for (const r of loaded) if (r.status === 'fulfilled') release(r.value[1]); throw e; }
    this.owner = owner;
    for (const r of loaded) if (r.status === 'fulfilled') this.models.set(...r.value);
    this.render();
    if (loaded.some((r) => r.status === 'rejected')) throw new Error('적용 기록은 저장됐지만 3D 파일을 표시하지 못했어요. 다시 연결해 주세요.');
  }
}
