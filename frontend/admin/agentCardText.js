// ============================================================
//  에이전트 카드 붙여넣기 (2026-11-09): JSON 또는 SQL(INSERT 문)에서 카드를 꺼낸다.
//  SQL 은 서버에서 실행하지 않는다 — 작은따옴표 글자 중 { 로 시작하는 JSON 만 꺼내 같은 검사를 거쳐 만든다.
//  (예: 마이그레이션의 INSERT INTO agent_cards(login_id, nickname, card) VALUES ('..', '..', '{...}'))
// ============================================================

export const IMPORT_MAX = 50;

/** 'it''s' 같은 SQL 글자 덩어리를 차례로 꺼낸다 */
export function sqlStrings(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "'") { i += 1; continue; }
    let s = '';
    i += 1;
    while (i < text.length) {
      if (text[i] === "'" && text[i + 1] === "'") { s += "'"; i += 2; continue; }
      if (text[i] === "'") break;
      s += text[i]; i += 1;
    }
    out.push(s);
    i += 1;
  }
  return out;
}

const isCard = (x) => x && typeof x === 'object' && !Array.isArray(x);

/** 붙여넣은 글 → { kind: 'json'|'sql', cards } 또는 { error } */
export function parseCardsInput(raw) {
  const text = String(raw || '').trim();
  if (!text) return { error: 'JSON 이나 SQL 을 붙여 넣어 주세요.' };
  let cards;
  let kind;
  if (text.startsWith('{') || text.startsWith('[')) {
    kind = 'json';
    let v;
    try { v = JSON.parse(text); } catch (e) { return { error: `JSON 을 읽지 못했어요: ${e.message}` }; }
    cards = Array.isArray(v) ? v : Array.isArray(v?.cards) ? v.cards : v?.card ? [v.card] : [v];
  } else if (/\binsert\b/i.test(text)) {
    kind = 'sql';
    cards = [];
    for (const s of sqlStrings(text)) {
      if (!s.trim().startsWith('{')) continue;
      try { cards.push(JSON.parse(s)); } catch (e) { return { error: `SQL 안의 카드 JSON 을 읽지 못했어요: ${e.message}` }; }
    }
    if (!cards.length) return { error: "SQL 에서 카드 JSON('{...}')을 찾지 못했어요." };
  } else {
    return { error: 'JSON({...} 또는 [...]) 이나 INSERT 문만 읽을 수 있어요.' };
  }
  if (!cards.every(isCard)) return { error: '카드는 {...} 모양이어야 해요.' };
  if (cards.length > IMPORT_MAX) return { error: `한 번에 ${IMPORT_MAX}장까지 만들 수 있어요. (지금 ${cards.length}장)` };
  // 로그인 id 는 서버가 새로 정한다 (붙여 넣은 값은 쓰지 않음)
  return { kind, cards: cards.map(({ loginId, ...rest }) => rest) };
}

/** 카드 → 같은 모양으로 다시 넣을 수 있는 SQL 한 줄 (보기 · 복사용) */
export function cardToSql(card) {
  const q = (v) => `'${String(v).replaceAll("'", "''")}'`;
  return `INSERT INTO agent_cards(login_id, nickname, card) VALUES (${q(card.loginId || '')}, ${q(card.nickname || '')}, ${q(JSON.stringify(card))});`;
}

/** 만들기 결과 한 줄 */
export function importResultText(r) {
  if (!r) return '';
  const bad = (r.results || []).filter((x) => !x.ok).map((x) => `${x.index + 1}번 ${x.nickname || '(이름 없음)'}: ${x.error}`);
  return `${r.created}장 만들었어요${r.failed ? ` · ${r.failed}장 실패 — ${bad.join(' / ')}` : ''}`;
}
