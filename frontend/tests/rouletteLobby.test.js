import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleRouletteRooms } from '../src/game/rouletteLobby.js';

test('public rooms precede password rooms and each group has the fullest room first', () => {
  const rooms = [
    { id: 'a', name: '비밀 넷', hasPassword: true, count: 4 },
    { id: 'b', name: '공개 둘', hasPassword: false, count: 2 },
    { id: 'c', name: '비밀 셋', hasPassword: true, count: 3 },
    { id: 'd', name: '공개 셋', hasPassword: false, count: 3 },
  ];
  assert.deepEqual(visibleRouletteRooms(rooms).map((room) => room.id), ['d', 'b', 'a', 'c']);
  assert.deepEqual(rooms.map((room) => room.id), ['a', 'b', 'c', 'd'], 'server data is not mutated');
});

test('room title search ignores surrounding spaces and letter case', () => {
  const rooms = [
    { id: 'a', name: 'Crimson Friends', hasPassword: false, count: 1 },
    { id: 'b', name: '다 같이 룰렛', hasPassword: true, count: 2 },
  ];
  assert.deepEqual(visibleRouletteRooms(rooms, ' crimson ').map((room) => room.id), ['a']);
  assert.deepEqual(visibleRouletteRooms(rooms, '룰렛').map((room) => room.id), ['b']);
  assert.deepEqual(visibleRouletteRooms(rooms, '없는방'), []);
});
