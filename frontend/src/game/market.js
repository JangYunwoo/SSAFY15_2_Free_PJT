// ============================================================
//  창작물 판매 (주민이 그린 옷·가구를 상점에 올려 팔기)
//
//  ⚠ 지금은 서버 API 가 없어서 이 브라우저(localStorage)에만 저장하는 임시 저장소예요.
//    같은 브라우저 안에서는 ?slot=1 · ?slot=2 처럼 다른 주민끼리 서로 올리고 살 수 있어요.
//    서버가 생기면 아래 market 객체의 함수들을 API 호출로 바꾸면 돼요 (화면은 그대로).
//
//  흐름: 그리기 → 3D로 바꾸기(변환 담당 · requestConversion) → 이름·가격 정하고 올리기 (올리는 돈 없음)
//        → 검수(검수 담당 · requestReview) 통과 → 판매 중 → 다른 주민이 사면 상점 수수료를 떼고 나머지가 만든 주민 몫
//
//  작품 하나: { id, kind(top·furniture·car), name, price, art(그림 PNG), base(윗옷 바탕색), modelUrl(3D 변환 결과, 연결 전엔 null),
//            review(pending 검수 중 · approved 통과 · rejected 반려) · reviewNote, active(판매 그만두면 false), creator… }
// ============================================================
import { ui } from './ui.js';
import { shopFee, creatorGets } from '../data/market.js';

const KEY = 'seoul-island-market-v1';
export const ART_SIZE = 256;

let data; // 맨 아래에서 불러옴 (처음 작품 그림 함수가 먼저 정의돼야 해서)
function load() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(KEY)); } catch { /* 무시 */ }
  if (!d || !Array.isArray(d.listings)) d = { listings: [], sales: [], owned: {} };
  // 처음 작품이 빠져 있으면 채움 (자동차처럼 나중에 생긴 종류도)
  for (const s of seedListings()) if (!d.listings.some((l) => l.id === s.id)) d.listings.push(s);
  return d;
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* 저장 공간이 꽉 차면 이번 판만 */ }
  bump();
}
let rev = 0;
const bump = () => ui.set({ marketRev: ++rev });
// 다른 탭(다른 주민)이 사고팔면 바로 반영
addEventListener('storage', (e) => { if (e.key === KEY) { data = load(); bump(); } });

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const market = {
  // 상점에 올라온 작품: 검수를 통과하고 판매 중인 것만 (최근 것부터)
  listings: (kind) => data.listings.filter((l) => l.kind === kind && l.active && reviewOf(l) === 'approved').sort((a, b) => b.at - a.at),
  get: (id) => data.listings.find((l) => l.id === id) || null,
  mine: (me, kind) => data.listings.filter((l) => l.creatorKey === me.key && (!kind || l.kind === kind)).sort((a, b) => b.at - a.at),
  bought: (me, kind) => (data.owned[me.key] || []).map((id) => market.get(id)).filter((l) => l && (!kind || l.kind === kind)),
  owns: (me, id) => (data.owned[me.key] || []).includes(id),
  soldCount: (id) => data.sales.filter((s) => s.listingId === id).length,

  // 올리기 (돈 안 듦) → 검수 중으로 시작, 검수 결과가 오면 판매 시작 또는 반려
  register(me, { kind, name, price, art, base, modelUrl = null }) {
    const l = { id: newId(), kind, name, price, art, base, modelUrl, creatorKey: me.key, creatorName: me.name, at: Date.now(), active: true, review: 'pending' };
    data.listings.push(l);
    persist();
    startReview(l);
    return l;
  },
  // 값은 엔진이 먼저 벨로 냄 → 수수료 · 만든 주민 몫을 기록하고 산 사람에게 줌
  buy(me, id) {
    const l = market.get(id);
    const sale = { id: newId(), listingId: id, name: l.name, kind: l.kind, buyerKey: me.key, buyerName: me.name, creatorKey: l.creatorKey, price: l.price, fee: shopFee(l.price), net: creatorGets(l.price), at: Date.now() };
    data.sales.push(sale);
    (data.owned[me.key] ||= []).push(id);
    persist();
    return sale;
  },
  review: (l) => reviewOf(l),
  // 판매 그만두기 (이미 산 주민은 그대로 가짐)
  stop(me, id) {
    const l = market.get(id);
    if (l && l.creatorKey === me.key) { l.active = false; persist(); }
  },
  // 내 판매 수익
  earnings(me) {
    const sales = data.sales.filter((s) => s.creatorKey === me.key).sort((a, b) => b.at - a.at);
    const sum = (k) => sales.reduce((n, s) => n + s[k], 0);
    return { sales, count: sales.length, gross: sum('price'), commission: sum('fee'), net: sum('net') };
  },
  // 판매 가능 여부 (이유는 화면에 그대로 보여 줌)
  canBuy(me, l, coins) {
    if (!l?.active || reviewOf(l) !== 'approved') return '판매가 끝난 작품이에요';
    if (l.creatorKey === me.key) return '내가 만든 작품이에요';
    if (market.owns(me, l.id)) return '이미 산 작품이에요';
    if (coins < l.price) return '벨이 모자라요';
    return null;
  },
};

// ---------- 3D 변환 (다른 담당 · 연결 자리) ----------
//  그림(PNG data URL)을 3D 모델로 바꾸는 건 변환 담당 서비스가 함.
//  화면은 이 함수 하나만 부르고 결과의 status 로 보여 줌:
//    'converting' 변환 중 · 'ready' 완료(modelUrl 이 있으면 3D 모델) · 'failed' 실패(message)
//  지금은 연결 전이라 잠깐 기다렸다가 modelUrl 없이 'ready' 를 돌려줌 → 화면엔 "3D 모델 자리"가 보임
//  연결할 때: 이 함수 안만 변환 API 호출로 바꾸면 됨 (예: POST 그림 → 작업 id → 완료될 때까지 기다리기)
export async function requestConversion({ kind, art }) {
  void kind; void art;
  await new Promise((r) => setTimeout(r, 900));
  return { status: 'ready', modelUrl: null };
}

// ---------- 검수 (검수 담당 · 연결 자리) ----------
//  docs/mvp4.md: 디자인 제작 → 자동 검사 → 검수 → 판매 등록. 화면은 작품의 review 상태만 보여 줌
//  requestReview 는 { decision: 'approved' } 또는 { decision: 'rejected', note: '반려 이유' } 를 돌려줌
//  지금은 연결 전이라 몇 초 뒤 자동으로 통과시킴 (연결할 때 이 함수 안만 검수 API 로 바꾸면 됨)
export async function requestReview(listing) {
  void listing;
  await new Promise((r) => setTimeout(r, 4000));
  return { decision: 'approved' };
}
const reviewOf = (l) => l.review || 'approved'; // 검수 단계가 생기기 전 기록은 통과로 봄
const reviewing = new Set();
function startReview(l) {
  if (reviewing.has(l.id)) return;
  reviewing.add(l.id);
  requestReview(l).then((r) => {
    reviewing.delete(l.id);
    const cur = market.get(l.id);
    if (!cur || cur.review !== 'pending') return;
    cur.review = r.decision === 'approved' ? 'approved' : 'rejected';
    cur.reviewNote = r.note || '';
    persist();
    reviewListeners.forEach((fn) => fn(cur));
  });
}
// 검수 결과 알림 (엔진이 "검수 통과!" 알림을 띄움)
const reviewListeners = new Set();
export const onReviewed = (fn) => { reviewListeners.add(fn); return () => reviewListeners.delete(fn); };

// ---------- 처음부터 상점에 있는 다른 주민 작품 (빈 상점이 되지 않게) ----------
function art(draw) {
  const c = document.createElement('canvas'); c.width = c.height = ART_SIZE;
  const g = c.getContext('2d');
  g.lineCap = g.lineJoin = 'round';
  draw(g, ART_SIZE);
  return c.toDataURL('image/png');
}
const heart = (g, x, y, r, fill) => {
  g.beginPath(); g.moveTo(x, y + r * 0.9);
  g.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.7, y - r * 1.4, x, y - r * 0.5);
  g.bezierCurveTo(x + r * 0.7, y - r * 1.4, x + r * 1.6, y - r * 0.2, x, y + r * 0.9);
  g.fillStyle = fill; g.fill();
};
const star = (g, x, y, r, fill) => {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fillStyle = fill; g.fill();
};
// 옆에서 본 동글동글 자동차 (처음 작품용)
function car(g, S, body, win, van = false) {
  g.fillStyle = body;
  g.beginPath(); g.roundRect(S * 0.1, S * 0.5, S * 0.8, S * 0.2, S * 0.08); g.fill();
  g.beginPath(); g.roundRect(S * (van ? 0.14 : 0.24), S * (van ? 0.3 : 0.36), S * (van ? 0.66 : 0.48), S * 0.2, S * 0.08); g.fill();
  g.fillStyle = win;
  g.beginPath(); g.roundRect(S * (van ? 0.18 : 0.29), S * (van ? 0.34 : 0.4), S * 0.17, S * 0.1, S * 0.03); g.fill();
  g.beginPath(); g.roundRect(S * (van ? 0.4 : 0.5), S * (van ? 0.34 : 0.4), S * 0.17, S * 0.1, S * 0.03); g.fill();
  for (const x of [0.28, 0.72]) {
    g.fillStyle = '#3b3b44'; g.beginPath(); g.arc(S * x, S * 0.72, S * 0.09, 0, 7); g.fill();
    g.fillStyle = '#d9d9de'; g.beginPath(); g.arc(S * x, S * 0.72, S * 0.04, 0, 7); g.fill();
  }
  g.fillStyle = '#fff6dc'; g.beginPath(); g.arc(S * 0.86, S * 0.56, S * 0.03, 0, 7); g.fill();
}
function seedListings() {
  if (typeof document === 'undefined') return [];
  const t0 = Date.now() - 86400000;
  const L = (id, kind, name, price, base, creatorName, draw, i) => ({ id: `seed-${id}`, kind, name, price, base, art: art(draw), modelUrl: null, creatorKey: `npc:${creatorName}`, creatorName, at: t0 + i * 60000, active: true, review: 'approved' });
  return [
    L('heart', 'top', '하트 뿅뿅 티', 240, '#ffd6e0', '냥시장', (g, S) => { heart(g, S / 2, S * 0.5, S * 0.22, '#ff6b8b'); heart(g, S * 0.24, S * 0.25, S * 0.06, '#ffffff'); heart(g, S * 0.78, S * 0.78, S * 0.07, '#ffffff'); }, 1),
    L('star', 'top', '밤하늘 별 티', 320, '#3a3f6b', '도토리', (g, S) => { star(g, S * 0.5, S * 0.45, S * 0.16, '#ffd166'); [[0.2, 0.2], [0.8, 0.25], [0.3, 0.75], [0.75, 0.7], [0.55, 0.85]].forEach(([x, y]) => star(g, S * x, S * y, S * 0.05, '#fff6dc')); }, 2),
    L('seoul', 'top', '서울섬 로고 티', 180, '#ffffff', '모카', (g, S) => { g.fillStyle = '#7fcb98'; g.beginPath(); g.ellipse(S / 2, S * 0.5, S * 0.3, S * 0.2, 0, 0, 7); g.fill(); g.fillStyle = '#6b4f2e'; g.font = `${S * 0.11}px Jua, sans-serif`; g.textAlign = 'center'; g.fillText('SEOUL', S / 2, S * 0.48); g.fillText('ISLAND', S / 2, S * 0.6); }, 3),
    L('bearchair', 'furniture', '곰돌이 의자', 420, '#ffffff', '도토리', (g, S) => {
      g.fillStyle = '#9b6b43';
      for (const x of [0.34, 0.66]) { g.beginPath(); g.arc(S * x, S * 0.16, S * 0.07, 0, 7); g.fill(); }
      g.fillRect(S * 0.3, S * 0.16, S * 0.4, S * 0.38);
      g.fillStyle = '#c99468'; g.fillRect(S * 0.24, S * 0.52, S * 0.52, S * 0.1);
      g.fillStyle = '#9b6b43'; for (const x of [0.27, 0.66]) g.fillRect(S * x, S * 0.62, S * 0.07, S * 0.34);
      g.fillStyle = '#2b1d14'; for (const x of [0.43, 0.57]) { g.beginPath(); g.arc(S * x, S * 0.3, S * 0.025, 0, 7); g.fill(); }
    }, 4),
    L('cloudsofa', 'furniture', '몽글 구름 소파', 680, '#ffffff', '냥시장', (g, S) => {
      g.fillStyle = '#c3e4ff';
      for (const [x, y, r] of [[0.25, 0.45, 0.16], [0.5, 0.38, 0.2], [0.75, 0.45, 0.16], [0.15, 0.62, 0.12], [0.85, 0.62, 0.12]]) { g.beginPath(); g.arc(S * x, S * y, S * r, 0, 7); g.fill(); }
      g.fillRect(S * 0.12, S * 0.5, S * 0.76, S * 0.26);
      g.fillStyle = '#ffffff'; g.fillRect(S * 0.2, S * 0.58, S * 0.6, S * 0.1);
      g.fillStyle = '#a8743f'; for (const x of [0.18, 0.76]) g.fillRect(S * x, S * 0.76, S * 0.06, S * 0.18);
    }, 5),
    L('minicar', 'car', '말랑 미니카', 900, '#ffffff', '냥시장', (g, S) => car(g, S, '#ff8fa3', '#ffffff'), 7),
    L('bluevan', 'car', '하늘 캠핑밴', 1400, '#ffffff', '도토리', (g, S) => { car(g, S, '#7bc8f6', '#fff6dc', true); }, 8),
    L('lemon', 'car', '레몬 택시', 1100, '#ffffff', '모카', (g, S) => { car(g, S, '#ffd166', '#2b1d14'); g.fillStyle = '#2b1d14'; g.fillRect(S * 0.42, S * 0.3, S * 0.16, S * 0.06); }, 9),
    L('flowerpot', 'furniture', '해바라기 화분', 260, '#ffffff', '모카', (g, S) => {
      g.fillStyle = '#5fae7a'; g.fillRect(S * 0.48, S * 0.35, S * 0.05, S * 0.35);
      g.fillStyle = '#ffd166'; for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; g.beginPath(); g.arc(S * 0.5 + Math.cos(a) * S * 0.11, S * 0.28 + Math.sin(a) * S * 0.11, S * 0.06, 0, 7); g.fill(); }
      g.fillStyle = '#8a5a2b'; g.beginPath(); g.arc(S * 0.5, S * 0.28, S * 0.08, 0, 7); g.fill();
      g.fillStyle = '#e8735a'; g.beginPath(); g.moveTo(S * 0.32, S * 0.68); g.lineTo(S * 0.68, S * 0.68); g.lineTo(S * 0.62, S * 0.95); g.lineTo(S * 0.38, S * 0.95); g.closePath(); g.fill();
    }, 6),
  ];
}

data = load();
// 창을 닫았다 열면 검수 중이던 작품을 다시 검수 요청
for (const l of data.listings) if (l.review === 'pending') startReview(l);
