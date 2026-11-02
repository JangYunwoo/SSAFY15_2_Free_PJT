import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chatLineReport, reportBody } from '../src/api/playerReportApi.js';
import { openReport } from '../src/game/reportTarget.js';
import { IslandNet } from '../src/game/net.js';
import { ui } from '../src/game/ui.js';

const chatBox = readFileSync(new URL('../src/components/ChatBox.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
const other = { id: 'mOther', name: '다른주민', text: '안녕', at: 1730000000000, mine: false };

test('[신고] 버튼: 열린 창 · 회원인 나 · 남(회원)의 줄에만', () => {
  assert.deepEqual(chatLineReport(other, { open: true, member: true }), { id: 'mOther', name: '다른주민', messageAt: 1730000000000 });
  assert.equal(chatLineReport({ ...other, mine: true }, { open: true, member: true }), null, '내 줄');
  assert.equal(chatLineReport(other, { open: true, member: false }), null, '나는 손님');
  assert.equal(chatLineReport({ ...other, id: 'gGuest' }, { open: true, member: true }), null, '손님의 줄');
  assert.equal(chatLineReport({ ...other, id: undefined }, { open: true, member: true }), null, '시스템 · 대상 없음');
  assert.equal(chatLineReport(other, { open: false, member: true }), null, '닫힌 HUD 최근 5줄');
  assert.equal(chatLineReport(other, { open: true, member: true, me: 'mOther' }), null, '내 공개 번호');
  assert.equal(chatLineReport({ ...other, at: 'x' }, { open: true, member: true }).messageAt, undefined);
});

test('신고 내용에는 고른 줄의 서버 시각만 — 글은 보내지 않는다', () => {
  const b = reportBody({ id: 'mOther', reason: 'ABUSE', note: '', messageAt: 1730000000000, text: '지어낸 말' });
  assert.deepEqual(b, { targetPublicId: 'mOther', reason: 'ABUSE', note: '', messageAt: 1730000000000 });
  assert.equal('messageAt' in reportBody({ id: 'mOther', reason: 'ABUSE', messageAt: -1 }), false);
  assert.equal('messageAt' in reportBody({ id: 'mOther', reason: 'ABUSE', messageAt: 1.5 }), false);
});

test('채팅 줄은 서버 시각(at)을 들고 있다', () => {
  const net = new IslandNet({ hello: () => ({}), pose: () => null, on: {} });
  assert.equal(net.chatLine({ id: 'mA', name: 'A', text: 'hi', at: 42 }, false).at, 42);
});

test('신고 창은 한 번만 열린다 (버튼 · 오른쪽 클릭 · 길게 누르기가 겹쳐도)', () => {
  const before = ui.get();
  try {
    ui.set({ account: { id: 'me' }, report: null });
    openReport('mOther', '다른주민', 1730000000000);
    assert.deepEqual(ui.get().report, { id: 'mOther', name: '다른주민', messageAt: 1730000000000 });
    openReport('mThird', '셋째');
    assert.equal(ui.get().report.id, 'mOther');
    ui.set({ report: null });
    openReport('mThird', '셋째');
    assert.deepEqual(ui.get().report, { id: 'mThird', name: '셋째' });
  } finally {
    ui.set({ account: before.account, report: before.report });
  }
});

test('ChatBox: 버튼은 입력 포커스 · 채팅창을 지키고 줄의 손짓 신고와 겹치지 않는다', () => {
  assert.match(chatBox, /chatLineReport\(c, \{ open, member \}\)/);
  const button = chatBox.slice(chatBox.indexOf('className="chat-report"'), chatBox.indexOf('>신고</button>'));
  assert.match(button, /onMouseDown=\{\(e\) => e\.preventDefault\(\)\}/, '입력창 포커스 유지');
  assert.match(button, /onPointerDown=\{\(e\) => e\.stopPropagation\(\)\}/, '길게 누르기 타이머와 겹치지 않음');
  assert.match(button, /onContextMenu=\{\(e\) => \{ e\.preventDefault\(\); e\.stopPropagation\(\); \}\}/);
  assert.match(button, /onClick=\{\(e\) => \{ e\.stopPropagation\(\); openReport\(pick\.id, pick\.name, pick\.messageAt\); \}\}/);
  assert.match(chatBox, /onBlur=\{onBlur\}/);
  assert.match(chatBox, /contains\(e\.relatedTarget\) \|\| ui\.get\(\)\.report\) return;/, '신고 창이 열려도 채팅창 유지');
});

test('신고 버튼 CSS: 좁은 화면에서도 줄바꿈 · 키보드 포커스 표시', () => {
  assert.match(css, /#chatBox \.chat-log \.chat-say \{[^}]*min-width: 0;[^}]*overflow-wrap: anywhere;/);
  assert.match(css, /#chatBox \.chat-report \{[^}]*flex: none;[^}]*white-space: nowrap;/);
  assert.match(css, /#chatBox \.chat-report:focus-visible \{/);
});
