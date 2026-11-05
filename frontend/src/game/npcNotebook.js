// ============================================================
//  🗒️ 주민 수첩 (설계 npc-life-companion 14-2 10단계 R4): 16명이 어디서 뭘 하는지 · 나와 얼마나 친한지 · 알게 된 것
//  - 서버 GET /api/v1/npcs/notebook: 계획표 칸(있는 곳 at · 하는 일) · 친밀도 단계와 다음 단계까지 · 사실 표(알게 된 칸만 text)
//  - 화면: 지금 주민이 실제로 서 있는 자리(같은 계획표로 걷는 주민, npcLife.pose)와 동네 이름 → [길 안내] 는 그 자리로
//  - 11단계 단계 보상: 아는 사이가 되면 카드에 사진(생김새) · 친구가 되면 비밀 이야기 안내 · 받은 부탁 한 줄
//  - 4번 작업 4단계: 6인방 카드에 경력 한 줄 (Lv N · 어제 미션 결과, 서버 careers.json 계산 · 랭킹과 무관)
//  - 여기는 three · React 없이 도는 부분만 (tests/npcNotebook.test.js)
// ============================================================

export const NOTEBOOK_KEY = 'KeyJ'; // J: 주민 수첩 (섬 · 실내. I 가방 · Q 퀘스트 · P 폰 · G 차고 · M 지도와 안 겹침)

// 친밀도 단계 이름 (섬 안의 말)
export const BOND_NAMES = { new: '처음 본 사이', known: '아는 사이', friend: '친구', close: '단짝' };

// 친밀도 칸: "아는 사이 · 친구까지 반쯤" + 0~100 막대
export function bondLine(bond) {
  const stage = BOND_NAMES[bond?.stage] || BOND_NAMES.new;
  const pct = Math.round(Math.max(0, Math.min(1, Number(bond?.progress) || 0)) * 100);
  if (!bond?.next) return { stage, next: '', pct: bond?.stage === 'close' ? 100 : pct };
  const how = pct >= 75 ? '거의 다 왔어요' : pct >= 40 ? '반쯤 왔어요' : pct > 0 ? '조금씩 가까워지는 중' : '이제 시작';
  return { stage, next: `${BOND_NAMES[bond.next]}까지 ${how}`, pct };
}

// 카드 막대 옆 짧은 말 (2026-11-02 카드 정리: 단계 이름은 배지로 따로): "친구까지 50%" · 시작 전 "아는 사이까지" · 단짝은 ''
export function bondShort(bond) {
  if (!bond?.next || !BOND_NAMES[bond.next]) return '';
  const pct = Math.round(Math.max(0, Math.min(1, Number(bond.progress) || 0)) * 100);
  return `${BOND_NAMES[bond.next]}까지${pct > 0 ? ` ${pct}%` : ''}`;
}

// 경력 · 생활 한 줄을 칩으로 나눔 ("🏅 Lv 12 · 어제 …" → ['🏅 Lv 12', '어제 …'])
export function cardChips(...lines) {
  return lines.filter(Boolean).flatMap((l) => l.split(' · ').map((s) => s.trim()).filter(Boolean));
}

// 6인방 경력 한 줄: "Lv 12 · 어제 카트 레이싱 3등" (경력이 없는 주민은 '')
export function careerLine(career) {
  if (!career || !Number.isFinite(Number(career.level))) return '';
  const last = career.recent?.[0];
  return `🏅 Lv ${career.level}${last?.line ? ` · 어제 ${last.line}` : ''}`;
}

// 6인방 돈 · 집 · 장 한 줄 (npc-play-friends 4): "📖 3장 내 집 마련 · 🏠 홍대 옥탑방 64%" · 산 뒤엔 "🏠 홍대 옥탑방 입주"
export function lifeLine(career) {
  const l = career?.life;
  if (!l || !l.home || !Number.isFinite(Number(l.chapter))) return '';
  const home = l.owned ? `🏠 ${l.home} 입주` : `🏠 ${l.home} ${Math.max(0, Math.min(99, Number(l.percent) || 0))}%`;
  return `📖 ${l.chapter}장 ${l.chapterTitle || ''} · ${home}`.replace('장  ·', '장 ·');
}

// AI 주민 인생 목표 한 줄 (설계 ai-npc-world 8-1, S5): "🎯 닭 100마리 농장 37/100마리 · 병아리 들이기" · 이룬 뒤엔 "🎯 닭 100마리 농장 이룸!"
export function questLine(career) {
  const q = career?.quest;
  if (!q || !q.title || !Number.isFinite(Number(q.target))) return '';
  if (q.done) return `🎯 ${q.title} 이룸!`;
  const count = Math.max(0, Math.min(Number(q.target), Number(q.count) || 0));
  return `🎯 ${q.title} ${count}/${q.target}${q.unit || ''}${q.stageTitle ? ` · ${q.stageTitle}` : ''}`;
}

// 서버 카드 + 지금 서 있는 자리(live: { [code]: { x, z, area, look, name, nick } }) → 화면 카드
//  알게 된 칸 수 · 모르는 칸은 이름만 (내용은 서버가 안 줌)
export function notebookCards(book, live = {}) {
  return (book?.residents || []).map((r) => {
    const here = live[r.code] || null;
    const facts = r.facts || [];
    return {
      code: r.code,
      name: here?.name || r.name,
      nick: here?.nick || '', // 내 화면 별명 (설계 14-3) — 있으면 카드에 별명 + 작은 원래 이름
      doing: r.doing || '',
      sleeping: r.state === 'sleep',
      where: here?.area || '',
      x: here?.x, z: here?.z,
      look: here?.look || null,
      bond: bondLine(r.bond),
      bondKey: BOND_NAMES[r.bond?.stage] ? r.bond.stage : 'new', // 배지 색
      bondTo: bondShort(r.bond),
      bondNext: BOND_NAMES[r.bond?.next] ? r.bond.next : null, // 화면 언어로 "…까지" 다시 쓸 때
      met: r.bond?.met || 0,
      known: facts.filter((f) => f.known),
      unknown: facts.filter((f) => !f.known).map((f) => f.label),
      total: facts.length,
      canGuide: Number.isFinite(here?.x) && Number.isFinite(here?.z),
      // 단계 보상 (11단계): 아는 사이부터 수첩 사진 · 친구부터 비밀 이야기 · 열린 부탁 한 줄
      photo: !!r.photo,
      secret: !!r.secret,
      career: careerLine(r.career),
      life: lifeLine(r.career),
      quest: questLine(r.career),
      request: r.request?.label ? `${r.request.state === 'ready' ? '✅' : '📝'} ${r.request.label.replace(/^\P{L}+/u, '')}${r.request.state === 'ready' ? ' — 했어요! 알려 주세요' : ''}` : '',
    };
  });
}

// 수첩 정렬: 친한 순 → 알게 된 것 많은 순 → 서버 차례 (처음엔 서버 차례 그대로)
const RANK = { close: 3, friend: 2, known: 1, new: 0 };
export function sortCards(cards, books) {
  const stage = Object.fromEntries((books?.residents || []).map((r) => [r.code, RANK[r.bond?.stage] || 0]));
  return cards.map((c, i) => ({ c, i })).sort((a, b) => (stage[b.c.code] || 0) - (stage[a.c.code] || 0)
    || b.c.known.length - a.c.known.length || a.i - b.i).map((x) => x.c);
}
