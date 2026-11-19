// 발표 시연: 지금 나와 같이 다니는 주민 한 명 (공통 동행 상태).
// 게임 · 낚시 · 배 · 차 · 옷가게 연출이 모두 이것 하나를 읽는다 — 이름 · 외형은 늘 지금 동행에서 가져오고 고정 문자열을 쓰지 않는다.
// 서버 스위치(GET /api/v1/demo/features → companion)가 꺼져 있으면 아무것도 하지 않는다. 상태는 이 화면 메모리에만 있다.
//
// 동행 대상은 둘 중 하나:
//  - agent: 더블클릭 · 이름 호출로 대화를 연 AI 주민 (서버 에이전트, agentConversation.js 세션)
//  - npc:   대화창을 연 지도 주민 (김싸피 등, 서버가 연 follow 동행 · npcWalker)
// 활동이 바뀌어도(게임 · 실내 · 차) 동행 대상은 그대로다. 끝나는 것은 끝인사 · [그래, 가 봐] · 다른 주민으로 바꿈 · 접속 끊김뿐.

/** 서버 시연 스위치. 못 읽으면 꺼진 것으로 본다 (예전 동작). */
export async function loadDemoFeatures(call) {
  try {
    const r = await call('GET', '/demo/features');
    return { companion: r?.companion === true };
  } catch {
    return { companion: false };
  }
}

/** 동행 활동 이름 (보행 / 게임 / 낚시 / 배 / 자동차 / 옷가게) */
export const ACTIVITIES = ['walk', 'game', 'fishing', 'boat', 'car', 'shop'];

export class CompanionDemo {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.enabled = false;
    this.state = null; // { kind, id, name, publicId, code, session, version, activity, space, car, look }
    this.version = 0;
    this.listeners = new Set();
    this.cleanups = new Set();
  }
  /** 스위치 켜기 · 끄기. 끄면 지금 동행 표시와 시연용 분신 · 차 · 타이머(cleanups)를 모두 정리한다. */
  setEnabled(on) {
    const next = on === true;
    if (next === this.enabled) return;
    this.enabled = next;
    if (!next) { this.clear('disabled'); this.runCleanups(); }
    this.emit();
  }
  /** 시연용으로 만든 것(분신 · 가상 참가자 · 차 · 타이머)을 끌 때 같이 치우도록 등록. 돌려준 함수로 등록 해제. */
  onDisable(fn) { this.cleanups.add(fn); return () => this.cleanups.delete(fn); }
  runCleanups() { for (const fn of [...this.cleanups]) { try { fn(); } catch { /* 하나가 실패해도 나머지는 정리 */ } } }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of [...this.listeners]) { try { fn(this.current()); } catch { /* 연출 하나가 실패해도 동행은 계속 */ } } }
  /** 지금 동행 (스위치가 꺼져 있으면 null). 돌려준 객체는 복사본이다. */
  current() { return this.enabled && this.state ? { ...this.state } : null; }
  /** 같은 대상이면 이름 · 외형만 갱신하고 버전은 그대로, 다른 대상이면 새 버전 (늦게 온 이전 활동 결과를 버리는 기준). */
  set(next) {
    if (!next?.id || !next.kind) return this.clear('invalid');
    const same = this.state && this.state.kind === next.kind && this.state.id === next.id;
    if (!same) this.version++;
    this.state = {
      activity: 'walk', space: 'world', car: null, look: null,
      ...(same ? this.state : {}),
      ...next,
      version: this.version,
      since: same ? this.state.since : this.now(),
    };
    this.emit();
    return this.state;
  }
  /** AI 주민 대화 세션 → 동행. 세션이 없으면(끝인사 · 다른 사람이 데려감 · 끊김) 그 주민 동행을 끝낸다. */
  fromAgentConversation(s) {
    if (s?.sessionId && !s.pending && s.playerId) {
      return this.set({ kind: 'agent', id: s.playerId, name: s.name || null, publicId: s.publicId || null, session: s.sessionId });
    }
    if (!s && this.state?.kind === 'agent') this.clear('ended');
    return this.state;
  }
  /** 지도 주민 동행 시작 (서버가 연 follow, 내가 owner) · 끝 */
  fromNpc(code, name, on) {
    if (on) return this.set({ kind: 'npc', id: `npc:${code}`, code, name: name || code, publicId: null, session: null });
    if (this.state?.kind === 'npc' && this.state.code === code) this.clear('ended');
    return this.state;
  }
  /** 활동 · 공간이 바뀜 (동행 대상은 그대로) */
  activity(activity, space = this.state?.space ?? 'world') {
    if (!this.state || !ACTIVITIES.includes(activity)) return this.state;
    if (this.state.activity === activity && this.state.space === space) return this.state;
    this.state = { ...this.state, activity, space };
    this.emit();
    return this.state;
  }
  /** 이 동행에만 붙는 값 (선택한 제작 차량 · 옷가게에서 고른 옷 등). 동행이 바뀌면 같이 사라진다. */
  patch(fields, version = this.version) {
    if (!this.state || version !== this.state.version) return false; // 늦게 온 결과: 다른 동행에 붙이지 않는다
    this.state = { ...this.state, ...fields };
    this.emit();
    return true;
  }
  /** 지금도 같은 동행인가 (비동기 작업이 끝난 뒤 확인) */
  same(version) { return !!this.state && this.enabled && this.state.version === version; }
  clear(why = 'ended') {
    if (!this.state) return null;
    this.version++;
    this.state = null;
    this.lastEnd = why;
    this.emit();
    return null;
  }
}
