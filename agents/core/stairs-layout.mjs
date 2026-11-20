// Shared with the browser. Only the public room seed determines the visible staircase.
export function stairsRandom(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function stairLayout(rand, { limit = 5, top = 63 } = {}) {
  const stairs = [{ x: 0, y: 0, dir: 0 }];
  let dir = rand() < .5 ? 1 : -1, run = 0, runLen = 1 + ((rand() * 3) | 0);
  for (let i = 1; i <= top; i++) {
    const prev = stairs[i - 1];
    if (run >= runLen || Math.abs(prev.x + dir) > limit) { dir = -dir; run = 0; runLen = 1 + ((rand() * 5) | 0); }
    run++;
    stairs.push({ x: prev.x + dir, y: i * .5, dir });
  }
  return stairs;
}

/** First step direction is the only valid direction for the opening climb. */
export function initialStairDirection(stairs) {
  return stairs?.[1]?.dir === -1 ? -1 : 1;
}

export const STAIRS_INPUT = Object.freeze({ minReactionMs: 300, maxReactionMs: 650, maxPerSecond: 4, slipChance: .06, slipMs: 500, acknowledgementMs: 1000, retries: 3 });
export class StairsInput {
  /** speed: 오르는 속도 배수 (시연 고정 낚시 주민 나현 = 2). 반응 시간을 나누고 초당 상한을 곱한다 (서버 상한 maxStepsPerSecond 12 안). */
  constructor({ now = Date.now, random = Math.random, speed = 1 } = {}) { Object.assign(this, { now, random }); this.speed = speed > 0 ? speed : 1; this.seq = 0; this.next = now() + STAIRS_INPUT.minReactionMs / this.speed; this.lastFloor = null; }
  observe(room) {
    const me = room?.players?.find(p => p.id === room.you), race = room?.race?.[me?.team];
    if (!me || !race || room.phase !== 'playing' || me.bot || me.left || !me.connected || race.done || race.leg !== me.leg || race.baton > 0 || !Number.isInteger(room.seed)) return null;
    // Wait for the authoritative floor acknowledgement before issuing another step.
    if (race.floor === this.lastFloor) {
      if(this.now()<this.retryAt)return null;
      if(this.retries>=STAIRS_INPUT.retries){this.failed=true;return null;}
      this.retries++;this.retryAt=this.now()+STAIRS_INPUT.acknowledgementMs;
      return {t:'step',seq:this.seq}; // Same sequence: the server deduplicates a lost acknowledgement.
    }
    if(this.now() < this.next)return null;
    if (this.seed !== room.seed) { this.seed = room.seed; this.layout = stairLayout(stairsRandom(room.seed), { limit: 3 }); this.facing = this.layout[race.floor + 1]?.dir; }
    const direction = this.layout[race.floor + 1]?.dir;
    if (!direction) return null;
    const delay = Math.max(1000 / (STAIRS_INPUT.maxPerSecond * this.speed), (STAIRS_INPUT.minReactionMs + this.random() * (STAIRS_INPUT.maxReactionMs - STAIRS_INPUT.minReactionMs)) / this.speed);
    this.next = this.now() + delay;
    if (this.facing !== direction) { this.facing = direction; return null; }
    if (this.random() < STAIRS_INPUT.slipChance) { this.next += STAIRS_INPUT.slipMs / this.speed; return null; }
    this.lastFloor = race.floor;
    this.retries=0;this.retryAt=this.now()+STAIRS_INPUT.acknowledgementMs;
    return { t: 'step', seq: ++this.seq };
  }
}
