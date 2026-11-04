import test from 'node:test';
import assert from 'node:assert/strict';
import { IslandNet } from '../src/game/net.js';

test('duplicate disconnect blocks mode changes from reopening the old tab until a new login', () => {
  let opened = 0, displaced = 0;
  let net;
  try {
    net = new IslandNet({ hello: () => ({}), pose: () => ({}), on: { duplicate: () => displaced++ } });
    net.connect = () => { opened++; };
    net.receive({ t: 'bye', reason: 'duplicate', message: '다른 창에서 접속했어요' });
    assert.equal(displaced, 1);
    net.open();
    assert.equal(opened, 0);
    net.resetDuplicate();
    net.open();
    assert.equal(opened, 1);
    net.close();
  } finally {
    net?.close();
  }
});
