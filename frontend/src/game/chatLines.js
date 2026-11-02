// 채팅 줄 합치기 (12번 작업 6): 재접속 · 배포 전환 중 같은 말이 두 번 오거나 늦게 와도
// 서버 messageId(없으면 보낸 사람 · 시각 · 글)로 한 번만, 서버 시각 순(같으면 온 순서)으로 보인다.
export function chatKey(c) {
  if (c?.messageId != null) return `m:${c.messageId}`;
  if (c?.seq != null) return `s:${c.seq}`;
  return `${c?.id}-${c?.at}-${c?.text}`;
}

/** lines 에 incoming 을 더해 중복 없이 시각 순으로, 최근 keep 줄만. 원래 배열은 바꾸지 않는다 */
export function mergeChat(lines, incoming, keep) {
  const byKey = new Map();
  let order = 0;
  for (const line of [...(lines || []), ...(incoming || [])]) {
    if (!line) continue;
    const key = line.key ?? chatKey(line);
    if (!byKey.has(key)) byKey.set(key, { line, order: order++ }); // 같은 말이 또 오면 먼저 받은 줄을 그대로 둔다
  }
  const sorted = [...byKey.values()].sort((a, b) => (Number(a.line.at) || 0) - (Number(b.line.at) || 0) || a.order - b.order);
  return sorted.slice(-keep).map((x) => x.line);
}
