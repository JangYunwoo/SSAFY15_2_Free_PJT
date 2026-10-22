// ============================================================
//  회원 집 (MVP 5) — 분양 목록·구매·입장·퇴장·가구 배치 저장
//  - 정본은 서버. 여기서는 지금 들어가 있는 공간과 저장 대기열만 들고 있음
//  - 구매는 응답을 못 받으면 같은 키로 다시 보내 두 번 빠지지 않게 (택시와 같은 방식)
//  - 배치 저장은 한 번에 하나씩, 마지막 배치만 보냄. 서버가 거절하면 서버 배치로 되돌림
//  - 부동산 경제: 수익 받기·판매도 응답을 못 받은 재시도만 같은 키. 주차는 행 버전으로 충돌을 막고,
//    409 STALE 이면 서버 상태를 다시 받아 옴. 성공하면 지갑·매물·내 부동산·내 차를 다시 받음
// ============================================================
import { propertyApi } from '../api/propertyApi.js';
import { walletApi } from '../api/walletApi.js';
import { myVehicles } from '../api/vehicleApi.js';
import { newKey } from '../api/v1.js';

// 서버 오류 코드 → 화면 문구
export const PROPERTY_MESSAGES = {
  INSUFFICIENT_COIN: '벨이 모자라요',
  ALREADY_OWNED: '이미 가진 집이에요',
  PARCEL_SOLD: '다른 주민이 먼저 산 집이에요',
  PARCEL_NOT_FOR_SALE: '지금은 팔지 않는 집이에요',
  PROPERTY_LIMIT_REACHED: '부동산은 5개까지 가질 수 있어요. 하나를 팔고 다시 사 주세요',
  PROPERTY_HAS_VEHICLES: '차고에 세워 둔 차를 먼저 빼 주세요',
  PROPERTY_COLLATERALIZED: '대출 담보로 잡힌 집이에요. 서울섬 은행에서 먼저 갚아 주세요',
  VEHICLE_CAPACITY_EXCEEDED: '팔면 차 둘 자리가 모자라요. 차를 줄이거나 다른 차고를 먼저 사 주세요',
  PROPERTY_ALREADY_SOLD: '이미 팔렸거나 압류된 부동산이에요',
  PROPERTY_NOT_OWNED: '내 부동산을 찾을 수 없어요',
  PROPERTY_SUSPENDED: '지금은 쓸 수 없는 부동산이에요',
  GARAGE_FULL: '차고가 가득 찼어요',
  STALE_VEHICLE_VERSION: '다른 곳에서 주차가 바뀌었어요. 최신 상태로 다시 불러왔어요',
  VEHICLE_NOT_OWNED: '내 차를 찾을 수 없어요',
  ARITHMETIC_OVERFLOW: '금액이 너무 커서 처리할 수 없어요',
};

// 판매 차단 사유 한 줄. 담보는 연체 여부를 구분해 보여 줌
export function blockerText(blocker) {
  if (!blocker) return '';
  if (blocker.code === 'PROPERTY_COLLATERALIZED' && blocker.details?.loanStatus === 'OVERDUE')
    return '연체 중인 대출의 담보예요. 압류되기 전에 먼저 갚아 주세요';
  if (blocker.code === 'PROPERTY_HAS_VEHICLES' && blocker.details?.parkedVehicles)
    return `차고에 차 ${blocker.details.parkedVehicles}대가 있어요. 먼저 빼 주세요`;
  if (blocker.code === 'VEHICLE_CAPACITY_EXCEEDED' && Number.isFinite(blocker.details?.usedSlots))
    return `팔면 차 자리가 ${blocker.details.providedAfterSale}칸이 돼서 차 ${blocker.details.usedSlots}대를 둘 수 없어요`;
  return PROPERTY_MESSAGES[blocker.code] || blocker.message || blocker.code;
}

const failure = (e, fallback) => ({ ok: false, code: e.code, status: e.status, details: e.details,
  message: PROPERTY_MESSAGES[e.code] || e.message || fallback, coinBalance: e.details?.coinBalance });

const DEFAULT_SOURCES = { wallet: () => walletApi.wallet(), vehicles: () => myVehicles() };

const plain = (items) => items.map(({ itemId, x, z, rot }) => ({ itemId, x, z, rot: rot || 0 }));

export class Housing {
  constructor(api = propertyApi, sources = DEFAULT_SOURCES) {
    this.api = api;
    this.sources = sources;
    this.owner = 0;
    this.reset();
  }
  reset() {
    this.owner++;
    this.space = null;     // { spaceId, name, layoutVersion, allowance }
    this.pendingBuy = null;
    this.pendingFurniture = null;
    this.pendingOps = new Map(); // 'sell:id' → 응답을 못 받은 요청의 멱등 키
    this.queued = null; this.saving = null;
  }
  get active() { return !!this.space; }
  allowance(itemId) { return this.space?.allowance?.[itemId] || 0; }

  // 분양 목록 + 내 부동산 (점유·수익·판매 견적·내 차·용량)
  async load() {
    const [parcels, mine] = await Promise.all([this.api.parcels(), this.api.mine()]);
    return { parcels: parcels.items || [], mine: mine.items || [], owned: mine };
  }

  // 구매 확인 직전에 서버 가격·조건을 다시 받음
  detail(parcelId) { return this.api.parcel(parcelId); }
  shop(propertyId) { return this.api.shop(propertyId); }
  trade(propertyId,itemCode,side) {
    return this.idempotent(`shop:${propertyId}:${itemCode}:${side}`,key=>this.api.trade(propertyId,itemCode,side,key),'상품을 거래하지 못했어요');
  }
  market(parcelId) { return this.api.market(parcelId); }
  templates() { return this.api.templates(); }
  build(propertyId, templateCode) {
    return this.idempotent(`build:${propertyId}:${templateCode}`, (key) => this.api.build(propertyId, templateCode, key), '건축하지 못했어요');
  }
  invite(spaceId) { return this.api.invite(spaceId); }
  revokeInvites(spaceId) { return this.api.revokeInvites(spaceId); }
  visit(code) { return this.api.visit(code.trim()); }
  get canEdit() { return this.active && this.space.canEdit !== false; }

  // 성공한 변경 뒤: 지갑 · 매물 · 내 부동산 · 내 차를 함께 다시 받음. 실패해도 변경 자체는 성공이므로 null
  async refreshAll() {
    try {
      const [wallet, parcels, mine, vehicles] = await Promise.all([
        this.sources.wallet(), this.api.parcels(), this.api.mine(), this.sources.vehicles()]);
      return { coinBalance: wallet?.coinBalance, parcels: parcels.items || [], mine: mine.items || [], owned: mine, vehicles };
    } catch { return null; }
  }

  // 멱등 키가 필요한 변경. 서버가 답하지 않은 요청만 같은 키로 다시 보냄 (두 번 지급·판매되지 않게)
  async idempotent(slot, send, fallback) {
    const owner=this.owner;
    if (!this.pendingOps.has(slot)) this.pendingOps.set(slot, newKey());
    try {
      const r = await send(this.pendingOps.get(slot));
      if (owner!==this.owner) return {ok:false,code:'SESSION_CHANGED',message:'로그인 상태가 바뀌었어요'};
      this.pendingOps.delete(slot);
      const fresh=await this.refreshAll();
      if (owner!==this.owner) return {ok:false,code:'SESSION_CHANGED',message:'로그인 상태가 바뀌었어요'};
      return { ok: true, ...r, fresh };
    } catch (e) {
      if (owner!==this.owner) return {ok:false,code:'SESSION_CHANGED',message:'로그인 상태가 바뀌었어요'};
      if (e.status) this.pendingOps.delete(slot);
      return failure(e, fallback);
    }
  }

  claim(propertyId) {
    return this.idempotent(`claim:${propertyId}`, (key) => this.api.claimIncome(propertyId, key), '수익을 받지 못했어요');
  }

  sell(propertyId) {
    return this.idempotent(`sell:${propertyId}`, (key) => this.api.sell(propertyId, key), '팔지 못했어요');
  }

  // 차 세우기·옮기기(propertyId) · 빼기(null). 버전이 낡았으면 서버 상태를 다시 받아 돌려줌
  async park(vehicleAssetId, propertyId, rowVersion) {
    try {
      const r = await this.api.park(vehicleAssetId, propertyId ?? null, rowVersion);
      return { ok: true, ...r, fresh: await this.refreshAll() };
    } catch (e) {
      const r = failure(e, '차를 옮기지 못했어요');
      if (e.code === 'STALE_VEHICLE_VERSION' || e.code === 'GARAGE_FULL') r.fresh = await this.refreshAll();
      return r;
    }
  }

  async buy(parcelId) {
    if (this.pendingBuy?.parcelId !== parcelId) this.pendingBuy = { parcelId, key: newKey() };
    try {
      const r = await this.api.purchase(parcelId, this.pendingBuy.key);
      this.pendingBuy = null;
      return { ok: true, ...r, fresh: await this.refreshAll() };
    } catch (e) {
      if (e.status) this.pendingBuy = null; // 서버가 답한 거절은 다시 보내도 같음
      const message = PROPERTY_MESSAGES[e.code] || e.message || '집을 사지 못했어요';
      return { ok: false, code: e.code, message, coinBalance: e.details?.coinBalance };
    }
  }

  async buyFurniture(itemId) {
    if (this.active && !this.canEdit) return {ok:false,message:'친구 집은 구경만 할 수 있어요'};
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
    this.space = { spaceId, name: r.name, layoutVersion: r.layoutVersion, allowance: r.furnitureAllowance || {}, canEdit: r.canEdit !== false };
    return r;
  }

  // 나가기: 남은 배치 저장을 마치고 서버가 기억한 섬 위치를 돌려줌
  async exit() {
    const space = this.space; if (!space) return null;
    await this.flush();
    const r = await this.api.exit(space.spaceId);
    if (this.space === space) this.space = null;
    return r?.returnPosition || null;
  }

  // 재접속: 공간 안에서 창을 닫았으면 그 공간
  async presence() {
    try { return (await this.api.presence()) || null; } catch { return null; }
  }

  // 배치가 바뀔 때마다. onReset(items): 서버가 거절해서 서버 배치로 되돌려야 할 때
  save(items, onReset) {
    if (!this.space) return Promise.resolve();
    if (!this.canEdit) return Promise.resolve({ ok: false, message: '친구 집은 구경만 할 수 있어요' });
    this.queued = { items: plain(items), onReset, space: this.space };
    if (!this.saving) this.saving = this.drain().finally(() => { this.saving = null; });
    return this.saving;
  }
  // 배치 모드는 저장 성공을 확인한 뒤에만 화면의 가구를 확정한다.
  async saveChecked(items) {
    const space = this.space;
    if (!space) return { ok: false, message: '집에 다시 입장해 주세요' };
    if (!this.canEdit) return { ok: false, message: '친구 집은 구경만 할 수 있어요' };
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
