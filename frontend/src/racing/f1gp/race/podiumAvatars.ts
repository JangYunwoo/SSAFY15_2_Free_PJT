// 포디움 선수에게 섬 옷 입히기 (나 · 에이전트): 생김새가 있는 자리만 섬 캐릭터(game/character.js Avatar)로 바꾼다.
// 섬 캐릭터 모듈은 포디움이 시작될 때만 받는다 (레이스 중에는 안 받음). 실패하면 레이스 슈트 몸 그대로.
import type { DressAvatar, PodiumCeremony, PodiumEntry } from './PodiumCeremony';

/** 포디움 선수 키 (m): 슈트 몸과 비슷하게 */
const HEIGHT = 1.75;

export async function dressPodium(podium: PodiumCeremony, entries: readonly PodiumEntry[]): Promise<number> {
  const top = entries.slice(0, 3);
  if (!top.some((e) => e.look)) return 0;
  try {
    const { Avatar } = await import('../../../game/character.js');
    let n = 0;
    top.forEach((e, k) => {
      if (!e.look || podium.done) return;
      const a = new Avatar(e.look, { height: HEIGHT }) as unknown as DressAvatar;
      podium.dress(k, a);
      n++;
    });
    return n;
  } catch (e) {
    console.warn('podium avatars failed', e);
    return 0;
  }
}
