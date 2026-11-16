// 에이전트마다 자기 성격·관계·기억으로 한 마디씩 따로 판단한 뒤, 사람처럼 간격을 두고 보낸다.
// 사람이 말을 끼우면 남은 대본은 즉시 버린다.
import { randomUUID } from 'node:crypto';

const MIN_GAP_MS = 2200;
const MAX_GAP_MS = 5200;
/** 대화 시각이 지났는데 상대가 없을 때, 섬 전체(공유 Dialogues)에서 다음 검사까지 기다리는 시간 */
export const NO_PAIR_RETRY_MS = 500; // 0.5초 · 1초 로컬 비교: CPU · 할당은 둘 다 측정 바닥, 시작 지연은 0.5초가 절반

const persona = (card) => ({
  summary: card.summary, speech: card.speech, risk: card.risk,
  saving: card.saving, likes: card.likes, wish: card.wish,
});

async function independentScript(firstName, first, secondName, second, correlationId) {
  if (!first.compose || !second.compose) return null;
  const a1 = await first.compose('', secondName, { correlationId, turn: 1 });
  if (!a1) return null;
  const b1 = await second.compose(a1, firstName, { correlationId, turn: 2 });
  if (!b1) return null;
  const a2 = await first.compose(b1, secondName, { correlationId, turn: 3 });
  if (!a2) return null;
  return [{ who: 'self', text: a1 }, { who: 'partner', text: b1 }, { who: 'self', text: a2 }];
}

/** 옛 실행기 구성 호환. 새 실행기는 independentScript만 쓴다. */
async function legacyScript(first, second) {
  const response = await first.api('POST', '/api/v1/agent/dialogue', {
    self: persona(first.card), partner: persona(second.card),
    recent: [...first.recent(), ...second.recent()].slice(-8),
  }).catch(() => null);
  const script = Array.isArray(response?.json?.script) ? response.json.script : [];
  return response?.ok && script.length === 3 ? script : null;
}

export class Dialogues {
  constructor({ rng = Math.random, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => Date.now(), log = () => {}, news = null,
    retryMs = NO_PAIR_RETRY_MS, templateMode = false } = {}) {
    Object.assign(this, { rng, sleep, now, log, news, retryMs, templateMode });
    this.rotation = 0;
    this.members = new Map();
    this.active = false;
    this.epoch = 0;
    // 못 찾은 뒤 재검사 제한: retryAt 전에는 opener(지난 검사에서 첫 번째로 가능했던 시민)만 다시 본다.
    // 시간만 기억하고 누가 가능한지는 기억하지 않는다 — 시작할 때는 늘 그 순간 다시 검사한다.
    this.retryAt = 0;
    this.opener = null;
    this.nextAt = now() + this.interval();
  }

  interval() { return this.templateMode ? 35_000 + this.rng() * 40_000 : (12 + this.rng() * 18) * 60_000; }

  register(name, member) {
    this.members.set(name, member);
    this.retryAt = 0; // 새로 등록된 시민(교대 재등록 포함)은 다음 tick 에 바로 본다. 재접속은 available 만 바뀌므로 재검사 간격 뒤에 반영된다
  }

  interrupt(messageId = null) {
    if(this.templateMode && messageId && this.lastHumanMessage===messageId)return;
    this.lastHumanMessage=messageId;
    if (this.active) this.log('사람이 끼어들어 에이전트 대본 중단');
    this.epoch++;
    this.active = false;
    this.nextAt = this.now() + this.interval();
  }

  /**
   * 대화를 열 수 있는 사람 목록 (등록 순서). 첫 번째 가능한 사람이 name 이 아니면 바로 null —
   * 예전처럼 전원 목록을 만든 뒤 ready[0] 을 보던 것과 판정 · 고르는 상대가 같다 (available 은 읽기만 한다).
   * 시민마다 0.1초마다 부르므로, 차례가 아닌 시민은 앞쪽 몇 명만 보고 끝난다.
   * first: 첫 번째 가능한 시민 (없으면 null)
   */
  readyFor(name) {
    if(this.templateMode)return this.templateReadyFor(name);
    let ready = null;
    for (const key of this.members.keys()) { // entries() 는 사람마다 [이름, 멤버] 배열을 새로 만든다
      const member = this.members.get(key);
      if (!member.available()) continue;
      if (ready) ready.push([key, member]);
      else if (key !== name) return { first: key, ready: null };
      else ready = [[key, member]];
    }
    return { first: ready ? name : null, ready: ready && ready.length >= 2 ? ready : null };
  }

  templateReadyFor(name) {
    const members=[...this.members].filter(([,m])=>m.available());
    for(let n=0;n<members.length;n++){
      const at=(this.rotation+n)%members.length,first=members[at],a=first[1].position?.();
      if(!a || !Number.isFinite(a.x) || !Number.isFinite(a.z))continue;
      const near=members.filter(([key,m])=>{
        const b=m.position?.();return key!==first[0] && b && Number.isFinite(b.x) && Number.isFinite(b.z)
          && a.place===b.place && Math.hypot(a.x-b.x,a.z-b.z)<=18;
      });
      if(near.length)return {first:first[0],ready:first[0]===name?[first,...near]:null};
    }
    return {first:members[0]?.[0]??null,ready:null};
  }

  async tick(name) {
    if (this.active || this.now() < this.nextAt) return false;
    const now = this.now();
    if (now < this.retryAt && name !== this.opener) return false;
    const { first: firstReady, ready } = this.readyFor(name);
    if (!ready) {
      // 상대가 없거나(첫 번째 가능한 시민만 있음 · 아무도 없음) 내 차례가 아니다.
      // 차례인 시민(opener)은 바로 다시 볼 수 있게 두고, 나머지는 retryMs 동안 섬 전체가 검사를 쉰다.
      this.retryAt = now + this.retryMs;
      this.opener = firstReady !== null && firstReady !== name ? firstReady : null;
      return false;
    }
    this.retryAt = 0;
    this.opener = null;
    const [firstName, first] = ready[0];
    const [secondName, second] = ready[1 + Math.floor(this.rng() * (ready.length - 1))];
    this.active = true;
    const epoch = ++this.epoch;
    try {
      const correlationId = randomUUID();
      let script;
      if(this.templateMode){
        const response=await first.api('POST','/api/v1/agent/dialogue/demo-script',{partner:secondName,activity:second.activity?.()??null}).catch(()=>null);
        if(!response?.ok)return false;
        if(response.json?.enabled===false)this.templateMode=false;
        else script=Array.isArray(response.json?.script)?response.json.script:null;
      }
      if(!this.templateMode){
        if(first.claimOpener && !(await first.claimOpener()))return false;
        script=first.compose && second.compose
          ? await independentScript(firstName, first, secondName, second, correlationId)
          : await legacyScript(first, second);
      }
      if (!script || script.length !== 3) return false;
      for (const line of script) {
        if (epoch !== this.epoch || !this.active) return false;
        await this.sleep(MIN_GAP_MS + this.rng() * (MAX_GAP_MS - MIN_GAP_MS));
        if (epoch !== this.epoch || !this.active) return false;
        const member = line.who === 'partner' ? second : first;
        const text = String(line.text || '').trim().slice(0, 60);
        if (!text || !member.available() || this.templateMode && (!first.available() || !second.available())) return false;
        if(this.templateMode){const a=first.position?.(),b=second.position?.();if(!a || !b || a.place!==b.place || Math.hypot(a.x-b.x,a.z-b.z)>18)return false;}
        member.send(text);
        member.remember(text);
      }
      this.log(`${firstName} ↔ ${secondName} AI 대화 3마디`);
      // 8단계: 양쪽이 같은 대화를 기억하고 (관계: 대화), 소식이 있으면 하나 전한다 (본인 일 = 상대가 한 말, 들은 일 = 소문)
      first.afterTalk?.(secondName, script);
      second.afterTalk?.(firstName, script);
      const news = this.templateMode?null:this.news?.share(firstName, secondName);
      if (news && epoch === this.epoch && this.active && first.available()) {
        await this.sleep(MIN_GAP_MS + this.rng() * (MAX_GAP_MS - MIN_GAP_MS));
        first.send(news.line);
        first.remember(news.line);
        second.hear?.(news.memory);
      }
      return true;
    } finally {
      if (epoch === this.epoch) {
        if(this.templateMode)this.rotation++;
        this.active = false;
        this.nextAt = this.now() + this.interval();
      }
    }
  }
}
