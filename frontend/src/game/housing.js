// ============================================================
//  회원 집 (MVP 5) — 분양 목록·구매·입장·퇴장·가구 배치 저장
//  - 정본은 서버. 여기서는 지금 들어가 있는 공간과 저장 대기열만 들고 있음
//  - 구매는 응답을 못 받으면 같은 키로 다시 보내 두 번 빠지지 않게 (택시와 같은 방식)
//  - 배치 저장은 한 번에 하나씩, 마지막 배치만 보냄. 서버가 거절하면 서버 배치로 되돌림
// ============================================================
import { propertyApi } from '../api/propertyApi.js';
import { newKey } from '../api/v1.js';

const plain = (items) => items.map(({ itemId, x, z, rot }) => ({ itemId, x, z, rot: rot || 0 }));

export class Housing {
  constructor(api = propertyApi) {
    this.api = api;
    this.owner = 0;
    this.reset();
  }
  reset() {
    this.owner++;
    this.space = null;     // { spaceId, name, layoutVersion, allowance }
    this.pendingBuy = null;
    this.pendingFurniture = null;
    this.queued = null; this.saving = null;
  }
  get active() { return !!this.space; }
  allowance(itemId) { return this.space?.allowance?.[itemId] || 0; }

  // 분양 목록 + 내 집
  async load() {
    const [parcels, mine] = await Promise.all([this.api.parcels(), this.api.mine()]);
    return { parcels: parcels.items || [], mine: mine.items || [] };
  }

  async buy(parcelId) {
    if (this.pendingBuy?.parcelId !== parcelId) this.pendingBuy = { parcelId, key: newKey() };
    try {
      const r = await this.api.purchase(parcelId, this.pendingBuy.key);
      this.pendingBuy = null;
      return { ok: true, ...r };
    } catch (e) {
      if (e.status) this.pendingBuy = null; // 서버가 답한 거절은 다시 보내도 같음
      const message = {
        INSUFFICIENT_COIN: '벨이 모자라요',
        ALREADY_OWNED: '이미 가진 집이에요',
        PARCEL_SOLD: '다른 주민이 먼저 산 집이에요',
        PARCEL_NOT_FOR_SALE: '지금은 팔지 않는 집이에요',
      }[e.code] || e.message || '집을 사지 못했어요';
      return { ok: false, code: e.code, message, coinBalance: e.details?.coinBalance };
    }
  }

  async buyFurniture(itemId) {
    if (this.pendingFurniture?.itemId !== itemId)
      this.pendingFurniture = { itemId, key: newKey() };
    try {
      const result = await this.api.purchaseFurniture(itemId, this.pendingFurniture.key);
      this.pendingFurniture = null;
      if (this.space) {
        const allowance = this.space.allowance;
        this.space.allowance = { ...allowance, [itemId]: (allowance[itemId] || 0) + 1 };
      }
      return { ok: true, ...result, allowance: this.space?.allowance };
    } catch (error) {
      if (error.status) this.pendingFurniture = null;
      return { ok: false, code: error.code, message: error.message || '가구를 사지 못했어요',
        coinBalance: error.details?.coinBalance };
    }
  }

  // 들어가기: 돌아올 섬 위치를 서버에 남김 → 공간 상태(가구 배치) 받음
  async enter(spaceId, returnPosition) {
    const owner = this.owner;
    const r = await this.api.enter(spaceId, returnPosition);
    if (owner !== this.owner) throw Object.assign(new Error('로그인 상태가 바뀌었어요'), { code: 'SESSION_CHANGED' });
    this.space = { spaceId, name: r.name, layoutVersion: r.layoutVersion, allowance: r.furnitureAllowance || {} };
    return r;
  }

  // 나가기: 남은 배치 저장을 마치고 서버가 기억한 섬 위치를 돌려줌
  async exit() {
    const space = this.space; if (!space) return null;
    await this.flush();
    this.space = null;
    const r = await this.api.exit(space.spaceId);
    return r?.returnPosition || null;
  }

  // 재접속: 공간 안에서 창을 닫았으면 그 공간
  async presence() {
    try { return (await this.api.presence()) || null; } catch { return null; }
  }

  // 배치가 바뀔 때마다. onReset(items): 서버가 거절해서 서버 배치로 되돌려야 할 때
  save(items, onReset) {
    if (!this.space) return Promise.resolve();
    this.queued = { items: plain(items), onReset, space: this.space };
    if (!this.saving) this.saving = this.drain().finally(() => { this.saving = null; });
    return this.saving;
  }
  // 배치 모드는 저장 성공을 확인한 뒤에만 화면의 가구를 확정한다.
  async saveChecked(items) {
    const space = this.space;
    if (!space) return { ok: false, message: '집에 다시 입장해 주세요' };
    await this.flush();
    if (space !== this.space) return { ok: false, message: '집에 다시 입장해 주세요' };
    try {
      const result = await this.api.saveLayout(space.spaceId, space.layoutVersion, plain(items));
      space.layoutVersion = result.layoutVersion;
      space.allowance = result.furnitureAllowance || space.allowance;
      return { ok: true };
    } catch (error) {
      try {
        const fresh = await this.api.placements(space.spaceId);
        if (space === this.space) {
          space.layoutVersion = fresh.layoutVersion;
          space.allowance = fresh.furnitureAllowance || space.allowance;
          return { ok: false, message: error.message || '배치를 저장하지 못했어요', items: fresh.items || [] };
        }
      } catch { /* 연결이 끊겼으면 현재 배치를 확정하지 않고 재시도를 기다린다. */ }
      return { ok: false, message: error.message || '배치를 저장하지 못했어요' };
    }
  }
  async flush() {
    await this.saving;
    if (this.queued) await (this.saving = this.drain().finally(() => { this.saving = null; }));
  }
  async drain() {
    let result = { ok: true };
    while (this.queued) {
      const { items, onReset, space } = this.queued; this.queued = null;
      if (space !== this.space) continue; // 이미 나간 공간
      try {
        const r = await this.api.saveLayout(space.spaceId, space.layoutVersion, items);
        space.layoutVersion = r.layoutVersion;
        result = { ok: true, house: r.items || items };
      } catch (e) {
        if (!e.status) { this.queued ||= { items, onReset, space }; return { ok: false, message: '가구를 저장하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.' }; } // 연결 실패: 다음 변경·나가기 때 다시
        this.queued = null;
        result = { ok: false, code: e.code, message: e.message };
        try {
          const fresh = await this.api.placements(space.spaceId);
          space.layoutVersion = fresh.layoutVersion; space.allowance = fresh.furnitureAllowance || space.allowance;
          result.house = fresh.items || [];
          if (space === this.space) onReset?.(fresh.items || [], e.message);
        } catch { /* 다시 불러오지 못하면 다음 저장에서 또 거절됨 */ }
      }
    }
    return result;
  }
}
