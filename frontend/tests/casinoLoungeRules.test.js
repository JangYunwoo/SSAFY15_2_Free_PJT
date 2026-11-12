import test from 'node:test';
import assert from 'node:assert/strict';
import { WHEEL_ORDER, removeBet, rouletteColor, validateBets } from '../src/game/casinoLounge/rules.js';

const bet=(target,amount=100)=>({target,amount});
test('removing a selected amount affects only its target, even across mixed chips',()=>{
  const draft=[bet('red',100),bet('black',50),bet('red',10),bet('red',50)];
  assert.deepEqual(removeBet(draft,'red',70),[bet('red',90),bet('black',50)]);
  assert.deepEqual(removeBet(draft,'red',1000),[bet('black',50)]);
  assert.deepEqual(removeBet(draft,'odd',50),draft);
  assert.deepEqual(draft,[bet('red',100),bet('black',50),bet('red',10),bet('red',50)]);
  assert.deepEqual(validateBets('roulette',removeBet(draft,'red',70),140),[bet('red',90),bet('black',50)]);
});
test('European wheel contains each number once and canonical colors',()=>{
  assert.deepEqual([...WHEEL_ORDER].sort((a,b)=>a-b),Array.from({length:37},(_,i)=>i));
  assert.equal(rouletteColor(0),'green');
  assert.equal(WHEEL_ORDER.filter(n=>rouletteColor(n)==='red').length,18);
  assert.equal(WHEEL_ORDER.filter(n=>rouletteColor(n)==='black').length,18);
  assert.equal(rouletteColor(17),'black');assert.equal(rouletteColor(32),'red');
});
test('bet boundary rejects invalid units, unsafe totals, targets and insufficient balance',()=>{
  for(const args of [['sicbo',[bet('small',1.5)]],['roulette',[bet('number:37')]],['blackjack',[bet('hand',500)],400],['baccarat',[bet('tie',100.5)]]])assert.throws(()=>validateBets(...args));
  assert.deepEqual(validateBets('sicbo',[bet('small',10),bet('small',50)],60),[bet('small',60)]);
  assert.throws(()=>validateBets('sicbo',[bet('small',0)]));
  assert.deepEqual(validateBets('blackjack',[bet('hand',1),bet('hand',10)],11),[bet('hand',11)],'blackjack takes single chips');
  assert.throws(()=>validateBets('blackjack',[bet('hand',0)]));
  for(const [game,target] of [['sicbo','small'],['roulette','red'],['baccarat','player']])assert.deepEqual(validateBets(game,[bet(target,1)]),[bet(target,1)]);
  assert.deepEqual(validateBets('sicbo',[bet('small'),bet('small',200)],300),[bet('small',300)]);
  assert.deepEqual(validateBets('sicbo',[bet('small',2000),bet('small',3000)],5000),[bet('small',5000)]);
  assert.throws(()=>validateBets('sicbo',[bet('small',9007199254740900),bet('big',100)]));
  assert.throws(()=>validateBets('roulette',[bet('number:0',300000000000000)]));
});
test('more than 100 chip clicks serialize as one wager per target',()=>{
  const draft=Array.from({length:101},()=>bet('red',1000));
  assert.deepEqual(validateBets('roulette',draft,101000),[bet('red',101000)]);
  assert.equal(draft.length,101);
});
