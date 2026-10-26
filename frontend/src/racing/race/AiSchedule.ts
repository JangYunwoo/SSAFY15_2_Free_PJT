import { CHASSIS_GROUPS, PIT_GHOST_GROUPS } from '../physics/PhysicsWorld';
import type { RaceManager, Racer } from './RaceManager';

/** 페이스 범위 (AIDriver.paceOverride). */
const PACE: [number, number] = [0.35, 1.1];
/** 출발 직후(첫 바퀴 이 비율까지)는 손실이 몰리는 구간이라 첫 페이스 그대로. */
const LAUNCH = 0.15;
/** 페이스 → 속도 배율 추정의 처음 믿음 (이만큼 초를 첫 페이스로 달린 것처럼) · 최근 이만큼 초에 무게 (코너 · 직선 구간이 바뀌면 따라감). */
const PRIOR_S = 6;
const RECENT_S = 15;
/** 고스트 추월: 시간표보다 늦은 AI 바로 앞(중심선 점 수, 1점 ≈ 2.5 m)에 차가 있으면 / 풀 때 다른 차와 떨어진 거리 (m). */
const GHOST_BEHIND = 10;
const GHOST_CLEAR_M = 6;

/** AI 한 대: 목표 완주 시각 · 첫 페이스 · 속도 배율 재기(지난 거리 · ∫페이스) · 고스트 추월 중. */
type Row = { racer: Racer; target: number; base: number; from: number | null; dist: number; paceInt: number; ghost: boolean };

/**
 * 서버 AI 기록 따라가기: 서버가 정한 AI 완주 시각(빠른 순)을 AI 칸 순서대로 붙이고, 남은 거리를 남은 시간에 달리도록
 * 매 스텝 AIDriver.paceOverride 를 정한다 → 화면 속 AI 가 그 시각에 결승선을 지나 눈으로 본 순위 = 서버가 매기는 순위
 * (랭크전 RP · 경험치). 페이스와 실제 속도의 관계(코너 · 직선 · 차마다 다름)는 달리면서 잰다:
 * 속도 배율 c = 지난 거리 / ∫페이스 dt, 필요한 페이스 = 남은 거리 / 남은 시간 / c.
 * 첫 페이스 = aiLap(이 맵 AI 페이스 1 랩) × 랩 / (목표 - 출발 손실 aiStart).
 */
export class AiSchedule {
  private readonly rows: Row[];

  constructor(
    racers: readonly Racer[],
    times: readonly number[],
    private readonly laps: number,
    aiLap: number | null,
    private readonly start: number,
  ) {
    const ais = racers.filter((r) => r.ai && !r.isPlayer);
    this.rows = ais.slice(0, times.length).map((racer, i) => {
      const target = times[i];
      const base = aiLap ? (aiLap * laps) / Math.max(1, target - start) : racer.ai!.profile.pace;
      racer.officialTime = target; // 순위 · 결과표 = 서버 기록 (몇백 ms 어긋나 들어와도 서버와 같은 순위)
      return { racer, target, base, from: null, dist: 0, paceInt: 0, ghost: false };
    });
  }

  get size(): number {
    return this.rows.length;
  }

  /** 고정 스텝마다 (race.update 뒤). samples = 한 바퀴 중심선 점 수. */
  step(race: RaceManager, samples: number, dt: number): void {
    if (race.state === 'countdown') return;
    const total = this.laps * samples;
    for (const s of this.rows) {
      const ai = s.racer.ai;
      if (!ai) continue;
      if (s.racer.finished) { ai.paceOverride = null; if (s.ghost) this.ghostPass(race, s, false); continue; }
      const p = Math.max(0, s.racer.progress);
      if (p < LAUNCH * samples) { ai.paceOverride = s.base; continue; }
      if (s.from === null) {
        // 출발 구간 끝: 여기서부터 잰다. 처음 믿음 = 첫 페이스로 시간표대로 (남은 거리를 남은 시간에)
        s.from = p;
        const c0 = (total - p) / Math.max(1, s.target - race.time) / s.base;
        s.dist = c0 * s.base * PRIOR_S; s.paceInt = s.base * PRIOR_S;
      } else {
        const keep = Math.exp(-dt / RECENT_S);
        s.dist = s.dist * keep + Math.max(0, p - s.from); s.from = p;
        s.paceInt = s.paceInt * keep + (ai.paceOverride ?? s.base) * dt;
      }
      const c = s.dist / s.paceInt; // 페이스 1 당 초당 중심선 점
      const left = s.target - race.time;
      const need = left <= 0.25 ? Infinity : (total - p) / left / c;
      ai.paceOverride = Math.max(PACE[0], Math.min(PACE[1], need));
      this.ghostPass(race, s, need >= PACE[1]);
    }
  }

  /**
   * 고스트 추월: 시간표에 늦은(최고 페이스로도 모자란) AI 바로 앞에 차(내 차 · 다른 AI)가 있어 막히면 차끼리 부딪히지 않게 해
   * 지나가게 한다 (피트 레인 고스트와 같은 충돌 그룹). 그대로 두면 화면에선 내가 이겼는데 서버 순위는 AI 가 앞선다.
   * 늦지 않거나 앞이 비었고 둘레에 다른 차가 없을 때 다시 부딪히게.
   */
  private ghostPass(race: RaceManager, s: Row, late: boolean): void {
    const ai = s.racer.ai!;
    const blocked = late && !s.racer.finished && race.racers.some((o) => o !== s.racer && !o.finished && o.progress - s.racer.progress > 0 && o.progress - s.racer.progress < GHOST_BEHIND);
    if (!s.ghost && blocked) {
      s.ghost = ai.ghost = true;
      s.racer.vehicle.physics.collider.setCollisionGroups(PIT_GHOST_GROUPS);
    } else if (s.ghost && !blocked) {
      const pos = s.racer.vehicle.position;
      if (race.racers.some((o) => o !== s.racer && o.vehicle.position.distanceTo(pos) < GHOST_CLEAR_M)) return;
      s.ghost = ai.ghost = false;
      s.racer.vehicle.physics.collider.setCollisionGroups(CHASSIS_GROUPS);
    }
  }

  /** AI 마다 목표 · 실제 완주 시각 (점검용). */
  info(): { name: string; target: number; finish: number | null }[] {
    return this.rows.map((s) => ({ name: s.racer.name, target: s.target, finish: s.racer.finished ? s.racer.finishTime : null }));
  }
}
