// 같은 실행기 안의 에이전트들이 모집 → 수락 → 같은 장소/미니게임으로 가는 작은 게시판.
// 14단계: 모임은 서버 약속(plans.mjs)으로 남긴다. 후보를 성격 · 관심 · 새로움으로 점수 매겨 고르고,
//   손님은 성격대로 수락 · 거절한다 (거절도 말로). 같은 사람이 같은 걸 2시간 안에 또 제안하지 않는다.
//   겹치는 약속이 있으면(409) 수락하지 않는다. 서버가 안 되면 예전처럼 실행기 안에서만 모인다.
import { GAMES } from './minigame.mjs';

const LINES = {
  en: { recruit: (g) => `anyone up for ${g}?`, accept: 'sure, count me in', decline: 'maybe next time' },
  ja: { recruit: (g) => `${g}一緒に行く人いる?`, accept: '行く行く', decline: '今回はパスで' },
  zh: { recruit: (g) => `有人一起去${g}吗?`, accept: '好啊一起', decline: '这次先不了' },
};
/** 15단계: 기본 언어가 한국어가 아니고 한국어가 유창하지 않으면 그 언어로 */
const foreign = (card) => (card?.primaryLanguage && card.primaryLanguage !== 'ko' && card.koreanLevel !== 'fluent' ? LINES[card.primaryLanguage] : null);

export function recruitLine(card, gameName) {
  if (foreign(card)) return foreign(card).recruit(gameName);
  if (/존댓말/.test(card.speech || '')) return `${gameName} 같이 하실 분 있어요?`;
  if ((card.talk ?? 50) < 40) return `${gameName} 할 사람`;
  return `${gameName} 같이 갈 사람 ㅋㅋ`;
}

export function acceptLine(card) {
  if (foreign(card)) return foreign(card).accept;
  if (/존댓말/.test(card.speech || '')) return '저도 갈게요 ㅎㅎ';
  if ((card.talk ?? 50) < 40) return 'ㄱㄱ';
  return '나도 갈래 ㅋㅋ';
}

export function declineLine(card) {
  if (foreign(card)) return foreign(card).decline;
  if (/존댓말/.test(card.speech || '')) return '저는 다음에 할게요';
  if ((card.talk ?? 50) < 40) return 'ㄴㄴ 담에';
  return '난 패스 ㅋㅋ 다음에';
}

const stat = (card, key) => (Number.isFinite(card?.stats?.[key]) ? card.stats[key] : 50) / 100;

/** 손님이 수락할 확률: 사교성 · 그 활동 성향 · 수다 (0.2 ~ 0.95) */
export function acceptChance(card, option) {
  const kind = option.gameId ? stat(card, 'minigame') : stat(card, 'explore');
  return Math.max(0.2, Math.min(0.95, 0.25 + stat(card, 'social') * 0.35 + kind * 0.3 + ((card?.talk ?? 50) / 100) * 0.1));
}

/** 후보 점수: 모인 사람들 성향 평균 × 새로움 (최근 같은 곳이면 낮게) */
export function scoreOption(option, cards, recentLabels = []) {
  const fit = cards.reduce((sum, card) => sum + (option.gameId ? stat(card, 'minigame') : stat(card, 'explore')) + 0.2, 0) / Math.max(1, cards.length);
  const novelty = recentLabels.includes(option.label) ? 0.3 : 1;
  return fit * novelty;
}

const REPEAT_PROPOSAL_MS = 2 * 60 * 60_000;

export class Meetups {
  constructor({ rng = Math.random, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => Date.now(), log = () => {}, clubs = [] } = {}) {
    Object.assign(this, { rng, sleep, now, log, clubs });
    this.clubDays = new Map(); // 취미 → 마지막으로 모인 날
    this.members = new Map();
    this.running = false;
    this.nextAt = now() + this.interval();
    this.proposed = new Map(); // "제안자|후보" → 시각 (같은 제안 반복 금지)
    this.recentLabels = [];    // 최근 모인 곳 5개
  }

  /** 후보 몇 개를 점수 비례로 하나 고른다 (같은 사람이 2시간 안에 같은 제안은 빼고) */
  chooseOption(host, group, playGame) {
    const games = GAMES.filter((g) => !g.mapless).map((g) => ({ spot: g.spot, gameId: g.id, label: g.name }));
    const spots = [0, 1, 2].map(() => group[0][1].randomSpot()).filter(Boolean).map((spot) => ({ spot, gameId: null, label: spot }));
    const pool = (playGame === true ? games : playGame === false ? spots : [...games, ...spots])
      .filter((o) => this.now() - (this.proposed.get(`${host}|${o.label}`) ?? -Infinity) >= REPEAT_PROPOSAL_MS);
    if (!pool.length) return null;
    const cards = group.map(([, m]) => m.card);
    const scored = pool.map((o) => ({ o, w: scoreOption(o, cards, this.recentLabels) }));
    let r = this.rng() * scored.reduce((sum, x) => sum + x.w, 0);
    for (const x of scored) { r -= x.w; if (r <= 0) return x.o; }
    return scored[scored.length - 1].o;
  }

  interval() { return (18 + this.rng() * 30) * 60_000; }
  register(name, member) { this.members.set(name, member); }

  /** 지금 시간이 모임 시간이고 오늘 아직 안 모인 취미 모임 (시각만 본다 · 사람 목록은 안 만든다) */
  clubsInHour() {
    if (!this.clubs.length) return [];
    const hour = new Date(this.now()).getHours();
    const today = new Date(this.now()).toDateString();
    return this.clubs.filter((club) => club.hour === hour && this.clubDays.get(club.hobby) !== today);
  }

  /** 지금 시간이 모임 시간이고 오늘 아직 안 모였으며 2명 이상 준비된 취미 모임 */
  dueClub(ready, clubs = this.clubsInHour()) {
    for (const club of clubs) {
      const members = ready.filter(([n]) => club.members.includes(n));
      if (members.length >= 2) return { club, members };
    }
    return null;
  }

  async tick(name) {
    // 실행기 안 모든 에이전트가 0.1초마다 부른다. 모임이 열릴 수 없는 tick(진행 중 · 일반 모임 차례 전 · 모임 시간 아님)에는
    // 참여 가능 인원 목록을 만들지 않는다 — 판정과 고른 사람은 예전(목록부터 만들던 때)과 같다
    if (this.running) return false;
    const clubs = this.clubsInHour();
    const freeTurn = this.now() >= this.nextAt;
    if (!clubs.length && !freeTurn) return false;
    const ready = [...this.members.entries()].filter(([, member]) => member.available());
    const due = this.dueClub(ready, clubs);
    if (!due && !freeTurn) return false;
    if (due ? due.members[0][0] !== name : (ready.length < 2 || ready[0][0] !== name)) return false;
    this.running = true;
    try {
      const count = due ? Math.min(due.members.length, 4) : Math.min(ready.length, this.rng() < 0.35 ? 3 : 2);
      const group = due ? due.members.slice(0, count) : ready.slice(0, count);
      if (due) { this.clubDays.set(due.club.hobby, new Date(this.now()).toDateString()); this.log(`취미 모임: ${due.club.hobby}`); }
      const clubGame = due && ['minigame', 'kart'].includes(due.club.hobby);
      const [hostName, host] = group[0];
      const option = this.chooseOption(hostName, group, due ? clubGame : this.rng() < 0.7);
      if (!option) return false;
      this.proposed.set(`${hostName}|${option.label}`, this.now());
      const invitees = group.slice(1).map(([n]) => n);
      // 서버 약속으로 남긴다 (겹치는 약속이 있으면 제안하지 않음 · 서버가 안 되면 예전처럼)
      const proposal = host.plans ? await host.plans.propose({ activity: option.gameId ? 'minigame' : 'explore', place: option.spot, game: option.gameId, invitees }) : { offline: true };
      if (proposal.conflict) { this.log(`${hostName}: 같은 시간에 다른 약속이 있어 모집 안 함`); return false; }
      const planId = proposal.plan?.id ?? null;
      host.observePromise?.('proposed', { planId, result: 'PROPOSED' });
      const proposed = await host.sayAction?.('PROPOSE_PROMISE', {
        target: invitees.join('·'), activity: option.gameId ? 'minigame' : 'explore', place: option.spot,
        correlationId: planId, prompt: `${invitees.join('·')}에게 ${option.label} 같이 하자고 제안한다`,
      });
      if (!proposed) host.say(recruitLine(host.card, option.label));
      const accepted = [[hostName, host]];
      for (let i = 1; i < group.length; i++) {
        const [guestName, guest] = group[i];
        await this.sleep(1200 + this.rng() * 2800);
        const chance = due ? 1 : acceptChance(guest.card, option);
        const rulePick = (due || this.rng() < chance) ? 'accept_promise' : 'decline_promise';
        guest.observePromise?.('received', { target: hostName, planId, result: 'PENDING' });
        const decision = await guest.decideInvite?.({ hostName, option, chance, rulePick }) ?? { pick: rulePick, decisionId: null };
        let yes = decision.pick === 'accept_promise'; // 에이전트마다 자기 성격·상황·LLM으로 따로 판단
        if (yes && planId && guest.plans) {
          const r = await guest.plans.respond(planId, 'ACCEPTED');
          if (r.conflict) {
            yes = false;
            const declined = await guest.plans.respond(planId, 'DECLINED');
            if (!declined.plan) {
              await guest.finishDecision?.(decision.decisionId, '약속 응답을 서버에 반영하지 못함', 'failed', 'SERVER_UNAVAILABLE');
              continue;
            }
          } else if (!r.plan) {
            await guest.finishDecision?.(decision.decisionId, '약속 응답을 서버에 반영하지 못함', 'failed', 'SERVER_UNAVAILABLE');
            continue;
          }
        } else if (!yes && planId && guest.plans) {
          const declined = await guest.plans.respond(planId, 'DECLINED');
          if (!declined.plan) {
            await guest.finishDecision?.(decision.decisionId, '약속 응답을 서버에 반영하지 못함', 'failed', 'SERVER_UNAVAILABLE');
            continue;
          }
        }
        const action = yes ? 'ACCEPT_PROMISE' : 'DECLINE_PROMISE';
        guest.observePromise?.(yes ? 'accepted' : 'declined', { target: hostName, planId, result: yes ? 'ACCEPTED' : 'DECLINED' });
        guest.promiseRelation?.(hostName, yes ? 'accepted' : 'declined');
        const spoken = await guest.sayAction?.(action, {
          target: hostName, activity: option.gameId ? 'minigame' : 'explore', place: option.spot,
          correlationId: planId, prompt: `${hostName}의 ${option.label} 약속을 ${yes ? '수락' : '거절'}한다`,
        });
        if (!spoken) guest.say(yes ? acceptLine(guest.card) : declineLine(guest.card));
        await guest.finishDecision?.(decision.decisionId, yes ? '약속 수락 후 서버 상태 반영' : '약속 거절 후 서버 상태 반영', 'success');
        if (yes) accepted.push(group[i]);
      }
      if (accepted.length < 2) { this.log(`${hostName} 의 ${option.label} 모집: 다 거절`); return false; }
      const names = accepted.map(([memberName]) => memberName);
      const plan = { spot: option.spot, gameId: option.gameId, names, planId, hostName, replanCount: proposal.plan?.replanCount ?? 0 };
      const joined = [];
      for (const [memberName, member] of accepted) {
        if (member.invite(plan)) joined.push(memberName);
        else if (planId) await member.plans?.respond(planId, 'LEFT'); // 바빠서 못 감: 말없이 안 오지 않게 알린다
      }
      if (joined.length < 2) return false;
      for (const [memberName, member] of accepted) if (joined.includes(memberName)) member.met?.(joined.filter((n) => n !== memberName), !!option.gameId);
      this.recentLabels = [...this.recentLabels, option.label].slice(-5);
      this.log(`${joined.join(' · ')} 같이 ${option.label}`);
      return true;
    } finally {
      this.running = false;
      this.nextAt = this.now() + this.interval();
    }
  }
}
