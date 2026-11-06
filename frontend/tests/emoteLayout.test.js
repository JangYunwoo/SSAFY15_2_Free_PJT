import test from 'node:test';
import assert from 'node:assert/strict';
import { emoteOrderStorageKey, loadEmoteOrder, normalizeEmoteOrder, saveEmoteOrder, swapEmoteOrder } from '../src/game/emoteLayout.js';

const memoryStorage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

test('감정표현 배치는 계정별 키에 저장되고 다른 사용자와 섞이지 않음', () => {
  const storage = memoryStorage(), ids = ['clap', 'dance', 'sobad'];
  saveEmoteOrder(storage, 'user-a', ['sobad', 'clap', 'dance']);
  saveEmoteOrder(storage, 'user-b', ['dance', 'sobad', 'clap']);
  assert.deepEqual(loadEmoteOrder(storage, 'user-a', ids), ['sobad', 'clap', 'dance']);
  assert.deepEqual(loadEmoteOrder(storage, 'user-b', ids), ['dance', 'sobad', 'clap']);
  assert.notEqual(emoteOrderStorageKey('user-a'), emoteOrderStorageKey('user-b'));
});

test('저장된 배치는 삭제된 id를 버리고 새 id를 뒤에 붙임', () => {
  assert.deepEqual(normalizeEmoteOrder(['clap', 'dance', 'sobad'], ['gone', 'sobad', 'sobad', 'clap']), ['sobad', 'clap', 'dance']);
  assert.deepEqual(normalizeEmoteOrder(['clap', 'dance'], null), ['clap', 'dance']);
});

test('길게 눌러 고른 항목과 목표 칸의 위치를 교환함', () => {
  assert.deepEqual(swapEmoteOrder(['clap', 'dance', 'sobad'], 'sobad', 'clap'), ['sobad', 'dance', 'clap']);
  assert.deepEqual(swapEmoteOrder(['clap', 'dance'], 'missing', 'clap'), ['clap', 'dance']);
});

test('더보기의 bad 와 빠른 버튼의 박수도 같은 전체 배치에서 교환됨', () => {
  const ids = ['wave', 'heart', 'laugh', 'wow', 'clap', 'dance', 'sobad'];
  const swapped = swapEmoteOrder(ids, 'sobad', 'clap');
  assert.deepEqual(swapped.slice(0, 4), ['wave', 'heart', 'laugh', 'wow']);
  assert.deepEqual(swapped.slice(4), ['sobad', 'dance', 'clap']);
  const crossSlot = swapEmoteOrder(ids, 'sobad', 'wave');
  assert.equal(crossSlot[0], 'sobad', 'bad 가 빠른 첫 칸으로 옮겨짐');
  assert.equal(crossSlot.at(-1), 'wave', '기존 빠른 버튼은 bad 자리로 옮겨짐');
});
