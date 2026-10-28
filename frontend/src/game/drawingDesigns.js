import { creations } from './creations.js';

// 그리는 곳: 미용실(헤어) · 가구점 · 집 가구 배치 (성수 옷가게 의상 그리기는 뺌 → 예전에 보관한 의상 그림은 서버에 남고 목록에서만 숨음)
export const DRAWING_KINDS = {
  top: { name: '상의', hint: '입체 캐릭터가 입은 흰 티의 몸통과 양쪽 소매에 직접 그려 주세요.', slot: 'top' },
  hair: { name: '헤어', hint: '얼굴 위에 놓일 머리 모양을 앞에서 본 모습으로 그려 주세요. 사람 캐릭터 전용이에요.', slot: 'hairItem' },
  furniture: { name: '가구', hint: '가구를 앞에서 본 모습으로 그려 주세요. 생성 결과에 실제 크기와 배치 기준이 포함됩니다.', slot: 'furniture' },
};
// 보관한 그림은 회원이면 서버(player_creations kind=drawing, 최근 20개), 손님이면 이번 판 메모리에만 (creations.js)
export function drawingOwner(player) { return player?.id ? `member:${player.id}` : `guest:${player?.nickname || 'guest'}`; }
const toDraft = (it) => ({ ...it.data, id: it.slot, name: it.name, updatedAt: Date.parse(it.updatedAt) || 0 });
export async function readDrawings(player) {
  const list = await creations.list(player, 'drawing');
  return list.map(toDraft).filter((d) => DRAWING_KINDS[d.kind] && typeof d.art === 'string');
}
export async function saveDrawing(player, draft) {
  if (!DRAWING_KINDS[draft.kind] || !draft.name?.trim() || !/^data:image\/png;base64,/.test(draft.art)) throw new Error('이름과 PNG 그림이 필요해요.');
  const { id, name, updatedAt, ...data } = draft;
  try { return toDraft(await creations.put(player, 'drawing', id, name.trim().slice(0, 30), data)); }
  catch (e) { throw new Error(e.message || '그림을 보관하지 못했어요. 잠시 뒤에 다시 해 주세요.'); }
}
export function readyDesign(job) {
  if (job?.status !== 'SUCCEEDED' || !job.artifact?.modelUrl) return false;
  try { return ['http:', 'https:'].includes(new URL(job.artifact.modelUrl, 'http://localhost').protocol); }
  catch { return false; }
}
