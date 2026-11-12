// 출발 전 출전 선수 카드: 나 · 에이전트의 섬 얼굴(2D 초상화)과 이름. 출발 신호가 꺼지면 닫힌다 (Game 이 dispose).
// 섬 캐릭터 모듈은 초상화를 그릴 때만 받는다. 실패하면 이름만.
import type { Racer } from '../race/RaceManager';

const SIZE = 64;

export class GridIntro {
  private readonly root: HTMLDivElement | null = null;
  private disposed = false;

  constructor(racers: readonly Racer[]) {
    if (typeof document === 'undefined') return;
    const people = racers.filter((r) => r.isPlayer || r.agentId);
    if (!people.length) return;
    const root = (this.root = document.createElement('div'));
    root.className = 'grid-intro';
    const title = document.createElement('b');
    title.textContent = '출전 선수';
    const list = document.createElement('ol');
    const canvases: [HTMLCanvasElement, unknown][] = [];
    for (const r of people) {
      const li = document.createElement('li');
      if (r.isPlayer) li.className = 'me';
      const c = document.createElement('canvas');
      c.width = c.height = SIZE;
      const name = document.createElement('span');
      name.textContent = r.isPlayer ? `${r.name} (나)` : r.name;
      li.append(c, name);
      list.append(li);
      if (r.look) canvases.push([c, r.look]);
    }
    root.append(title, list);
    document.body.append(root);
    if (canvases.length)
      void import('../../../game/character.js')
        .then(({ drawPortrait }) => {
          if (this.disposed) return;
          for (const [c, look] of canvases) drawPortrait(look, c);
        })
        .catch((e) => console.warn('grid portraits failed', e));
  }

  dispose(): void {
    this.disposed = true;
    this.root?.remove();
  }
}
