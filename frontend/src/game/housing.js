// ============================================================
//  회원 집 (MVP 5) — 분양 목록·구매·입장·퇴장·가구 배치 저장
//  - 정본은 서버. 여기서는 지금 들어가 있는 공간과 저장 대기열만 들고 있음
//  - 구매는 응답을 못 받으면 같은 키로 다시 보내 두 번 빠지지 않게 (택시와 같은 방식)
//  - 배치 저장은 한 번에 하나씩, 마지막 배치만 보냄. 서버가 거절하면 서버 배치로 되돌림
//  - 부동산 경제: 판매(· 늘 0 인 수익 받기)도 응답을 못 받은 재시도만 같은 키. 성공하면 지갑·매물·내 부동산을 다시 받음
// ============================================================
import { propertyApi } from '../api/propertyApi.js';
import { homeSiteApi } from '../api/homeSiteApi.js';
import { walletApi } from '../api/walletApi.js';
import { newKey } from '../api/v1.js';
import { i18n } from '../i18n.js';

// 서버 오류 코드 → 화면 문구 (한국어 원문 · 화면에는 propertyMessage 로 현재 언어 문구를 쓴다 · 키 housingError_<코드>)
export const PROPERTY_MESSAGES = {
  INSUFFICIENT_COIN: '냥이 모자라요',
  ALREADY_OWNED: '이미 가진 집이에요',
  PARCEL_SOLD: '다른 주민이 먼저 산 집이에요',
  PARCEL_NOT_FOR_SALE: '지금은 팔지 않는 집이에요',
  PROPERTY_LIMIT_REACHED: '텃밭을 뺀 부동산은 5개까지 가질 수 있어요. 하나를 팔고 다시 사 주세요',
  FARM_LIMIT_REACHED: '텃밭은 한 사람당 하나만 가질 수 있어요. 가진 텃밭을 넓혀 보세요',
  HOME_LIMIT_REACHED: '단독주택은 한 사람당 한 채만 가질 수 있어요. 가진 집을 옮겨 보세요',
  HOME_SPOT_BLOCKED: '빈 잔디에만 지을 수 있어요 (차도 · 물 · 명소 · 다른 건물 근처 안 돼요)',
  HOME_SPOT_TAKEN: '다른 집과 너무 가까워요',
  HOME_TOO_FAR: '집을 놓을 자리 가까이 가 주세요',
  HOME_PLACEMENT_BANNED: '운영 정책으로 지금은 집을 새로 놓을 수 없어요',
  HOME_LEVEL_CHANGED: '집 단계가 바뀌었어요. 다시 확인해 주세요',
  HOME_MAX_LEVEL: '이미 가장 큰 집이에요',
  NOT_ON_ISLAND: '섬 바깥에 나와 있을 때 할 수 있어요',
  INVALID_HOME_SPOT: '집 자리를 다시 골라 주세요',
  INVALID_HOME_LOOK: '고를 수 없는 색이에요',
  INVALID_WALLPAPER: '고를 수 없는 벽지 색이에요',
  INVALID_FLOOR: '고를 수 없는 바닥 색이에요',
  INVALID_DOOR: '고를 수 없는 문이에요',
  INVALID_STAIRS: '고를 수 없는 계단이에요',
  INVALID_WINDOW: '고를 수 없는 창문이에요',
  NO_STAIRS: '계단은 2층집부터 꾸밀 수 있어요',
  SPACE_NOT_FOUND: '내 집을 찾을 수 없어요',
  PROPERTY_COLLATERALIZED: '대출 담보로 잡힌 집이에요. 동글서울 은행에서 먼저 갚아 주세요',
  PROPERTY_ALREADY_SOLD: '이미 팔렸거나 압류된 부동산이에요',
  PROPERTY_NOT_OWNED: '내 부동산을 찾을 수 없어요',
  PROPERTY_SUSPENDED: '지금은 쓸 수 없는 부동산이에요',
  ARITHMETIC_OVERFLOW: '금액이 너무 커서 처리할 수 없어요',
};
/** 오류 코드의 현재 언어 문구 (카탈로그에 없으면 표의 한국어) */
export const propertyMessage = (code) => { if (!code || !PROPERTY_MESSAGES[code]) return undefined; const key = `housingError_${code}`; const text = i18n.t(key); return text === key ? PROPERTY_MESSAGES[code] : text; };

// 판매 차단 사유 한 줄. 담보는 연체 여부를 구분해 보여 줌
// 꾸밀 수 있는 내 집 (홈데코 벽지 · 바닥 · 가구점 놓아 보기 공통): 내 부동산 목록(/me/properties)에는 텃밭 · 짓는 중인 땅 · 파는 중인 매물도 섞여 있음
export const isDecoratableHome = (m) => !!m.spaceId && m.status === 'ACTIVE' && m.propertyClass !== 'FARM' && (!m.developmentStage || m.developmentStage === 'BUILT');

export function blockerText(blocker) {
  if (!blocker) return '';
  if (blocker.code === 'PROPERTY_COLLATERALIZED' && blocker.details?.loanStatus === 'OVERDUE')
    return i18n.t('housingErrorOverdue');
  return propertyMessage(blocker.code) || blocker.message || blocker.code;
}

const failure = (e, fallback) => ({ ok: false, code: e.code, status: e.status, details: e.details,
  message: propertyMessage(e.code) || e.message || fallback, coinBalance: e.details?.coinBalance });

const DEFAULT_SOURCES = { wallet: () => walletApi.wallet() };

// floor: 2층집의 2층 가구만 보냄 (1층은 생략 — 옛 서버도 받게) · shelf: 선반장 위 선반 단에 올린 소품만
const plain = (items) => items.map(({ itemId, x, z, rot, floor, shelf }) => ({ itemId, x, z, rot: rot || 0, ...(floor ? { floor } : {}), ...(shelf ? { shelf } : {}) }));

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

  // 분양 목록 + 내 부동산 (판매 견적 · 차단 사유)
  async load() {
    const [parcels, mine] = await Promise.all([this.api.parcels(), this.api.mine()]);
    return { parcels: parcels.items || [], mine: mine.items || [], owned: mine };
  }

  // 구매 확인 직전에 서버 가격·조건을 다시 받음
  detail(parcelId) { return this.api.parcel(parcelId); }
  market(parcelId) { return this.api.market(parcelId); }
  templates() { return this.api.templates(); }
  build(propertyId, templateCode) {
    return this.idempotent(`build:${propertyId}:${templateCode}`, (key) => this.api.build(propertyId, templateCode, key), '건축하지 못했어요');
  }
  invite(spaceId) { return this.api.invite(spaceId); }
  revokeInvites(spaceId) { return this.api.revokeInvites(spaceId); }
  get canEdit() { return this.active && this.space.canEdit !== false; }

  // 성공한 변경 뒤: 지갑 · 매물 · 내 부동산을 함께 다시 받음. 실패해도 변경 자체는 성공이므로 null
  async refreshAll() {
    try {
      const [wallet, parcels, mine] = await Promise.all([this.sources.wallet(), this.api.parcels(), this.api.mine()]);
      return { coinBalance: wallet?.coinBalance, parcels: parcels.items || [], mine: mine.items || [], owned: mine };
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

  // 배치형 단독주택 (homeSiteApi): 사기 · 놓기 · 옮기기 · 모양 · 색 바꾸기 — 응답을 못 받은 재시도만 같은 키
  homeSites() { return homeSiteApi.list(); }
  buyHomeSite(look) { return this.idempotent(`home-buy:${look.roof}:${look.wall}`, (key) => homeSiteApi.purchase(look, key), '단독주택을 사지 못했어요'); }
  expandHome(propertyId, level) {
    return this.idempotent(`home-expand:${propertyId}:${level}`, (key) => homeSiteApi.expand(propertyId, level, key), '집을 넓히지 못했어요');
  }
  // 논현 홈데코: 내 집 실내 벽지 · 바닥 색 · 무늬, 입구 문 · 계단 · 창문 모양 (part: 'wallpaper' | 'floor' | 'door' | 'stairs' | 'window' · 둘 다 null = 기본)
  paint(spaceId, part, color, pattern = null) {
    const fail = { floor: '바닥을', wallpaper: '벽지를', door: '문을', stairs: '계단을', window: '창문을' }[part] + ' 바꾸지 못했어요';
    return this.idempotent(`${part}:${spaceId}:${color}:${pattern}`, (key) => this.api.paint(spaceId, part, { color, pattern }, key), fail);
  }
  placeHome(propertyId, spot) {
    return this.idempotent(`home-place:${propertyId}:${spot.x}:${spot.z}:${spot.rot}:${spot.style}:${spot.roof}:${spot.wall}`, (key) => homeSiteApi.place(propertyId, spot, key), '집을 놓지 못했어요');
  }

  async buy(parcelId) {
    if (this.pendingBuy?.parcelId !== parcelId) this.pendingBuy = { parcelId, key: newKey() };
    try {
      const r = await this.api.purchase(parcelId, this.pendingBuy.key);
      this.pendingBuy = null;
      return { ok: true, ...r, fresh: await this.refreshAll() };
    } catch (e) {
      if (e.status) this.pendingBuy = null; // 서버가 답한 거절은 다시 보내도 같음
      const message = propertyMessage(e.code) || e.message || i18n.t('housingBuyFailed');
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
    let r;
    try { r = await this.api.exit(space.spaceId); }
    catch (e) {
      // 더는 없는 공간(팔림 · 압류 · 초대 끝 — 옛 서버는 404): 붙잡지 않고 문 앞으로 내보냄
      if (e.status !== 404) throw e;
      r = null;
    }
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
