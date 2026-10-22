import { npcLook } from './character.js';
import { Villager } from './npcs.js';

// ============================================================
//  🤖 로컬 LLM NPC (1단계 실험): 광화문광장 시작 지점 옆에 서 있는 치이카와
//  - persona: 다음 단계에서 이 PC 의 Ollama(qwen3)에 넘길 성격 설명
//  - lines: LLM 이 꺼져 있거나 아직 연결 전일 때 보여 줄 고정 대사
// ============================================================
export const CHIIKAWA = {
  code: 'chiikawa', name: '치이카와', tag: '#F29BB2',
  look: npcLook({ type: 'bear', fur: '#ffffff', shirt: '#ffffff', pants: '#ffffff', accent: '#ffd6e0' }),
  persona: [
    '너는 서울섬 광화문광장에 사는 작고 하얀 곰 "치이카와"야.',
    '겁이 많고 잘 울지만 마음이 착하고, 친구를 위해 용기를 내.',
    '짧은 한국어 문장 1~2개로 대답하고, 놀라면 "히잉…", 기쁘면 "와아!"를 섞어.',
    '돈·아이템·퀘스트를 줄 수 있다고 약속하지 마.',
  ].join('\n'),
  lines: ['와아! 안녕… 나는 치이카와야.', '아직 말을 잘 못 하겠어… 히잉.\n조금만 기다려 주면 이야기할 수 있을 거야!'],
};

// 시작 지점(world.spawn) 옆에 세우고 말 걸기 자리를 만듦
export function buildLlmNpc(world) {
  const x = world.spawn.x + 2.4, z = world.spawn.z + 1.2;
  const face = Math.atan2(world.spawn.x - x, world.spawn.z - z);
  const villager = new Villager(world, CHIIKAWA, x, z, face);
  world.villagers.push(villager);
  const it = { x, z, r: 1.8, label: `${CHIIKAWA.name}에게 말 걸기`, kind: 'dialog', name: CHIIKAWA.name, tag: CHIIKAWA.tag, lines: CHIIKAWA.lines, npcCode: CHIIKAWA.code };
  world.interactables.push(it);
  return { villager, it };
}
