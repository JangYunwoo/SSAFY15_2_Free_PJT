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
  constructor({ rng = Math.random, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => Date.now(), log = () => {} } = {}) {
    Object.assign(this, { rng, sleep, now, log });
    this.members = new Map();
    this.running = false;
    this.nextAt = now() + this.interval();
  }

  interval() { return (18 + this.rng() * 30) * 60_000; }
  register(name, member) { this.members.set(name, member); }

  async tick(name) {
    if (this.running || this.now() < this.nextAt) return false;
    const ready = [...this.members.entries()].filter(([, member]) => member.available());
    if (ready.length < 2 || ready[0][0] !== name) return false;
    this.running = true;
    try {
      const count = Math.min(ready.length, this.rng() < 0.35 ? 3 : 2);
      const group = ready.slice(0, count);
      const game = GAMES[Math.floor(this.rng() * GAMES.length)];
      const playGame = this.rng() < 0.7;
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
      this.log(`${names.join(' · ')} 같이 ${label}`);
      return true;
    } finally {
      this.running = false;
      this.nextAt = this.now() + this.interval();
    }
  }
}
