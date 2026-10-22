import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { sha256Js, sha256Hex, randomId } from '../src/lib/secureCrypto.js';

const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');

test('JS SHA-256 이 표준 해시와 같다 (IP 로 접속한 http 대비)', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 70000]) {
    const data = Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7) & 255);
    assert.equal(hex(sha256Js(data)), createHash('sha256').update(data).digest('hex'), `길이 ${n}`);
  }
});

test('crypto.subtle 이 없어도 sha256Hex · randomId 가 동작', async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: (a) => saved.get ? saved.get.call(globalThis).getRandomValues(a) : saved.value.getRandomValues(a) }, configurable: true });
  try {
    assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const id = randomId();
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.notEqual(randomId(), id);
  } finally { Object.defineProperty(globalThis, 'crypto', saved); }
});
