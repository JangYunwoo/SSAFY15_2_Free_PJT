// 발표 시연 4단계: 주민이 탈 차 = 사람들이 만들어 공개해 둔 차 중 무작위 (기본 차가 아님).
//
// 후보: 차량 거래소에 지금 올라와 있는 차 (GET /market/vehicle-listings — 서버가 판매 중 · 쓸 수 있음 · 숨김/삭제 아님만 줌).
// 모양: 매물 상세 (GET /market/vehicle-listings/{id}) — 그린 탈것은 drawnPreview(mesh · look), AI 차는 previewUrl(서명된 GLB).
//  로그인한 누구나 보는 기존 조회 API 만 쓴다. 원본 수정 · 구매 · 소유권 변경 · 새 차 생성 없음.
// 실패: 상세가 없음(팔렸음 · 내려감 · 비공개) · 모델이 깨짐 · 못 불러옴 → 이번 화면에서는 후보에서 뺀다. 정해진 횟수만 다시 고른다.
// 후보가 없으면 null — 기본 차를 "제작 차량" 이라고 하지 않는다 (부르는 쪽이 그냥 걸어서 따라옴 등으로 처리).

export const PICK_ATTEMPTS = 4;
const LIST_TTL_MS = 5 * 60_000;

/** 고른 차 한 대 (같은 동행이 계속 씀). model 은 three Object3D */
export function carChoice(item, detail, model) {
  return {
    listingId: item.id, vehicleAssetId: item.vehicleAssetId ?? detail?.vehicleAssetId ?? null,
    name: item.name || detail?.name || null, creator: item.creatorNickname || item.sellerNickname || null,
    drawn: !!(detail?.drawnPreview), tpl: null, model,
  };
}

export class CreatedCarPicker {
  /**
   * list() → Promise<매물[]> · detail(id) → Promise<상세> · build(detail) → Promise<model | null> (깨졌으면 null)
   * valid(model) → 그려도 되는 모델인가
   */
  constructor({ list, detail, build, valid = (m) => !!m, rng = Math.random, now = () => Date.now(), attempts = PICK_ATTEMPTS }) {
    Object.assign(this, { list, detail, build, valid, rng, now, attempts });
    this.bad = new Set(); this.items = null; this.loadedAt = -Infinity; this.loading = null;
  }
  async candidates() {
    if (this.items && this.now() - this.loadedAt < LIST_TTL_MS) return this.items;
    this.loading ??= Promise.resolve().then(() => this.list()).then((items) => {
      this.items = (Array.isArray(items) ? items : []).filter((i) => i?.id && (!i.status || i.status === 'ACTIVE'));
      this.loadedAt = this.now();
      return this.items;
    }).catch(() => this.items ?? []).finally(() => { this.loading = null; });
    return this.loading;
  }
  /** 쓸 수 있는 후보 수 (시연 전 확인용) */
  async count() { return (await this.candidates()).filter((i) => !this.bad.has(i.id)).length; }
  /**
   * 무작위로 한 대. busy: 다른 주민이 이미 쓰는 매물 id (후보가 넉넉하면 겹치지 않게). 실패한 매물은 빼고 attempts 번까지.
   * @returns carChoice | null
   */
  async pick(busy = new Set()) {
    const all = (await this.candidates()).filter((i) => !this.bad.has(i.id));
    const free = all.filter((i) => !busy.has(i.id));
    const pool = [...(free.length ? free : all)];
    for (let tries = 0; tries < this.attempts && pool.length; tries++) {
      const item = pool.splice(Math.floor(this.rng() * pool.length), 1)[0];
      try {
        const detail = await this.detail(item.id);
        if (!detail || (detail.status && detail.status !== 'ACTIVE')) throw new Error('not active');
        const model = await this.build(detail);
        if (!this.valid(model)) throw new Error('broken model');
        return carChoice(item, detail, model);
      } catch {
        this.bad.add(item.id); // 삭제 · 비공개 · 깨짐 · 못 불러옴: 이번 화면에서는 다시 고르지 않음
      }
    }
    return null;
  }
}
