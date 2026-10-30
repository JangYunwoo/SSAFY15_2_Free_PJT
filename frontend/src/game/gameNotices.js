// 📢 플레이 화면 공지 대기열 (ui.notices): id 오름차순 · 같은 id 는 한 번만
//  섬에서 바로 온 공지({ t:notice })와 들어올 때 받은 밀린 공지(pending)가 섞여도 순서가 맞게.
//  맨 앞부터 하나씩 기존 알림(toast) 모양으로 띄우고, 띄운 공지는 본 것으로 친다 (shown 에 넣어 다시 줄 서지 않게)
export const NOTICE_KINDS = {
  LOTTO: { icon: '🎱', label: '로또', tone: 'purple' },
  NEW_ITEM: { icon: '🛍️', label: '상점', tone: 'yellow' },
};

// 공지 하나가 화면에 머무는 시간 (다음 공지는 그 뒤에)
export const NOTICE_MS = 4000;

export function mergeNotices(queue, items, shown = new Set()) {
  const byId = new Map(queue.map((n) => [n.id, n]));
  for (const n of items || []) if (Number.isFinite(n?.id) && typeof n.title === 'string' && !shown.has(n.id) && !byId.has(n.id)) byId.set(n.id, n);
  return [...byId.values()].sort((a, b) => (b.local ? 1 : 0) - (a.local ? 1 : 0) || a.id - b.id); // 화면이 만든 알림(local · 로또 당첨 축하)은 맨 앞
}

// 알림 한 줄: "🎱 로또 12회 추첨 결과 · 당첨 번호 …"
export function noticeText(n) {
  const icon = NOTICE_KINDS[n.kind]?.icon || '📢';
  return `${icon} ${n.title}${n.body ? ` · ${n.body}` : ''}`;
}
