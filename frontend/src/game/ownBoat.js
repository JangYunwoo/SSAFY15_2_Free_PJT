// 내 보트 (그린 보트): 서버 상태(고른 보트 · 꺼낸 보트 · 선착장) + 선착장에 대 둔 모습 + 타기 · 내리기 · 회수 요청.
//  운전은 수상택시(WaterTaxi)를 그대로 쓰고 모습만 그린 몸통으로 바꾼다 (engine 이 taxi.setHull).
//  꺼내기는 같은 일엔 끝날 때까지 같은 Idempotency-Key — 통신 재시도로 보트가 두 척 생기지 않음 (서버도 플레이어당 한 척)
import { boatApi, friendlyError } from '../api/boatAquariumApi.js';
import { getDrawnVehicle } from '../api/drawnVehicleApi.js';
import { newKey } from '../api/v1.js';
import { makeDrawnBoat } from './drawnBoat.js';
import { pendingKeys } from './pendingKeys.js';

export class OwnBoat {
  constructor({ world, api = boatApi, loadSaved = null, makeBoat = makeDrawnBoat, keys = pendingKeys(newKey) }) {
    this.world = world;
    this.api = api;
    this.loadSaved = loadSaved; // (saved) => Promise<{ model }> — 기본은 drawing3d/savedModel (브라우저에서만)
    this.makeBoat = makeBoat;
    this.keys = keys;
    this.state = null;          // 서버 overview
    this.moored = null;         // 선착장에 대 둔 내 보트 모습 { mesh, pierId, boatId }
    this.models = new Map();    // boatId:revision → Promise<model|null>
    this.busy = false;
  }

  /** 계정이 바뀌거나 나갈 때: 이전 주민의 보트 상태 · 대 둔 모습을 내려놓음 */
  reset() {
    this.state = null;
    this.clearMoored();
    this.models.clear();
  }

  get boats() { return this.state?.items || []; }
  get selected() { return this.boats.find((b) => b.selected) || null; }
  get active() { return this.state?.active || null; }
  hasBoats() { return this.boats.length > 0; }

  async refresh() {
    try {
      this.state = await this.api.overview();
    } catch {
      return this.state; // 로그인 전 · 통신 오류: 예전 상태 그대로
    }
    await this.syncMoored();
    return this.state;
  }

  /** 꺼냈지만 안 탄 보트는 그 선착장에 대 둔 모습으로 보여 줌 */
  async syncMoored(riding = false) {
    const a = this.active;
    const want = a && !riding ? `${a.boatId}@${a.pier?.id}` : null;
    const have = this.moored ? `${this.moored.boatId}@${this.moored.pierId}` : null;
    if (want === have) return;
    this.clearMoored();
    if (!want) return;
    const pier = this.world.piers?.find((p) => p.id === a.pier?.id);
    if (!pier) return;
    const mesh = await this.hullFor(a.boatId);
    if (`${this.active?.boatId}@${this.active?.pier?.id}` !== want || this.moored) return; // 기다리는 사이 바뀜
    const [bx, bz] = pier.boatAt;
    mesh.position.set(bx + (pier.dir[1] ? 1.6 : 0), -0.12, bz + (pier.dir[0] ? 1.6 : 0)); // 수상택시 옆에 나란히
    mesh.rotation.y = Math.atan2(pier.dir[0], pier.dir[1]);
    this.world.scene.add(mesh);
    this.moored = { mesh, pierId: pier.id, boatId: a.boatId };
  }

  clearMoored() {
    if (this.moored) this.moored.mesh.removeFromParent();
    this.moored = null;
  }

  /** 보트 모습: 저장된 그림을 불러 3D 몸통을 얹음. 못 불러오면 선체만 (그림 색) — 탈 수는 있게 */
  async hullFor(boatId) {
    const boat = this.boats.find((b) => b.id === boatId);
    const key = `${boatId}:${boat?.revision ?? 0}`;
    if (!this.models.has(key)) {
      this.models.set(key, (async () => {
        const saved = await getDrawnVehicle(boatId);
        if (!this.loadSaved) {
          const { loadSavedModel } = await import('../vehicle/drawing3d/savedModel.js');
          this.loadSaved = loadSavedModel;
        }
        const out = await this.loadSaved(saved);
        return { model: out?.model || null, look: saved?.look || null };
      })().catch((e) => { console.warn('보트 그림을 불러오지 못했어요', e); return { model: null, look: null }; }));
    }
    const { model, look } = await this.models.get(key);
    return this.makeBoat(model, look || { regions: Object.fromEntries((boat?.colors || []).map((c, i) => [i, c])) });
  }

  /**
   * 이 선착장에서 내 보트 타기: 안 꺼냈으면 꺼내고(고른 보트) → 탑승.
   *  → { ok, hull, boat } | { ok: false, message, elsewhere? (보트가 있는 선착장) }
   */
  async launchAndBoard(pierId) {
    if (this.busy) return { ok: false, message: '잠깐만요, 처리 중이에요.' };
    this.busy = true;
    try {
      if (!this.state) await this.refresh();
      let a = this.active;
      if (a && a.pier?.id !== pierId) return { ok: false, elsewhere: a.pier, message: `내 보트는 ${a.pier?.name || '다른'} 선착장에 있어요.` };
      if (!a) {
        if (!this.selected) return { ok: false, message: '먼저 차고에서 탈 보트를 골라 주세요.' };
        const op = `launch:${pierId}:${this.selected.id}`;
        const r = await this.api.launch(pierId, this.keys.get(op));
        this.keys.done(op);
        a = r?.active;
        if (r?.already && a?.pier?.id !== pierId) {
          this.state = { ...this.state, active: a };
          return { ok: false, elsewhere: a.pier, message: `이미 꺼낸 보트가 ${a.pier?.name || '다른'} 선착장에 있어요.` };
        }
      }
      const b = await this.api.board();
      this.state = { ...this.state, active: b.active };
      this.clearMoored();
      const hull = await this.hullFor(b.active.boatId);
      const boat = this.boats.find((x) => x.id === b.active.boatId) || { id: b.active.boatId, name: '내 보트' };
      return { ok: true, hull, boat };
    } catch (e) {
      if (e?.status && e.status < 500) this.keys.done(`launch:${pierId}:${this.selected?.id}`);
      return { ok: false, message: friendlyError(e, '보트를 꺼내지 못했어요. 잠시 뒤 다시 해 주세요.') };
    } finally {
      this.busy = false;
    }
  }

  /** 내리기 (선착장 근처에서만 · 서버가 위치로 확인) → { ok, pier } | { ok: false, message } */
  async disembark() {
    try {
      const r = await this.api.disembark();
      this.state = { ...this.state, active: r.active };
      return { ok: true, pier: r.pier };
    } catch (e) {
      return { ok: false, message: friendlyError(e, '여기서는 내릴 수 없어요. 선착장 가까이 배를 대 주세요.') };
    }
  }

  async recall() {
    try {
      await this.api.recall();
      this.state = { ...this.state, active: null };
      this.clearMoored();
      return { ok: true };
    } catch (e) {
      return { ok: false, message: friendlyError(e, '보트를 회수하지 못했어요.') };
    }
  }

  async select(id) {
    try {
      await this.api.select(id);
      await this.refresh();
      return { ok: true };
    } catch (e) {
      return { ok: false, message: friendlyError(e, '보트를 고르지 못했어요.') };
    }
  }
}
