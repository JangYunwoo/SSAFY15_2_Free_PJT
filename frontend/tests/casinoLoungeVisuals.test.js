import test from 'node:test';
import assert from 'node:assert/strict';
import { dicePips, cardPips } from '../src/components/casinoLounge/visualLayout.js';

test('visible die pips exactly match each engine result without duplicate pips', () => {
  for(let value=1;value<=6;value++) {
    const pips=dicePips(value);
    assert.equal(pips.length,value);
    assert.equal(new Set(pips.map(p=>p.join(','))).size,value);
    assert.ok(pips.every(([x,y])=>x>0&&x<100&&y>0&&y<100));
  }
  assert.deepEqual(dicePips(0),[]);
  assert.deepEqual(dicePips(7),[]);
});
test('number cards display their exact pip count; ace has one, court uses illustrations', () => {
  for(let rank=0;rank<9;rank++) {
    const pips=cardPips(rank);
    assert.equal(pips.length,rank+2);
    assert.equal(new Set(pips.map(p=>p.join(','))).size,pips.length);
  }
  assert.equal(cardPips(12).length,1);
  for(const rank of [9,10,11]) assert.deepEqual(cardPips(rank),[]);
});
