import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeNotices, noticeText } from '../src/game/gameNotices.js';

const noticesSource = readFileSync(new URL('../src/components/PhoneNotices.jsx', import.meta.url), 'utf8');

const n = (id) => ({ id, kind: 'LOTTO', title: `공지 ${id}`, body: '' });

test('바로 온 공지와 밀린 공지가 섞여도 id 순서 · 한 번씩', () => {
  const live = mergeNotices([], [n(7)]);
  const all = mergeNotices(live, [n(3), n(5), n(7)]);
  assert.deepEqual(all.map((x) => x.id), [3, 5, 7]);
});

test('이상한 공지는 버림', () => {
  assert.deepEqual(mergeNotices([], [null, { id: 'x', title: 'a' }, { id: 2 }]), []);
});

test('이미 띄운 공지는 다시 줄 서지 않음', () => {
  assert.deepEqual(mergeNotices([], [n(3), n(5)], new Set([3])).map((x) => x.id), [5]);
});

test('알림 한 줄: 아이콘 · 제목 · 본문', () => {
  assert.equal(noticeText({ id: 1, kind: 'LOTTO', title: '로또 12회 추첨 결과', body: '당첨 번호 1 · 2' }), '🎱 로또 12회 추첨 결과 · 당첨 번호 1 · 2');
  assert.equal(noticeText({ id: 2, kind: 'NEW_ITEM', title: '상점에 새 물건이 들어왔어요', body: '' }), '🛍️ 상점에 새 물건이 들어왔어요');
  assert.equal(noticeText({ id: 3, kind: 'ETC', title: '안내', body: '' }), '📢 안내');
});

test('폰 공지는 목록을 누르면 전체 본문 읽기 창을 연다', () => {
  assert.match(noticesSource, /onClick=\{\(\) => open\(n\)\}/);
  assert.match(noticesSource, /reading && <NoticeReader/);
  assert.match(noticesSource, /<dialog[\s\S]*mail-reader-body[\s\S]*notice\.body/);
});
