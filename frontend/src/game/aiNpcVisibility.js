// Temporary release guard: keep the sixteen MBTI AI residents out of the world
// until their avatar rendering is stable again. Existing residents such as
// Rangi, Mongsil, and non-AI minigame hosts remain visible.
export const AI_NPCS_VISIBLE = false;

export const AI_NPC_CODES = Object.freeze([
  'seohyun', 'yujin', 'dohyun', 'woojoo', 'seoa', 'jinuk', 'gunner', 'actor',
  'fruit', 'fish', 'chicken', 'locks', 'catchball', 'parade', 'claw', 'garden',
]);

const AI_NPC_CODE_SET = new Set(AI_NPC_CODES);

export function shouldRenderAiNpc(code) {
  return AI_NPCS_VISIBLE || !AI_NPC_CODE_SET.has(code);
}
