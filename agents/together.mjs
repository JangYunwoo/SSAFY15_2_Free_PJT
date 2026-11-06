// 같은 실행기 안의 에이전트들이 모집 → 수락 → 같은 장소/미니게임으로 가는 작은 게시판.
import { GAMES } from './minigame.mjs';

export function recruitLine(card, gameName) {
  if (/존댓말/.test(card.speech || '')) return `${gameName} 같이 하실 분 있어요?`;
  if ((card.talk ?? 50) < 40) return `${gameName} 할 사람`;
  return `${gameName} 같이 갈 사람 ㅋㅋ`;
}

export function acceptLine(card) {
  if (/존댓말/.test(card.speech || '')) return '저도 갈게요 ㅎㅎ';
  if ((card.talk ?? 50) < 40) return 'ㄱㄱ';
  return '나도 갈래 ㅋㅋ';
}

export class Meetups {
  constructor({ rng = Math.random, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => Date.now(), log = () => {}, clubs = [] } = {}) {
    Object.assign(this, { rng, sleep, now, log, clubs });
    this.clubDays = new Map(); // 취미 → 마지막으로 모인 날
    this.members = new Map();
    this.running = false;
    this.nextAt = now() + this.interval();
  }

  interval() { return (18 + this.rng() * 30) * 60_000; }
  register(name, member) { this.members.set(name, member); }

  /** 지금 시간이 모임 시간이고 오늘 아직 안 모였으며 2명 이상 준비된 취미 모임 */
  dueClub(ready) {
    const hour = new Date(this.now()).getHours();
    const today = new Date(this.now()).toDateString();
    for (const club of this.clubs) {
      if (club.hour !== hour || this.clubDays.get(club.hobby) === today) continue;
      const members = ready.filter(([n]) => club.members.includes(n));
      if (members.length >= 2) return { club, members };
    }
    return null;
  }

  async tick(name) {
    const ready = [...this.members.entries()].filter(([, member]) => member.available());
    const due = this.running ? null : this.dueClub(ready);
    if (!due && (this.running || this.now() < this.nextAt)) return false;
    if (due ? due.members[0][0] !== name : (ready.length < 2 || ready[0][0] !== name)) return false;
    this.running = true;
    try {
      const count = due ? Math.min(due.members.length, 4) : Math.min(ready.length, this.rng() < 0.35 ? 3 : 2);
      const group = due ? due.members.slice(0, count) : ready.slice(0, count);
      if (due) { this.clubDays.set(due.club.hobby, new Date(this.now()).toDateString()); this.log(`취미 모임: ${due.club.hobby}`); }
      const clubGame = due && ['minigame', 'kart'].includes(due.club.hobby);
      const game = GAMES.filter((g) => !g.mapless)[Math.floor(this.rng() * GAMES.filter((g) => !g.mapless).length)];
      const playGame = due ? clubGame : this.rng() < 0.7;
      const spot = playGame ? game.spot : group[0][1].randomSpot();
      const label = playGame ? game.name : spot;
      group[0][1].say(recruitLine(group[0][1].card, label));
      for (let i = 1; i < group.length; i++) {
        await this.sleep(1200 + this.rng() * 2800);
        group[i][1].say(acceptLine(group[i][1].card));
      }
      const names = group.map(([memberName]) => memberName);
      const plan = { spot, gameId: playGame ? game.id : null, names };
      if (!group.every(([, member]) => member.invite(plan))) return false;
      for (const [memberName, member] of group) member.met?.(names.filter((n) => n !== memberName), playGame);
      this.log(`${names.join(' · ')} 같이 ${label}`);
      return true;
    } finally {
      this.running = false;
      this.nextAt = this.now() + this.interval();
    }
  }
}
