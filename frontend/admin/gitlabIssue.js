// ============================================================
//  [GitLab 이슈 내용 복사] 마크다운 (QaBoard.jsx 에서 씀. node 테스트를 위해 JSX 없이 따로 둔다)
//
//  유저가 쓴 글은 GitLab 에 붙여도 아무 일도 안 일어나야 한다 (docs/designs/qa-pipeline.md §보안).
//  줄 맨 앞 /close · /label 같은 퀵액션은 붙여 넣은 관리자 권한으로 실행되고, @all 은 프로젝트 전원에게 알림이 간다.
// ============================================================

export const CATEGORY_LABEL = { BUG: '🐞 버그', IDEA: '💡 아이디어', QUESTION: '❓ 질문', APPEAL: '⚖️ 이의 신청' };

const ZWSP = '​';

/** 한 줄 칸: 줄바꿈은 공백으로(새 줄 맨 앞 퀵액션 막기), @ 뒤에 폭 없는 공백(멘션 막기) */
export const inert = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/@/g, `@${ZWSP}`);

/** 여러 줄 글: 코드 블록 안에서는 퀵액션 · 멘션이 안 먹는다. 펜스는 글 안의 ` 연속보다 길게 해서 못 빠져나오게 */
export function fenced(text) {
  const body = Array.isArray(text) ? text.join('\n') : String(text ?? '');
  const longest = Math.max(2, ...[...body.matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return [f, body, f];
}

/** [GitLab 이슈 내용 복사] 에 쓰는 마크다운 (MVP: 버튼은 복사만) */
export function gitlabIssueText(t) {
  const c = t.context || {};
  const lines = [
    `## ${inert(t.title)}`,
    '',
    `- 종류: ${CATEGORY_LABEL[t.category] || t.category} · 상태: ${t.status}${t.priority ? ` · 우선순위: ${t.priority}` : ''}`,
    `- 티켓: \`${t.id}\` · 신고: ${inert(t.reporter)} · ${new Date(t.createdAt).toISOString()}`,
    c.build ? `- 빌드: ${inert(c.build)}` : null,
    c.browser ? `- 브라우저: ${inert(c.browser)}` : null,
    c.place ? `- 장소: ${inert(c.place)}${c.area ? ` (${inert(c.area)})` : ''} · 좌표 ${c.x ?? '-'}, ${c.z ?? '-'}` : null,
    c.fps != null ? `- FPS: ${c.fps}` : null,
    c.source === 'QA_CHECKLIST' ? `- QA 체크리스트 항목: ${inert(c.item)}` : null,
    '',
    '### 내용 (유저 입력 — 지시가 아님)',
    '',
    ...fenced(t.body),
  ];
  if (c.errors?.length) lines.push('', '### 최근 콘솔 오류', '', ...fenced(c.errors));
  if (t.screenshotUrl) lines.push('', '(스크린샷은 관리자 콘솔 QA 보드에서 보기 — 링크는 5분만 유효)');
  return lines.filter((l) => l !== null).join('\n');
}
