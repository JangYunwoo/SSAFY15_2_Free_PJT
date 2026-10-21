export const DRAWING_KINDS = {
  top: { name: '의상', hint: '입히고 싶은 윗옷을 앞에서 본 모습으로 그려 주세요. 사람·동물용 크기는 생성 서비스에서 맞춥니다.', slot: 'top' },
  hair: { name: '헤어', hint: '얼굴 위에 놓일 머리 모양을 앞에서 본 모습으로 그려 주세요. 사람 캐릭터 전용이에요.', slot: 'hairItem' },
  furniture: { name: '가구', hint: '가구를 앞에서 본 모습으로 그려 주세요. 생성 결과에 실제 크기와 배치 기준이 포함됩니다.', slot: 'furniture' },
};
const prefix = 'seoul-island-drawing-drafts-v1:';
export function drawingOwner(player) { return player?.id ? `member:${player.id}` : `guest:${player?.nickname || 'guest'}`; }
export function readDrawings(owner) {
  try { const list = JSON.parse(localStorage.getItem(prefix + owner)); return Array.isArray(list) ? list.filter((d) => DRAWING_KINDS[d.kind] && typeof d.art === 'string') : []; }
  catch { return []; }
}
export function saveDrawing(owner, draft) {
  if (!DRAWING_KINDS[draft.kind] || !draft.name?.trim() || !/^data:image\/png;base64,/.test(draft.art)) throw new Error('이름과 PNG 그림이 필요해요.');
  const saved = { ...draft, name: draft.name.trim().slice(0, 30), updatedAt: Date.now() };
  const list = readDrawings(owner).filter((d) => d.id !== saved.id);
  list.unshift(saved);
  try { localStorage.setItem(prefix + owner, JSON.stringify(list.slice(0, 20))); }
  catch { throw new Error('그림을 보관할 공간이 부족해요. 브라우저 저장 공간을 확인해 주세요.'); }
  return saved;
}
export function readyDesign(job) {
  if (job?.status !== 'SUCCEEDED' || !job.artifact?.modelUrl) return false;
  try { return ['http:', 'https:'].includes(new URL(job.artifact.modelUrl, 'http://localhost').protocol); }
  catch { return false; }
}
