// ============================================================
//  창작물 판매 (주민이 그린 옷·가구·자동차를 상점에 올려 팔기)
//
//  작품 · 판매 기록 · 냥 이동은 서버 거래소(api/marketApi.js · backend/docs/CREATION_MARKET.md)에 있음.
//  여기는 서버에서 받은 목록을 화면이 바로 읽을 수 있는 모양으로 들고 있는 곳 (화면 함수는 예전처럼 동기)
//
//  흐름: 그리기 → 3D로 바꾸기(변환 담당 · requestConversion) → 이름 짓고 '내가 갖기' 또는 '상점에 올려 팔기'
//    갖기: 서버에 디자인 초안 · GLB 버전(그림을 붙인 자리 모델 · designGlb.js)만 만들고 검수에 내지 않음 → 내 소장
//          (만든 주민은 검수 없이도 자기 그림을 볼 수 있음) · 나중에 '판매로 올리기'로 가격을 정해 검수 제출
//    팔기: 초안 · GLB 버전 → 검수 제출 (올리는 돈 없음)
//        → 검수 통과 → 정해 둔 가격으로 판매 글 → 다른 주민이 사면 수수료를 뺀 몫이 만든 주민에게 (서버 원장)
//  검수 통과 전에는 판매 글을 만들 수 없어서, 정한 가격은 회원 프로필 설정(prefs → 서버)에 잠깐 적어 둠
//
//  작품 하나(화면용): { id, kind(top·furniture·car), name, price, art(그림 주소), base, modelUrl(연결 전엔 null),
//            review(kept 내 소장(검수에 안 냄) · pending 검수 중 · approved 통과 · rejected 반려), active(판매 중 또는 판매 대기),
//            status(서버 검수 상태), mine · owned · soldCount · creator… }
// ============================================================
import { sessionVersion } from '../api/v1.js';
import { ui } from './ui.js';
import { prefs } from './prefs.js';
import { marketApi } from '../api/marketApi.js';
import { cardGlb } from './designGlb.js';

export const ART_SIZE = 256;
const WATCH_MS = 2000; // 내 작품이 검수 중이면 이 간격으로 결과를 확인
const NO_EARNINGS = { sales: [], count: 0, gross: 0, commission: 0, net: 0 };
// 게임 종류 ↔ 서버 템플릿
const TEMPLATE = { top: 'top-v1', furniture: 'chair-v1', car: 'vehicle-l1-v1', hair: 'hair-v1' };
const kindOf = (templateId) => (templateId === 'top-v1' ? 'top' : templateId === 'hair-v1' ? 'hair' : templateId === 'chair-v1' ? 'furniture' : templateId?.startsWith('vehicle-') ? 'car' : null);
const REVIEW = { DRAFT: 'pending', PENDING_REVIEW: 'pending', APPROVED: 'approved', REJECTED: 'rejected', SUSPENDED: 'rejected' };
const priceKey = (versionId) => `market.price.${versionId}`;
const carKey = (versionId) => `market.car.${versionId}`;

let me = null; // 로그인한 주민의 key (engine.me().key) · 손님이면 null
let works = [];
let usage = new Map();
let earned = NO_EARNINGS;
let bounds = null; // 템플릿별 크기 (서버 규칙)
let rev = 0;
const bump = () => ui.set({ marketRev: ++rev });

// 서버 판매 글 → 화면용 작품
function fromListing(l, owned) {
  return {
    id: l.id, listingId: l.id, listingVersion: l.listingVersion, versionId: l.designVersionId,
    kind: kindOf(l.templateId), name: l.title, price: l.price, art: marketApi.previewUrl(l.designVersionId), base: '#ffffff', modelUrl: null, hairStyle: l.hairStyle || null,
    creatorKey: `p${l.sellerPlayerId}`, creatorName: l.creatorNickname, at: Date.parse(l.createdAt),
    active: true, status: 'APPROVED', review: 'approved', soldCount: l.soldCount || 0, mine: `p${l.sellerPlayerId}` === me, owned: owned.has(l.designVersionId),
  };
}
// 판매 글이 없는 내 디자인 (검수 중 · 반려 · 판매 끝)
function fromDesign(d, v, sold) {
  const wanted = prefs.get(priceKey(v.id));
  const review = v.moderationStatus === 'DRAFT' && !wanted ? 'kept' : REVIEW[v.moderationStatus] || 'pending';
  return {
    id: `v:${v.id}`, listingId: null, versionId: v.id, designId: d.id, status: v.moderationStatus,
    kind: kindOf(v.templateId), name: d.title, price: wanted || 0, art: marketApi.previewUrl(v.id), base: '#ffffff', modelUrl: null, hairStyle: v.hairStyle || null,
    creatorKey: me, creatorName: '', at: Date.parse(v.createdAt),
    active: !!wanted && review !== 'rejected', review, reviewNote: '',
    soldCount: sold.get(v.id) || 0, mine: true, owned: false,
  };
}
// 내가 산 작품인데 지금은 판매 글이 없는 것
function fromLicense(a) {
  return {
    id: `v:${a.designVersionId}`, listingId: null, versionId: a.designVersionId,
    kind: kindOf(a.templateId), name: a.title, price: 0, art: marketApi.previewUrl(a.designVersionId), base: '#ffffff', modelUrl: null, hairStyle: a.hairStyle || null,
    creatorKey: null, creatorName: '주민', at: Date.parse(a.createdAt), active: false, usable: a.usable,
    status: a.usable === false ? 'SUSPENDED' : 'APPROVED', review: a.usable === false ? 'rejected' : 'approved', soldCount: 0, mine: false, owned: true,
  };
}

export const market = {
  // 상점에 올라온 작품: 판매 중인 것만 (최근 것부터)
  listings: (kind) => works.filter((l) => l.kind === kind && l.listingId && l.active).sort((a, b) => b.at - a.at),
  get: (id) => works.find((l) => l.id === id) || null,
  byVersion: (versionId) => usage.get(versionId) || works.find((l) => l.versionId === versionId) || null,
  mine: (who, kind) => works.filter((l) => l.mine && (!kind || l.kind === kind)).sort((a, b) => b.at - a.at),
  bought: (who, kind) => works.filter((l) => l.owned && (!kind || l.kind === kind)),
  owns: (who, id) => !!market.get(id)?.owned,
  soldCount: (id) => market.get(id)?.soldCount || 0,
  // 손님은 거래소를 볼 수 없음 (서버 거래소는 조회도 로그인 필요)
  online: () => !!me,

  // 서버에서 다시 받아 옴. 로그인·로그아웃 뒤(who = engine.me(), 손님이면 null)와 사고판 뒤에 부름
  async refresh(who, mayList = () => false) {
    if (who !== undefined) me = who?.key || null;
    if (!me) { works = []; usage.clear(); earned = NO_EARNINGS; bump(); return; }
    const owner = me, before = new Map(works.filter((l) => l.mine).map((l) => [l.versionId, l.review]));
    let listings, designs, licenses, sales, sum;
    try {
      [listings, designs, licenses, sales, sum] = await Promise.all([
        marketApi.listings(owner), marketApi.myDesigns(owner), marketApi.licenses(owner), marketApi.sales(owner), marketApi.earnings(owner)]);
    } catch { return false; /* 읽기 화면은 유지하되 새 외형 사용은 보류 */ }
    if (owner !== me) return; // 그사이 다른 주민으로 바뀜
    const owned = new Set(licenses.map((a) => a.designVersionId));
    const sold = new Map();
    for (const s of sales) sold.set(s.designVersionId, (sold.get(s.designVersionId) || 0) + 1);
    const next = listings.map((l) => fromListing(l, owned)).filter((l) => l.kind);
    const listed = new Set(next.map((l) => l.versionId));
    for (const d of designs) {
      const v = d.versions?.[0]; // 최신 버전
      if (v && !listed.has(v.id) && kindOf(v.templateId)) next.push(fromDesign(d, v, sold));
    }
    for (const a of licenses) if (!listed.has(a.designVersionId) && kindOf(a.templateId)) next.push(fromLicense(a));
    usage = new Map(licenses.map((a) => [a.designVersionId, fromLicense(a)]));
    for (const d of designs) for (const v of d.versions || []) usage.set(v.id, fromDesign(d, v, sold));
    works = next;
    earned = {
      count: sum.saleCount, gross: sum.grossCoins, commission: sum.platformFees, net: sum.earnedCoins,
      sales: sales.map((s) => ({ id: s.id, kind: kindOf(s.templateId), name: s.title, buyerName: s.buyerNickname, price: s.price, net: s.creatorEarnings, at: Date.parse(s.createdAt) })),
    };
    bump();
    // 검수 결과가 나온 내 작품 알림
    for (const l of works) if (l.mine && before.get(l.versionId) === 'pending' && l.review !== 'pending') reviewListeners.forEach((fn) => fn(l));
    // 검수를 통과했는데 아직 판매 글이 없으면 정해 둔 가격으로 판매 시작
    const ready = works.filter((l) => l.mine && !l.listingId && l.review === 'approved' && l.active && mayList(l.kind));
    let started = 0;
    for (const l of ready) {
      if (owner !== me || !mayList(l.kind)) return;
      try { await marketApi.list(l.versionId, l.price, owner, () => mayList(l.kind)); if (owner !== me) return; prefs.set(priceKey(l.versionId), undefined); started++; }
      catch (e) { if (owner !== me) return; if (e.code === 'ALREADY_LISTED') { prefs.set(priceKey(l.versionId), undefined); started++; } }
    }
    if (started) return market.refresh(undefined, mayList);
    watch(mayList);
    return true;
  },
  // 내가 갖기 (판매 없이 소장): 디자인 초안 → GLB 버전(+그림)까지만. 검수에 내지 않음
  async keep(who, d) {
    const owner = who.key, epoch = sessionVersion();
    const version = await saveDesign(owner, d);
    await market.refresh();
    if (owner !== me || epoch !== sessionVersion()) throw new Error('로그인 상태가 바뀌었어요.');
    return market.get(`v:${version.id}`) || { id: `v:${version.id}`, versionId: version.id, designId: version.designId, name: d.name, kind: d.kind, mine: true, review: 'kept' };
  },
  // 올리기 (돈 안 듦): 디자인 초안 → GLB 버전(+그림) → 검수 제출. 통과하면 refresh 가 판매 글을 만듦
  async register(who, d, mayWrite = () => false) {
    if (!mayWrite()) throw new Error('해당 상점 안에서 작품을 등록해 주세요.');
    const version = await saveDesign(who.key, d, true, mayWrite);
    prefs.set(priceKey(version.id), d.price);
    await market.refresh();
    return market.get(`v:${version.id}`) || { id: `v:${version.id}`, versionId: version.id, designId: version.designId, name: d.name, kind: d.kind, mine: true, review: 'kept' };
  },
  // 갖고 있던 내 작품을 판매로 올리기: 가격을 적어 두고, 아직 검수 전(소장)·반려면 검수에 냄
  //  이미 통과한 작품(판매를 그만뒀던 것)은 검수 없이 refresh 가 바로 판매 글을 만듦
  canSell: (l) => !!l?.mine && !l.listingId && !l.active,
  async sell(who, id, price, mayWrite = () => false) {
    if (!mayWrite() || who.key !== me) throw new Error('해당 상점 안에서 작품을 판매해 주세요.');
    const l = market.get(id);
    if (!market.canSell(l)) throw new Error('이미 판매 중이거나 검수 중인 작품이에요');
    prefs.set(priceKey(l.versionId), price);
    try { if (l.status === 'DRAFT' || l.status === 'REJECTED') await marketApi.submit(l.designId, l.versionId, who.key, mayWrite); }
    catch (e) { if (who.key === me) prefs.set(priceKey(l.versionId), undefined); throw e; }
    await market.refresh(undefined, (kind) => mayWrite() && kind === l.kind);
    return market.get(id);
  },
  // 작업실에서 AI 3D로 만들어 가진 차: 작품(디자인 버전) ↔ 저장한 내 차(자산) 짝 · 서버 프로필 설정에 둠
  linkCar: (versionId, assetId) => prefs.set(carKey(versionId), assetId),
  carAsset: (l) => (l?.kind === 'car' && l.versionId ? prefs.get(carKey(l.versionId)) || null : null),
  // 내 차 목록(차 만들기 창)에 보여 줄 이름
  carName(assetId) {
    const key = Object.entries(prefs.all()).find(([k, v]) => k.startsWith('market.car.') && v === assetId)?.[0];
    return key ? market.get(`v:${key.slice('market.car.'.length)}`)?.name || null : null;
  },
  // 입기·타기에 쓸 수 있는지: 내가 만든 것(검수 전이어도) · 산 것. 가구 놓기는 아직
  usable: (l) => !!l && l.status !== 'SUSPENDED' && l.usable !== false && (l.mine || l.owned)
    && (l.kind === 'car' || (['top', 'hair'].includes(l.kind) && l.status === 'APPROVED')),
  // 서버가 냥을 옮기고(산 주민 → 만든 주민, 수수료 뺌) 사용권을 줌 → { paidCoins, creatorEarnings, platformFee, coinBalance }
  async buy(who, id, mayWrite = () => false) {
    const l = market.get(id);
    const r = await marketApi.buy(l.listingId, l.listingVersion, who.key, mayWrite);
    await market.refresh();
    if (who.key !== me) throw new Error('로그인 상태가 바뀌었어요.');
    return r;
  },
  review: (l) => l?.review || 'approved',
  // 판매 그만두기 (이미 산 주민은 그대로 가짐) · 검수 중이면 통과해도 팔지 않게 정해 둔 가격을 지움
  async stop(who, id, mayWrite = () => false) {
    const l = market.get(id);
    if (l.listingId) await marketApi.cancel(l.listingId, l.listingVersion, who.key, mayWrite);
    else prefs.set(priceKey(l.versionId), undefined);
    await market.refresh();
  },
  // 내 판매 수익 (서버가 계산)
  earnings: () => earned,
  // 판매 가능 여부 (이유는 화면에 그대로 보여 줌)
  canBuy(who, l, coins) {
    if (!l?.listingId || !l.active || l.review !== 'approved') return '판매가 끝난 작품이에요';
    if (l.mine) return '내가 만든 작품이에요';
    if (l.owned) return '이미 산 작품이에요';
    if (coins < l.price) return '냥이 모자라요';
    return null;
  },
};

// 디자인 초안 → GLB 버전(+그림) (submit 이면 검수 제출까지) → 버전 { id, designId?, … } · 그사이 로그인이 바뀌면 멈춤
async function saveDesign(owner, { kind, name, art, base }, submit = false, mayWrite) {
  const png = await flatten(art, kind === 'top' ? base : null);
  if (owner !== me) throw new Error('로그인 상태가 바뀌었어요.');
  bounds ||= Object.fromEntries((await marketApi.templates(owner)).map((t) => [t.id, t.rules?.bounds]));
  const template = TEMPLATE[kind];
  const file = new Blob([cardGlb(new Uint8Array(await png.arrayBuffer()), bounds[template])], { type: 'model/gltf-binary' });
  if (owner !== me) throw new Error('로그인 상태가 바뀌었어요.');
  const version = await marketApi.register({ title: name, templateId: template, file, preview: png }, owner, { submit }, mayWrite);
  if (owner !== me) throw new Error('로그인 상태가 바뀌었어요.');
  return version;
}

// 그림 가장자리 색 (윗옷 그림은 바탕색을 깔아 올리므로 = 바탕색). 못 읽으면 흰색
export async function edgeColor(url) {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 1, 1, 1, 1, 0, 0, 1, 1);
    const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
    return a < 128 ? '#ffffff' : `#${((1 << 24) | (r << 16) | (gr << 8) | b).toString(16).slice(1)}`;
  } catch { return '#ffffff'; }
}

// 내 작품 중 검수 중인 게 있으면 잠깐 뒤 다시 확인
let watching = null;
function watch(mayList) {
  if (watching || !works.some((l) => l.mine && l.review === 'pending' && l.active)) return;
  watching = setTimeout(() => { watching = null; market.refresh(undefined, mayList); }, WATCH_MS);
}

// 그림(투명 배경 PNG data URL) → 서버에 올릴 PNG. 윗옷은 바탕색을 깔아 한 장으로
async function flatten(art, base) {
  const img = new Image();
  img.src = art;
  await img.decode();
  const c = document.createElement('canvas'); c.width = c.height = ART_SIZE;
  const g = c.getContext('2d');
  if (base) { g.fillStyle = base; g.fillRect(0, 0, ART_SIZE, ART_SIZE); }
  g.drawImage(img, 0, 0, ART_SIZE, ART_SIZE);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}

// ---------- 3D 변환 (다른 담당 · 연결 자리) ----------
//  그림(PNG data URL)을 3D 모델로 바꾸는 건 변환 담당 서비스가 함.
//  화면은 이 함수 하나만 부르고 결과의 status 로 보여 줌:
//    'converting' 변환 중 · 'ready' 완료(modelUrl 이 있으면 3D 모델) · 'failed' 실패(message)
//  지금은 연결 전이라 잠깐 기다렸다가 modelUrl 없이 'ready' 를 돌려줌 → 화면엔 "3D 모델 자리"가 보임
//  (거래소에 올릴 때는 그림을 붙인 자리 모델 GLB 를 만들어 보냄 · designGlb.js)
export async function requestConversion({ kind, art }) {
  void kind; void art;
  await new Promise((r) => setTimeout(r, 900));
  return { status: 'ready', modelUrl: null };
}

// 검수 결과 알림 (엔진이 "검수 통과!" 알림을 띄움)
const reviewListeners = new Set();
export const onReviewed = (fn) => { reviewListeners.add(fn); return () => reviewListeners.delete(fn); };
