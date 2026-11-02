// ============================================================
//  💬 주민 혼잣말 · 지나가며 인사 · 주민끼리 짧은 대화 (설계 npc-life-companion 5-6 · 5-7)
//  - 문장은 서버 노트 묶음 (GET /api/v1/npcs/lines, kind mutter · passby) — LLM · 서버 왕복 없이 이 화면에서만 말풍선
//  - 지나가며 인사: 내 캐릭터가 주민 옆 4m 안에 들어오면. E 주민일수록 자주 (I 주민은 끄덕 🙂 이 더 많음) · 같은 주민은 섬 하루 2번까지
//  - 혼잣말: 주민이 지금 하는 행동(계획표 mutter 묶음)을 근처에서 보면 가끔 · 자거나 졸면 💤
//  - 주민끼리: 계획표 행동에 talk 가 있으면(김싸피 ↔ 몽실 사장 심부름) 근처 화면에 미리 쓴 대화를 차례로
//  - 대화 중(멈춤)이거나 대화창이 열린 주민은 조용히
//  - 친밀도 (설계 9장): 내 단계(GET /npcs/bonds · 대화 대답의 bond)를 bond 태그로 → friend 이상이면 {name} 줄로 내 이름을 부름
// ============================================================
export const PASSBY_NEAR = 4;
export const PASSBY_PER_DAY = 2;
export const MUTTER_NEAR = 9;
export const MEET_NEAR = 12;
export const MEET_LINE_SECONDS = 3.4;

// 섬 시각(그 날의 분) → 시간대 태그 (서버 NpcState.time 과 같은 경계)
export function timeTag(minute) {
  const h = Math.floor(minute / 60);
  return h < 5 ? 'night' : h < 7 ? 'dawn' : h < 11 ? 'morning' : h < 14 ? 'noon' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
}

// 조건(when)이 지금 태그에 맞는 문장 중 조건이 가장 구체적인 무리에서 하나 (모르는 태그 조건은 안 맞음)
export function pickLine(lines, tags, rnd = Math.random) {
  const ok = (lines || []).filter((l) => Object.entries(l.when || {}).every(([k, v]) => tags[k] != null && v.includes(tags[k])));
  if (!ok.length) return null;
  const top = Math.max(...ok.map((l) => Object.keys(l.when || {}).length));
  const best = ok.filter((l) => Object.keys(l.when || {}).length === top);
  // 조건 있는 문장만 있으면 매번 같은 말이 되므로 조건 없는 것도 반쯤 섞음
  const plain = ok.filter((l) => !l.when);
  const pool = top > 0 && plain.length && rnd() < 0.5 ? plain : best;
  return pool[Math.floor(rnd() * pool.length) % pool.length].text;
}

// 지나가며 인사 확률 (E 축 -1 ~ +1): E 일수록 자주
export const passbyChance = (ei) => Math.min(0.85, Math.max(0.2, 0.5 + 0.35 * ei));

// 문장 자리표시 {name} → 내 이름. 이름을 모르면(손님) 그런 줄은 빼고 고름
export function fillName(lines, name) {
  return name ? lines : (lines || []).filter((l) => !String(l.text).includes('{name}'));
}

export class NpcMutter {
  // load() → Promise<{ version, npcs }> · say(code, text) 이 화면에서만 말풍선 · rnd 난수
  // bonds() → Promise<{ bonds: { code: stage } }> | null (회원만) · name() → 내 이름 (손님이면 '')
  // speak(code, text): 주민끼리 대화 줄을 소리로도 (4번 작업 6단계 — 화면이 6인방 목소리로 읽음, 없으면 말풍선만)
  // greet(code) → Promise<{ speech }> | null: 서버가 고르는 먼저 말 걸기 (6인방 · 회원, 설계 npc-play-friends 1). null 이면 이 화면의 지나가며 인사
  constructor({ load, say, speak = null, rnd = Math.random, bonds = null, name = () => '', greet = null }) {
    Object.assign(this, { load, say, speak, rnd, loadBonds: bonds, name, greet });
    this.bonds = {};            // code → new · known · friend · close
    this.version = null; this.npcs = null; this.loading = false;
    this.clock = 0;
    this.near = new Map();      // code → 지난번에 4m 안이었나
    this.greeted = new Map();   // "섬 날짜:code" → 인사 수
    this.nextMutter = new Map(); // code → 다음 혼잣말 가능 시각
    this.muttered = new Set();  // "날짜:code:시작" 한 행동에 혼잣말 한 번
    this.meets = new Set();     // 본 주민끼리 대화 "날짜:시작"
    this.queue = [];            // [{ at, code, text }]
  }

  // 계획표와 같이 오는 묶음 버전이 바뀌면 다시 받음
  // 계획표를 받을 때마다(섬 하루 한 번) 내 친밀도 단계도 다시 받음
  setVersion(v) {
    this.refreshBonds();
    if (!v || v === this.version || this.loading) return;
    this.loading = true;
    this.load().then((r) => { this.npcs = r?.npcs || null; this.version = r?.version || v; }, () => {}).finally(() => { this.loading = false; });
  }

  refreshBonds() {
    const p = this.loadBonds?.();
    if (p) p.then((r) => { if (r?.bonds) this.bonds = { ...r.bonds }; }, () => {});
  }

  // 대화 대답에 온 단계 (말을 걸 때마다 바뀔 수 있음)
  setBond(code, stage) {
    if (code && stage) this.bonds[code] = stage;
  }

  // me: { x, z } 내 캐릭터 · npcs: [{ code, x, z, pose, busy }] (pose: npcLife 자리 { entry, day, minute, moving }) · busy: 대화 중 · 멈춤
  update(dt, me, npcs) {
    this.clock += dt;
    while (this.queue.length && this.queue[0].at <= this.clock) {
      const q = this.queue.shift();
      this.say(q.code, q.text);
      if (q.meet) this.speak?.(q.code, q.text);
    }
    if (!me || !this.npcs) return;
    for (const n of npcs) {
      const d = Math.hypot(me.x - n.x, me.z - n.z);
      const was = this.near.get(n.code) || false, near = d < PASSBY_NEAR;
      this.near.set(n.code, near);
      const e = n.pose?.entry, data = this.npcs[n.code];
      if (n.busy || !data) continue;
      const tags = { time: timeTag(n.pose?.minute ?? 12 * 60), doing: e?.doing, slot: e?.slot, bond: this.bonds[n.code] || 'new' };
      // 주민끼리 대화 (5-7): 두 주민 계획표에 같은 talk 가 있으므로 (날짜, 시작) 으로 한 번만 띄움
      if (e?.talk && e.meet && d < MEET_NEAR && !n.pose.moving) {
        const key = `${n.pose.day}:${e.start}`;
        if (!this.meets.has(key)) {
          this.meets.add(key);
          e.talk.forEach(([code, text], i) => this.queue.push({ at: this.clock + i * MEET_LINE_SECONDS, code, text, meet: true }));
          this.nextMutter.set(n.code, this.clock + 30);
          continue;
        }
      }
      // 지나가며 인사 (5-6): 4m 안에 막 들어왔을 때
      if (near && !was && !(e?.doing === 'sleep')) {
        // 6인방 · 회원: 서버가 호감 단계 · 기억에 맞춰 고른 말 (시간 제한은 서버, 빈 대사면 조용히)
        const asked = this.greet?.(n.code);
        if (asked) {
          this.nextMutter.set(n.code, this.clock + 20);
          asked.then((r) => { if (r?.speech) this.say(n.code, r.speech); }, () => {});
          continue;
        }
        const key = `${n.pose?.day ?? 0}:${n.code}`, count = this.greeted.get(key) || 0;
        if (count < PASSBY_PER_DAY && this.rnd() < passbyChance(data.ei ?? 0)) {
          this.greeted.set(key, count + 1);
          const nod = (data.ei ?? 0) < 0 && this.rnd() < -(data.ei ?? 0); // I 주민은 고개만 끄덕
          const name = this.name() || '';
          const text = nod ? '🙂' : pickLine(fillName(data.passby, name), tags, this.rnd)?.replaceAll('{name}', name);
          if (text) { this.say(n.code, text); this.nextMutter.set(n.code, this.clock + 20); continue; }
        }
      }
      // 혼잣말 · 💤 (5-6): 행동 하나에 한 번, 근처에서 서 있을 때
      if (e && d < MUTTER_NEAR && !n.pose.moving && this.clock >= (this.nextMutter.get(n.code) || 0)) {
        const key = `${n.pose.day}:${n.code}:${e.start}`;
        const sleepy = e.anim === 'sleep' || e.anim === 'doze';
        if (this.muttered.has(key) && !sleepy) continue;
        this.nextMutter.set(n.code, this.clock + 25 + this.rnd() * 30);
        const text = this.muttered.has(key) ? '💤' : e.mutter ? pickLine(data.mutter?.[e.mutter], tags, this.rnd) : sleepy ? '💤' : null;
        this.muttered.add(key);
        if (text) this.say(n.code, text);
      }
    }
  }
}
