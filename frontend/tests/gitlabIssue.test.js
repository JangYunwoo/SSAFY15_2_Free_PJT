import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gitlabIssueText, inert, fenced } from '../admin/gitlabIssue.js';

const ticket = (over = {}) => ({
  id: '00000000-0000-0000-0000-000000000001', category: 'BUG', status: 'TRIAGED', reporter: 'tester',
  createdAt: '2026-10-25T00:00:00Z', title: '차가 멈춰요', body: '벽에 박으면 멈춤', context: {}, ...over,
});

/** 코드 블록 밖에서 줄 맨 앞이 / 이거나, 멘션이 살아 있는 줄 */
function liveLines(md) {
  const out = [];
  let fence = null;
  for (const line of md.split('\n')) {
    const m = line.match(/^(`{3,})/);
    if (m && (!fence || m[1].length >= fence.length)) { fence = fence ? null : m[1]; continue; }
    if (fence) continue;
    if (/^\s*\//.test(line) || /@[A-Za-z]/.test(line)) out.push(line);
  }
  return out;
}

test('quick actions and mentions in the user body stay inside a code block', () => {
  const md = gitlabIssueText(ticket({ body: '재현\n/label ~qa::good\n/close\n@all 봐주세요' }));
  assert.deepEqual(liveLines(md), []);
  assert.ok(md.includes('/label ~qa::good'), 'text is kept, just inert');
});

test('a body with its own ``` fence cannot break out', () => {
  const md = gitlabIssueText(ticket({ body: 'a\n```\n/close\n```\n@all' }));
  assert.deepEqual(liveLines(md), []);
  assert.equal(fenced('x ````` y')[0], '``````');
});

test('one-line fields cannot start a new line or mention anyone', () => {
  const md = gitlabIssueText(ticket({ title: 'hi\n/close @all', reporter: '@root', context: { build: 'b\n/assign @me', place: 'world' } }));
  assert.deepEqual(liveLines(md), []);
  assert.equal(inert('a\r\n/close'), 'a /close');
});

test('console errors are fenced too', () => {
  const md = gitlabIssueText(ticket({ context: { errors: ['TypeError x', '/close', '```'] } }));
  assert.deepEqual(liveLines(md), []);
});
