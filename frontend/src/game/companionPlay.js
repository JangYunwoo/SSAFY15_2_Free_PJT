// 발표 시연 2단계: 지금 동행 주민이 게임에 같이 들어와 "같이 하는" 모습 (가상 참가자).
//
// - 이름은 늘 지금 동행(companionDemo.js)에서 가져온다. 결과 · 진행 화면에 그 이름 그대로.
// - 실력은 모든 주민 · 모든 게임에 같은 "중간" 정책 (MEDIUM). 계정별 학습 수준은 쓰지 않는다.
//   점수 게임: 서버 GameCatalog 의 게임별 절대 점수 상한(SCORE_CAP)의 38~58% 를 목표로, 가끔 실수(점수 못 얻음)한다.
//   그래서 유저가 잘하면 이기고 못하면 진다 — 늘 지거나 늘 이기게 만들지 않는다.
// - 가상 결과는 화면 표시용이다. 유저 점수 · 보상 · 공식 랭킹 · 재화에 넣지 않는다 (결과 줄 rows 에만 한 줄 덧붙임).
// - 테스트는 seed 로 같은 결과를 다시 낼 수 있다.

/** 서버 GameCatalog.solo(...) 의 scoreCap 과 같은 값 (게임 규칙상 한 판 절대 점수 상한) */
export const SCORE_CAP = {
  fruit: 1820, fish: 1860, chicken: 900, bug: 1110, soccer: 900, duckboat: 300, locks: 400, catchball: 1900, feed: 3000,
  karaoke: 2000, guide: 2300, parade: 1840, flight: 350, fashion: 1925, claw: 360, homerun: 750, conductor: 1520,
  kpop: 2290, factory: 2290, garden: 2290, stairs: 236,
};

/** 점수가 아닌 결과를 내는 활동 (멀티 · 생존 · 레이싱 · 건설 · 카지노) */
export const SPECIAL = {
  soccermulti: 'goals', duckboatmulti: 'rank', battleroyale: 'rank', survival: 'wave', survivalcoop: 'wave', stairsrelay: 'floors',
  racing: 'race', construction: 'build', coopbuild: 'build', casino: 'casino',
};

/** 모든 주민 · 모든 게임에 같은 중간 실력 */
export const MEDIUM = Object.freeze({
  /** 점수 상한 대비 목표 비율 (중간) */
  low: 0.38, high: 0.58,
  /** 득점 간격(초) · 실수 확률 (한 번 득점 시도 중) */
  gapMin: 0.9, gapMax: 2.4, mistake: 0.14,
  /** 순위 게임: 전체 인원 중 가운데쯤 (35~65%) */
  rankLow: 0.35, rankHigh: 0.65,
});

/** 시간 제한이 없는 게임의 한 판 길이(초, 진행 연출용) */
const TYPICAL_SEC = { stairs: 70, homerun: 60, claw: 60, locks: 60, flight: 80, chicken: 60, duckboat: 75, soccer: 120 };

/** 같은 seed → 같은 결과 (테스트 · 재현) */
export function seeded(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (r, lo, hi) => lo + (hi - lo) * r();

/** 이 활동이 가상 참가를 지원하는가 */
export function supports(game) { return !!(SCORE_CAP[game] || SPECIAL[game]); }

/**
 * 한 판의 가상 참가자. step(dt) 로 진행 · final() 로 결과.
 * 결과는 판을 시작할 때 이미 정해진다 (유저가 일찍 끝내도 주민 결과가 줄지 않음 → 유저 플레이에 따라 승패가 갈림).
 */
export class CompanionPlay {
  constructor({ game, name, duration = 0, players = 8, rng = Math.random }) {
    if (!supports(game)) throw new Error(`no companion play for ${game}`);
    this.game = game; this.name = name; this.rng = rng;
    this.kind = SCORE_CAP[game] ? 'score' : SPECIAL[game];
    this.length = duration > 0 ? duration : (TYPICAL_SEC[game] ?? 60);
    this.players = Math.max(2, players | 0);
    this.t = 0; this.events = []; this.done = false;
    this.plan();
    this.shown = 0; this.mistakes = 0; this.nextAt = between(rng, MEDIUM.gapMin, MEDIUM.gapMax);
  }
  plan() {
    const r = this.rng;
    if (this.kind === 'score') {
      this.cap = SCORE_CAP[this.game];
      this.target = Math.round(this.cap * between(r, MEDIUM.low, MEDIUM.high));
    } else if (this.kind === 'rank') {
      const lo = Math.max(1, Math.ceil(this.players * MEDIUM.rankLow)), hi = Math.max(lo, Math.ceil(this.players * MEDIUM.rankHigh));
      this.target = lo + Math.floor(r() * (hi - lo + 1));
      this.kills = Math.floor(between(r, 0, 3.4));
    } else if (this.kind === 'goals') {
      this.target = r() < 0.3 ? 0 : r() < 0.75 ? 1 : 2;
    } else if (this.kind === 'wave') {
      this.target = Math.round(between(r, 4, 9)); this.kills = Math.round(this.target * between(r, 3, 6));
    } else if (this.kind === 'floors') {
      this.target = Math.round(between(r, 40, 80));
    } else if (this.kind === 'race') {
      this.target = Math.ceil(this.players * between(r, MEDIUM.rankLow, MEDIUM.rankHigh));
      this.gapSec = Math.round(between(r, 1.5, 9) * 10) / 10; // 1위와의 차 (초)
    } else if (this.kind === 'build') {
      this.target = Math.round(between(r, 10, 18));
    } else if (this.kind === 'casino') {
      this.spins = Math.round(between(r, 6, 14));
      this.target = Math.round(between(r, -30, 22)); // 가상 칩 100개로 시작했을 때 남은 차이 (실제 냥 아님)
    }
  }
  /** 진행. 돌려준 이벤트: { type:'score', amount } · { type:'mistake' } (화면이 한 줄 띄움) */
  step(dt) {
    if (this.done || !(dt > 0)) return [];
    this.t += dt; const out = [];
    if (this.kind === 'score') {
      while (this.t >= this.nextAt && this.shown < this.target) {
        const left = this.target - this.shown, timeLeft = Math.max(0.5, this.length - this.nextAt);
        if (this.rng() < MEDIUM.mistake) { this.mistakes++; out.push({ type: 'mistake' }); }
        else {
          const per = this.target / this.length * between(this.rng, MEDIUM.gapMin, MEDIUM.gapMax) * between(this.rng, 0.7, 1.5);
          const amount = Math.max(1, Math.min(left, Math.round(Math.max(per, left / (timeLeft / MEDIUM.gapMax)))));
          this.shown += amount; out.push({ type: 'score', amount });
        }
        this.nextAt += between(this.rng, MEDIUM.gapMin, MEDIUM.gapMax);
      }
    } else {
      // 점수가 아닌 활동: 진행률만 (결과는 끝에 한 번)
      this.shown = Math.min(1, this.t / this.length);
    }
    return out;
  }
  /** 진행 중 한 줄 (HUD) */
  progressText() {
    switch (this.kind) {
      case 'score': return `${this.shown.toLocaleString('ko-KR')}점`;
      case 'rank': return `살아남는 중 · ${this.kills > 0 && this.shown > 0.5 ? `${Math.ceil(this.kills * this.shown)}명 쓰러뜨림` : '수풀 탐색'}`;
      case 'goals': return `패스 · 슛 시도 중`;
      case 'wave': return `${Math.max(1, Math.ceil(this.target * this.shown))}웨이브 버티는 중`;
      case 'floors': return `${Math.round(this.target * this.shown)}층 오르는 중`;
      case 'race': return `${Math.min(3, 1 + Math.floor(this.shown * 3))}/3 랩`;
      case 'build': return `부품 ${Math.round(this.target * this.shown)}개 옮김`;
      case 'casino': return `${Math.max(1, Math.round(this.spins * this.shown))}번째 판 (가상 칩)`;
      default: return '';
    }
  }
  /** 판 끝: 정해 둔 결과 (유저 결과와 비교할 값 포함). 한 번 끝나면 같은 값 */
  final() {
    if (!this.result) {
      this.done = true;
      const k = this.kind, v = this.target;
      const text = k === 'score' ? `${v.toLocaleString('ko-KR')}점`
        : k === 'rank' ? `${v}위${this.kills ? ` · ${this.kills}명 쓰러뜨림` : ''}`
        : k === 'goals' ? `${v}골`
        : k === 'wave' ? `${v}웨이브 · ${this.kills}마리`
        : k === 'floors' ? `${v}층`
        : k === 'race' ? `${v}위 (1위와 ${this.gapSec}초 차)`
        : k === 'build' ? `부품 ${v}개`
        : `${this.spins}판 · 가상 칩 ${v >= 0 ? '+' : ''}${v}`;
      this.shown = k === 'score' ? v : 1;
      this.result = { kind: k, value: v, text, mistakes: this.mistakes };
    }
    return this.result;
  }
  /** 점수 게임 결과 비교 문구 (유저 점수 기준). 점수가 아니면 null */
  verdict(userScore) {
    if (this.kind !== 'score' || !Number.isFinite(userScore)) return null;
    const v = this.final().value;
    return userScore > v ? '내가 이겼어요' : userScore < v ? `${this.name} 님이 이겼어요` : '비겼어요';
  }
  /** 결과 화면에 덧붙일 줄 [이름표, 값] (유저 점수 · 보상과 별개) */
  resultRow(userScore) {
    const f = this.final(), verdict = this.verdict(userScore);
    return [`🤝 ${this.name} (같이 한 주민)`, verdict ? `${f.text} · ${verdict}` : f.text];
  }
}
