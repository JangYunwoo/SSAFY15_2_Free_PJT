/**
 * 실버 티어 드리프트 부스트 (카트라이더식, 정해진 동작 재생이 아님).
 *
 * 사이드 브레이크가 뒷바퀴 그립을 낮추면(`handbrakeGripFactor`) 차가 물리로 자연스럽게 미끄러진다.
 * 미끄러지는 동안(차 진행 방향과 차 머리 방향의 각도가 충분히 클 때) 게이지가 찬다.
 * 게이지가 다 찬 채로 사이드 브레이크를 놓으면 부스트: 잠깐 앞으로 미는 힘(가속도)을 더한다.
 */
export interface DriftBoostConfig {
  /** 미끄러짐으로 보는 최소 각도 (rad). */
  minSlip: number;
  /** 게이지가 차는 최소 속도 (m/s). */
  minSpeed: number;
  /** 각도 minSlip 에서 게이지가 다 차는 데 걸리는 시간 (s) — 각도가 크면 더 빨리. */
  fillTime: number;
  /** 부스트 시간 (s) · 앞으로 미는 가속도 (m/s²). */
  boostTime: number;
  boostAccel: number;
}

export const DRIFT_BOOST: DriftBoostConfig = { minSlip: 0.14, minSpeed: 8, fillTime: 1.6, boostTime: 1.1, boostAccel: 5 };

export class DriftBoost {
  /** 0..1 */
  gauge = 0;
  /** 남은 부스트 시간 (s). */
  boostLeft = 0;
  /** 이번 스텝에 미끄러지는 중이었나 (HUD). */
  drifting = false;
  private wasHandbrake = false;
  readonly config: DriftBoostConfig;

  constructor(config: DriftBoostConfig = DRIFT_BOOST) {
    this.config = config;
  }

  /**
   * 한 물리 스텝. `slip` = 진행 방향과 머리 방향 사이 각 (rad, 절댓값), `speed` m/s, `handbrake` 0..1.
   * 돌려주는 값: 이번 스텝에 앞으로 더할 가속도 (m/s²).
   */
  update(dt: number, slip: number, speed: number, handbrake: number): number {
    const c = this.config;
    const held = handbrake > 0.5;
    this.drifting = held && speed > c.minSpeed && slip > c.minSlip;
    if (this.drifting) this.gauge = Math.min(1, this.gauge + (dt / c.fillTime) * Math.min(slip / c.minSlip, 2.5));
    if (this.wasHandbrake && !held && this.gauge >= 1) {
      this.gauge = 0;
      this.boostLeft = c.boostTime;
    }
    this.wasHandbrake = held;
    if (this.boostLeft <= 0) return 0;
    this.boostLeft = Math.max(0, this.boostLeft - dt);
    return c.boostAccel;
  }

  get boosting(): boolean {
    return this.boostLeft > 0;
  }

  reset(): void {
    this.gauge = 0;
    this.boostLeft = 0;
    this.drifting = false;
    this.wasHandbrake = false;
  }
}
