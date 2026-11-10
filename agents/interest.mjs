// 관심 변화 (로드맵 7단계): 특정 활동에 빠졌다가 질리는 사람다운 흐름.
//   잘 되면 조금 더 하고 싶어지고(빠짐), 같은 걸 연달아 오래 하면 질리고(질림), 시간이 지나면 원래대로 돌아온다.
//   행동 선택기 가중치에 곱한다 (0.4 ~ 1.6).

const HALF_LIFE_MS = 6 * 60 * 60_000; // 6시간이면 관심 변화의 반이 원래대로
const MIN = 0.4, MAX = 1.6;

export class Interest {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.level = new Map(); // activity → { v, at }  v: -1(질림) ~ +1(빠짐)
    this.streak = { activity: null, n: 0 };
  }

  value(activity) {
    const x = this.level.get(activity);
    if (!x) return 0;
    const decay = Math.pow(0.5, (this.now() - x.at) / HALF_LIFE_MS);
    return x.v * decay;
  }

  set(activity, v) { this.level.set(activity, { v: Math.max(-1, Math.min(1, v)), at: this.now() }); }

  /** 한 번 끝날 때마다: 성공은 +0.15, 실패는 −0.1, 연달아 3번째부터 한 번마다 −0.25 (질림) */
  record(activity, ok) {
    this.streak = this.streak.activity === activity ? { activity, n: this.streak.n + 1 } : { activity, n: 1 };
    let v = this.value(activity) + (ok ? 0.15 : -0.1);
    if (this.streak.n >= 3) v -= 0.25 * (this.streak.n - 2);
    this.set(activity, v);
  }

  multiplier(activity) {
    const v = this.value(activity);
    return Math.max(MIN, Math.min(MAX, 1 + 0.6 * v));
  }

  export() {
    return Object.fromEntries([...this.level].map(([k, x]) => [k, { v: +this.value(k).toFixed(3), at: this.now() }]).filter(([, x]) => Math.abs(x.v) > 0.01));
  }

  import(saved = {}) {
    for (const [k, x] of Object.entries(saved ?? {})) if (Number.isFinite(x?.v)) this.set(k, x.v);
  }
}
