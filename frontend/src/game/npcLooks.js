// ============================================================
//  🎨 내 화면에서만 주민 꾸미기 (설계 npc-life-companion 14-3)
//  - 주민마다 몸(내 그린 탈것 중 앞모습 캐릭터) · 별명을 고른다. 내 화면에서만 보이고 섬에 알리지 않는다
//  - 회원: 서버(GET /npcs/looks · PUT/DELETE /npcs/{code}/look, 다른 기기에서도 같음) · 손님: 이 탭 메모리 (별명만, 새로고침하면 처음부터)
//    손님은 그린 탈것을 서버에 저장하지 못하니 몸은 회원만 — creations.js 와 같은 원칙 (브라우저 저장소에 안 둠)
//  - 별명은 화면 글자만: 이름표 · 대화창 제목 · 주민 수첩 · 말 걸기 안내. 주민 대사 · 노트 · 목소리 · LLM 은 원래 이름
//  - 처음 별명을 붙이면 주민이 대화창에서 한 번 반응 (서버 노트 button.nickname, 미리 만든 목소리 없음 → 브라우저 목소리)
//  여기는 three 없이 도는 부분만 (tests/npcLooks.test.js) — 몸 그림은 npcLookBody.js
// ============================================================

export const NICK_MAX = 12; // 서버 NpcLooks.NICK_MAX 와 같음

// "콩이 (김싸피)" — 별명이 없으면 원래 이름 그대로
export const lookName = (name, nick) => (nick ? `${nick} (${name})` : name);

// 별명 다듬기 (서버와 같은 규칙, 세계관 말 검사는 서버만): → { nick: string | null, error: string }
export function cleanNick(raw) {
  const nick = String(raw ?? '').trim();
  if (!nick) return { nick: null, error: '' };
  if ([...nick].length > NICK_MAX) return { nick: null, error: `별명은 ${NICK_MAX}자까지예요.` };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029{}]/.test(nick)) return { nick: null, error: '별명에 쓸 수 없는 글자가 있어요.' };
  return { nick, error: '' };
}

// 저장 문서가 앞모습 캐릭터인지 (바퀴 없이 몸이 탈것 — drawing3d chassis.frontLayout · 서버 NpcLooks.character)
export const isCharacterMesh = (mesh) => mesh?.version === 2 && mesh.kind === 'inflate' && mesh.view === 'front';

// 몸 그림 캐시 열쇠 (탈것 꾸미기가 바뀌면 revision 이 바뀌어 다시 받음). 몸이 없으면 null
export const bodyKey = (look) => (look?.vehicleId ? `${look.vehicleId}:${look.vehicleRevision ?? 0}` : null);

// 저장 실패 → 안내 한 줄
export const LOOK_ERROR = {
  INVALID_NPC_NICKNAME: '그 별명은 쓸 수 없어요.',
  NPC_LOOK_NOT_CHARACTER: '앞모습으로 그린 캐릭터 탈것만 주민 몸으로 쓸 수 있어요.',
  DRAWN_VEHICLE_NOT_FOUND: '탈것을 찾을 수 없어요. 지워졌을 수 있어요.',
  NPC_NOT_FOUND: '그런 주민은 없어요.',
  AUTH_REQUIRED: '로그인이 풀렸어요. 다시 로그인해 주세요.',
};
export const lookError = (e) => (e?.code === 'INVALID_NPC_NICKNAME' && e.message) || LOOK_ERROR[e?.code] || '저장하지 못했어요. 잠시 뒤 다시 해 주세요.';

// 손님 별명 반응 (서버 노트를 못 받으니 공통 한 줄)
export const GUEST_REACTION = (nick) => ({ speech: `‘${nick}’, 나를 그렇게 불러 줄 거야? 좋아!`, emotion: 'happy' });

// 내 꾸밈 장부: code → { code, vehicleId, vehicleRevision, nickname }
//  api: { looks(), saveLook(code, body), resetLook(code) } · member(): 회원으로 로그인했나
export class LookBook {
  constructor({ api, member }) {
    this.api = api; this.member = member;
    this.map = new Map();
    this.named = new Set(); // 손님: 이번 탭에서 별명 반응을 한 주민
    this.epoch = 0; // 계정이 바뀌면 늦게 온 대답을 버림
  }

  get(code) { return this.map.get(code) || null; }
  nick(code) { return this.map.get(code)?.nickname || null; }

  // 회원이면 서버에서 다시 받음 (손님은 이번 탭 것 그대로). 바뀐 code 목록을 돌려줌
  async refresh() {
    if (!this.member()) return [];
    const epoch = this.epoch;
    const r = await this.api.looks();
    if (epoch !== this.epoch) return [];
    const before = new Map(this.map);
    this.map = new Map((r?.looks || []).map((l) => [l.code, { code: l.code, vehicleId: l.vehicleId || null, vehicleRevision: l.vehicleRevision ?? null, nickname: l.nickname || null }]));
    return [...new Set([...before.keys(), ...this.map.keys()])];
  }

  // 저장 → { look, reaction }. 실패하면 throw (서버 오류 code 그대로)
  async save(code, { vehicleId = null, nickname = null } = {}) {
    const { nick, error } = cleanNick(nickname);
    if (error) throw Object.assign(new Error(error), { code: 'INVALID_NPC_NICKNAME' });
    const epoch = this.epoch;
    if (!this.member()) {
      const look = { code, vehicleId: null, vehicleRevision: null, nickname: nick };
      const reaction = nick && !this.named.has(code) ? GUEST_REACTION(nick) : null;
      if (nick) this.named.add(code);
      this.put(look);
      return { look, reaction };
    }
    const r = await this.api.saveLook(code, { vehicleId: vehicleId || null, nickname: nick });
    if (epoch !== this.epoch) return { look: null, reaction: null };
    const look = { code, vehicleId: r?.look?.vehicleId || null, vehicleRevision: r?.look?.vehicleRevision ?? null, nickname: r?.look?.nickname || null };
    this.put(look);
    return { look, reaction: r?.reaction || null };
  }

  // [원래대로]
  async reset(code) {
    if (this.member()) await this.api.resetLook(code);
    this.map.delete(code);
  }

  put(look) {
    if (look.vehicleId || look.nickname) this.map.set(look.code, look);
    else this.map.delete(look.code);
  }

  // 계정이 바뀜 · 로그아웃: 이전 사람 꾸밈을 지움. 지운 code 목록
  clear() {
    this.epoch++;
    const codes = [...this.map.keys()];
    this.map.clear(); this.named.clear();
    return codes;
  }
}
