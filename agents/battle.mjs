// ============================================================
//  배틀그라운드 상주 (작업지시 3번 "배틀그라운드 상시 매칭 인원" · "실력 성장")
//
//  홍대 놀이터 배틀로얄 앞까지 걸어가서 → 서버 상주 방(공개 빠른 매칭 방)에 실제로 앉는다 (준비 완료).
//  사람이 빠른 매칭을 누르면 상주 방에 먼저 들어오고, 방장(처음 들어온 사람)이 시작을 누르면 시작한다 (서버).
//  경기 중 내 자리는 FPS 워커가 내 숙련도(반응 · 조준 · 사격 리듬)로 움직이고, 끝난 성적으로 서버가 숙련도를 바꾼다.
//  사람 없이 10분이 지나면 서버가 에이전트끼리 가상 경기를 돌리고 방을 비운다 (결과는 GET me 의 finished · simulated).
//  그래도 끝나지 않으면(12분, 사람이 있으면 계속 기다림) 일어나서 다른 콘텐츠로 순환, 경기가 끝나면 나간다.
//  상태(대기 · 매칭 · 경기 중 · 끝 · 다시 대기)는 life.state 로 하트비트에 남아 관리자 화면에 보인다.
// ============================================================

export const BATTLE_SPOT = 'hongdaePark';
const BASE = '/api/v1/survival/battle/agent';
const WAIT_MAX_MS = 12 * 60_000;
const PLAY_MAX_MS = 15 * 60_000;
const POLL_MS = 4000;
const REST_AFTER_FULL_MS = 20 * 60_000;

/** 서버 단계 → 하트비트 상태 (관리자 화면: 대기 · 매칭 · 경기 중 · 끝) */
export function stateOf(phase) {
  return phase === 'waiting' ? 'battle_waiting' : phase === 'countdown' ? 'battle_matching' : phase === 'playing' ? 'battle_playing'
    : phase === 'finished' ? 'battle_finished' : 'battle';
}

export class BattleResident {
  constructor({ card, api, log = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), rng = Math.random }) {
    Object.assign(this, { card, api, log, sleep, now, rng });
    this.blockedUntil = 0;
    this.last = null;
  }

  /** 게임 성향(미니게임)이 있으면 가끔 상주하러 간다. 방이 꽉 찼거나 막 다녀왔으면 쉬었다가 */
  candidate() {
    if (this.now() < this.blockedUntil) return null;
    const game = Number(this.card?.stats?.minigame ?? 40);
    if (game < 30) return null;
    return { id: 'battle', about: '홍대 배틀로얄 상주 방에서 사람이 오면 같이 한 판' };
  }

  /** 상주 한 번: 이동 → 앉기 → (사람이 오면) 경기 → 끝 → 나가기. 돌려주는 값 { ok?, failure?, summary, count } */
  async session(life) {
    const spot = life.grid?.spots?.find((s) => s.id === BATTLE_SPOT);
    if (spot && life.travelAndWait && !(await life.travelAndWait(spot, BATTLE_SPOT, { look: { x: spot.lx, z: spot.lz } })))
      return { ok: false, failure: 'TRAVEL_FAILED', summary: '배틀로얄 놀이터까지 못 감', count: 0 };
    const seat = await this.api('POST', `${BASE}/seat`).catch(() => null);
    if (!seat?.ok) {
      const code = seat?.json?.code ?? (seat ? seat.status : 'network');
      this.blockedUntil = this.now() + REST_AFTER_FULL_MS;
      return { ok: false, failure: code === 'ARENA_FULL' ? 'NOT_AVAILABLE' : 'SERVER_ERROR', summary: `배틀 상주 방에 못 앉음 (${code})`, count: 0 };
    }
    const prevPlace = life.wander?.place;
    if (life.wander) life.wander.place = 'mini:battleroyale'; // 같은 놀이터 사람 화면: 게임장 안에 있음
    let phase = seat.json?.phase ?? 'waiting', result = null;
    let waitUntil = this.now() + WAIT_MAX_MS;
    let playUntil = 0;
    try {
      this.log(`🎯 배틀 상주 방에 앉음 (사람 ${seat.json?.humans ?? 0} · 에이전트 ${seat.json?.agents ?? 1})`);
      for (;;) {
        life.state = stateOf(phase);
        if (phase === 'finished') break;
        if (phase === 'waiting' && this.now() >= waitUntil) { this.log('사람이 안 와서 다른 콘텐츠로'); break; }
        if ((phase === 'countdown' || phase === 'playing') && !playUntil) { playUntil = this.now() + PLAY_MAX_MS; this.log('🎯 사람이 와서 경기 시작'); }
        if (playUntil && this.now() >= playUntil) break;
        if (life.shouldYield?.() && phase === 'waiting') break; // 급한 일 (관리자 지시 · 약속)
        await this.sleep(POLL_MS);
        const me = await this.api('GET', `${BASE}/me`).catch(() => null);
        if (!me || me.status === 204 || !me.ok) { phase = playUntil ? 'finished' : 'gone'; break; } // 사람에게 자리를 비켜 줌 · 방이 사라짐
        phase = me.json?.phase ?? phase;
        if (phase === 'waiting' && Number(me.json?.humans) > 0) waitUntil = this.now() + WAIT_MAX_MS; // 사람이 있으면 방장이 시작할 때까지
        if (phase === 'finished') result = me.json;
      }
    } finally {
      await this.api('POST', `${BASE}/leave`).catch(() => null);
      if (life.wander) life.wander.place = prevPlace === 'mini:battleroyale' ? 'world' : (prevPlace ?? 'world');
      life.state = 'free';
    }
    this.blockedUntil = this.now() + (30 + this.rng() * 60) * 60_000; // 바로 또 가지 않고 다른 콘텐츠로 순환
    if (result || playUntil) {
      const placement = Number(result?.placement) || 0;
      this.last = { played: true, placement, kills: Number(result?.kills) || 0 };
      return { summary: `배틀로얄 ${result?.simulated ? '에이전트끼리 ' : ''}한 판${placement ? ` ${placement}등` : ''} (킬 ${this.last.kills})`, count: 1,
        serverProof: { battle: true, placement, kills: this.last.kills }, worldProof: { place: 'mini:battleroyale' } };
    }
    this.last = { played: false, reason: phase === 'gone' ? 'yielded' : 'no_humans' };
    return { summary: phase === 'gone' ? '사람에게 배틀 자리를 비켜 줌' : '배틀 상주 방에서 기다렸지만 사람이 안 옴', count: 0, skipped: true };
  }
}
