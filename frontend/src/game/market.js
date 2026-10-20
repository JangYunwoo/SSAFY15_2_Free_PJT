// ============================================================
//  창작물 판매 (주민이 그린 옷·가구를 상점에 올려 팔기)
//
//  작품 · 판매 기록은 서버 DB 에 있음 (api/marketApi.js). 여기는 그 목록을 들고 있다가
//  화면이 바로 읽을 수 있게 주는 곳 (화면 함수는 예전처럼 동기: listings · get · mine …)
//  올리기 · 사기 · 판매 그만두기는 서버에 보내고, 끝나면 그 작품만 바꿔 끼움
//
//  흐름: 그리기 → 3D로 바꾸기(변환 담당 · requestConversion) → 이름·가격 정하고 올리기 (올리는 돈 없음)
//        → 검수(서버) 통과 → 판매 중 → 다른 주민이 사면 상점 수수료를 떼고 나머지가 만든 주민 몫 (서버 원장)
//
//  작품 하나: { id, kind(top·furniture·car), name, price, art(그림 PNG), base(윗옷 바탕색), modelUrl(3D 변환 결과, 연결 전엔 null),
//            review(pending 검수 중 · approved 통과 · rejected 반려) · reviewNote, active(판매 그만두면 false),
//            mine(내 작품) · owned(내가 산 작품) · soldCount · creator… }
// ============================================================
import { ui } from './ui.js';
import { marketApi } from '../api/marketApi.js';

export const ART_SIZE = 256;
const WATCH_MS = 2000; // 내 작품이 검수 중이면 이 간격으로 결과를 확인
const NO_EARNINGS = { sales: [], count: 0, gross: 0, commission: 0, net: 0 };

let listings = [];
let earned = NO_EARNINGS;
let rev = 0;
const bump = () => ui.set({ marketRev: ++rev });

// 서버 모양 → 화면이 쓰던 모양 (creatorKey 는 engine.me().key 와 같은 규칙)
function view(l) {
  return { ...l, art: l.art || seedArt(l.seedKey), creatorKey: l.creatorPlayerId ? `p${l.creatorPlayerId}` : `npc:${l.creatorName}` };
}
function put(l) {
  const v = view(l), i = listings.findIndex((x) => x.id === v.id);
  if (i >= 0) listings[i] = v; else listings.push(v);
  bump();
  return v;
}

export const market = {
  // 상점에 올라온 작품: 검수를 통과하고 판매 중인 것만 (최근 것부터)
  listings: (kind) => listings.filter((l) => l.kind === kind && l.active && l.review === 'approved').sort((a, b) => b.at - a.at),
  get: (id) => listings.find((l) => l.id === id) || null,
  mine: (me, kind) => listings.filter((l) => l.mine && (!kind || l.kind === kind)).sort((a, b) => b.at - a.at),
  bought: (me, kind) => listings.filter((l) => l.owned && (!kind || l.kind === kind)),
  owns: (me, id) => !!market.get(id)?.owned,
  soldCount: (id) => market.get(id)?.soldCount || 0,

  // 서버에서 목록(과 내 작품이 있으면 판매 수익)을 다시 받아 옴. 로그인·로그아웃 뒤에도 부름
  async refresh() {
    const before = new Map(listings.filter((l) => l.mine).map((l) => [l.id, l.review]));
    try { listings = ((await marketApi.listings())?.listings || []).map(view); }
    catch { return; /* 연결이 안 되면 들고 있던 목록 그대로 */ }
    if (listings.some((l) => l.mine)) {
      try { earned = await marketApi.earnings(); } catch { /* 다음에 다시 */ }
    } else earned = NO_EARNINGS;
    bump();
    // 검수 결과가 나온 내 작품 알림
    for (const l of listings) if (l.mine && before.get(l.id) === 'pending' && l.review !== 'pending') reviewListeners.forEach((fn) => fn(l));
    watch();
  },
  // 올리기 (돈 안 듦) → 검수 중으로 시작, 서버 검수 결과가 나오면 판매 시작 또는 반려
  async register(me, { kind, name, price, art, base, modelUrl = null }) {
    const l = put(await marketApi.register({ kind, name, price, art, base, modelUrl }));
    watch();
    return l;
  },
  // 서버가 벨을 옮기고(산 주민 → 만든 주민, 수수료 뺌) 판매 기록을 남김 → { listing, coinBalance, fee, net }
  async buy(me, id) {
    const r = await marketApi.buy(id);
    put(r.listing);
    return r;
  },
  review: (l) => l?.review || 'approved',
  // 판매 그만두기 (이미 산 주민은 그대로 가짐)
  async stop(me, id) { put(await marketApi.stop(id)); },
  // 내 판매 수익 (서버가 계산)
  earnings: () => earned,
  // 판매 가능 여부 (이유는 화면에 그대로 보여 줌)
  canBuy(me, l, coins) {
    if (!l?.active || l.review !== 'approved') return '판매가 끝난 작품이에요';
    if (l.mine) return '내가 만든 작품이에요';
    if (l.owned) return '이미 산 작품이에요';
    if (coins < l.price) return '벨이 모자라요';
    return null;
  },
};

// 내 작품 중 검수 중인 게 있으면 잠깐 뒤 다시 확인
let watching = null;
function watch() {
  if (watching || !listings.some((l) => l.mine && l.review === 'pending')) return;
  watching = setTimeout(() => { watching = null; market.refresh(); }, WATCH_MS);
}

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
// 처음 작품의 그림은 seedKey 로 여기서 그림 (이름·가격·만든 주민은 서버 V10 마이그레이션에 있음)
const seedArts = {};
function seedArt(key) {
  if (!key || typeof document === 'undefined') return null;
  if (!(key in seedArts)) seedArts[key] = SEEDS[key] ? art(SEEDS[key]) : null;
  return seedArts[key];
}
const SEEDS = {
  heart: (g, S) => { heart(g, S / 2, S * 0.5, S * 0.22, '#ff6b8b'); heart(g, S * 0.24, S * 0.25, S * 0.06, '#ffffff'); heart(g, S * 0.78, S * 0.78, S * 0.07, '#ffffff'); },
  star: (g, S) => { star(g, S * 0.5, S * 0.45, S * 0.16, '#ffd166'); [[0.2, 0.2], [0.8, 0.25], [0.3, 0.75], [0.75, 0.7], [0.55, 0.85]].forEach(([x, y]) => star(g, S * x, S * y, S * 0.05, '#fff6dc')); },
  seoul: (g, S) => { g.fillStyle = '#7fcb98'; g.beginPath(); g.ellipse(S / 2, S * 0.5, S * 0.3, S * 0.2, 0, 0, 7); g.fill(); g.fillStyle = '#6b4f2e'; g.font = `${S * 0.11}px Jua, sans-serif`; g.textAlign = 'center'; g.fillText('SEOUL', S / 2, S * 0.48); g.fillText('ISLAND', S / 2, S * 0.6); },
  bearchair: (g, S) => {
    g.fillStyle = '#9b6b43';
    for (const x of [0.34, 0.66]) { g.beginPath(); g.arc(S * x, S * 0.16, S * 0.07, 0, 7); g.fill(); }
    g.fillRect(S * 0.3, S * 0.16, S * 0.4, S * 0.38);
    g.fillStyle = '#c99468'; g.fillRect(S * 0.24, S * 0.52, S * 0.52, S * 0.1);
    g.fillStyle = '#9b6b43'; for (const x of [0.27, 0.66]) g.fillRect(S * x, S * 0.62, S * 0.07, S * 0.34);
    g.fillStyle = '#2b1d14'; for (const x of [0.43, 0.57]) { g.beginPath(); g.arc(S * x, S * 0.3, S * 0.025, 0, 7); g.fill(); }
  },
  cloudsofa: (g, S) => {
    g.fillStyle = '#c3e4ff';
    for (const [x, y, r] of [[0.25, 0.45, 0.16], [0.5, 0.38, 0.2], [0.75, 0.45, 0.16], [0.15, 0.62, 0.12], [0.85, 0.62, 0.12]]) { g.beginPath(); g.arc(S * x, S * y, S * r, 0, 7); g.fill(); }
    g.fillRect(S * 0.12, S * 0.5, S * 0.76, S * 0.26);
    g.fillStyle = '#ffffff'; g.fillRect(S * 0.2, S * 0.58, S * 0.6, S * 0.1);
    g.fillStyle = '#a8743f'; for (const x of [0.18, 0.76]) g.fillRect(S * x, S * 0.76, S * 0.06, S * 0.18);
  },
  minicar: (g, S) => car(g, S, '#ff8fa3', '#ffffff'),
  bluevan: (g, S) => { car(g, S, '#7bc8f6', '#fff6dc', true); },
  lemon: (g, S) => { car(g, S, '#ffd166', '#2b1d14'); g.fillStyle = '#2b1d14'; g.fillRect(S * 0.42, S * 0.3, S * 0.16, S * 0.06); },
  flowerpot: (g, S) => {
    g.fillStyle = '#5fae7a'; g.fillRect(S * 0.48, S * 0.35, S * 0.05, S * 0.35);
    g.fillStyle = '#ffd166'; for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; g.beginPath(); g.arc(S * 0.5 + Math.cos(a) * S * 0.11, S * 0.28 + Math.sin(a) * S * 0.11, S * 0.06, 0, 7); g.fill(); }
    g.fillStyle = '#8a5a2b'; g.beginPath(); g.arc(S * 0.5, S * 0.28, S * 0.08, 0, 7); g.fill();
    g.fillStyle = '#e8735a'; g.beginPath(); g.moveTo(S * 0.32, S * 0.68); g.lineTo(S * 0.68, S * 0.68); g.lineTo(S * 0.62, S * 0.95); g.lineTo(S * 0.38, S * 0.95); g.closePath(); g.fill();
  },
};

market.refresh();
