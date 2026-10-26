export interface LoopCallbacks {
  /** Called zero or more times per frame with a constant dt (physics, gameplay). */
  fixedUpdate(dt: number): void;
  /**
   * Called once per frame. `alpha` (0..1) is how far we are between the last
   * and the next fixed step, for render interpolation.
   */
  update(frameDt: number, alpha: number): void;
  render(): void;
}

/**
 * Fixed-timestep loop with an accumulator (deterministic physics, decoupled
 * from the display refresh rate — 60/120/144 Hz monitors behave the same).
 */
export class GameLoop {
  private accumulator = 0;
  private lastTime = 0;
  private rafId = 0;
  private running = false;

  /** Upper bound on steps per frame, avoids the "spiral of death" after a stall. */
  private readonly maxSubSteps = 5;

  /**
   * 탭이 가려져도(requestAnimationFrame 멈춤) 물리 · 게임은 계속 (그리기만 쉼): 멀티 레이스 — 내 차 · 방장이 모는 AI 차가
   * 서버에 위치를 계속 보내야 다른 사람 화면에서 멈춘 차가 되지 않는다. 가려진 동안은 워커 박자(core/tick.worker)로.
   */
  keepAliveHidden = false;
  private worker: Worker | null = null;

  constructor(
    private readonly callbacks: LoopCallbacks,
    readonly fixedDt = 1 / 60,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
      this.onVisibility();
    }
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.stopWorker();
  }

  private readonly onVisibility = (): void => {
    if (this.running && this.keepAliveHidden && document.hidden) this.startWorker();
    else this.stopWorker();
  };

  private startWorker(): void {
    if (this.worker || typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./tick.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = () => this.step(performance.now(), false);
    } catch {
      this.worker = null; // 워커를 못 만들면 예전처럼 (가려진 동안 멈춤)
    }
  }

  private stopWorker(): void {
    if (!this.worker) return;
    this.worker.postMessage('stop');
    this.worker.terminate();
    this.worker = null;
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);
    this.step(now, true);
  };

  /** 한 박자: 고정 스텝들 → update → (보일 때만) render. */
  private step(now: number, draw: boolean): void {
    if (!this.running) return;
    // Clamp large gaps (tab switch, breakpoint) so the sim doesn't jump.
    const frameDt = Math.min((now - this.lastTime) / 1000, 0.25);
    this.lastTime = now;

    this.accumulator += frameDt;
    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSubSteps) {
      this.callbacks.fixedUpdate(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === this.maxSubSteps) this.accumulator = 0;

    this.callbacks.update(frameDt, this.accumulator / this.fixedDt);
    if (draw) this.callbacks.render();
  }
}
