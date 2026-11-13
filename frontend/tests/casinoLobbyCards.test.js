import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { transform } from 'esbuild';
import { i18n } from '../src/i18n.js';
i18n.set('ko');

const source = await readFile(new URL('../src/components/casinoLounge/CasinoLounge.jsx', import.meta.url), 'utf8');
const { code } = await transform(source.replace(/^import .*;\r?\n/gm, '').replace(/^export (?:default )?/gm, ''), { loader: 'jsx', jsx: 'transform' });
const CasinoLobby = new Function('React', 'ObsidianCard', 'i18n', 'useI18n', `${code}; return CasinoLobby;`)(React, null, i18n, () => ({ t: i18n.t }));

function descendants(element) {
  if (!React.isValidElement(element)) return [];
  return [element, ...React.Children.toArray(element.props.children).flatMap(descendants)];
}

test('holdem and marble cards omit decorative suit and numbered badges', () => {
  const cards = descendants(CasinoLobby({ snapshot: {}, onChoose() {}, onChooseExternal() {} }));
  assert.equal(cards.filter(element => element.props.className === 'cl-card-table-mark').length, 0);
});

test('each lobby card is the only game control and selects its game by click or keyboard', () => {
  const chosen = [];
  const elements = descendants(CasinoLobby({ snapshot: {}, onChoose: game => chosen.push(game), onChooseExternal: game => chosen.push(game) }));
  const cards = elements.filter(element => element.props.role === 'button');
  assert.equal(cards.length, 6);
  assert.equal(elements.filter(element => element.type === 'button').length, 0);
  for (const [index, game] of ['sicbo', 'roulette', 'baccarat', 'blackjack', 'poker', 'marble'].entries()) {
    const card = cards[index];
    assert.equal(card.props['data-testid'], `game-${game}`);
    assert.equal(card.props.tabIndex, 0);
    assert.match(card.props['aria-label'], /플레이$/);
    card.props.onClick();
    for (const key of ['Enter', ' ']) {
      let prevented = false;
      card.props.onKeyDown({ key, repeat: false, preventDefault() { prevented = true; } });
      assert.equal(prevented, true);
    }
    const beforeIgnoredKeys = chosen.length;
    for (const event of [{ key: 'Escape' }, { key: 'Enter', repeat: true }, { key: ' ', repeat: true }]) {
      card.props.onKeyDown({ ...event, preventDefault() {} });
    }
    assert.equal(chosen.length, beforeIgnoredKeys);
    assert.deepEqual(chosen.slice(-3), [game, game, game]);
  }
});


 test('disabled cards prevent click and keyboard navigation while a round or request is active', () => {
  const chosen=[];
  for (const disabled of [true, false]) {
    const cards=descendants(CasinoLobby({snapshot:{},disabled,onChoose:id=>chosen.push(id),onChooseExternal:id=>chosen.push(id)})).filter(e=>e.props.role==='button');
    const before=chosen.length;
    for(const card of cards){card.props.onClick();card.props.onKeyDown({key:'Enter',preventDefault(){}});}
    assert.equal(chosen.length-before,disabled?0:12);
    assert.ok(cards.every(card=>card.props.tabIndex===(disabled?-1:0)));
  }
 });
 test('disconnected lounge blocks solo bets but keeps separate table destinations available',()=>{
  const solo=[],tables=[];
  const cards=descendants(CasinoLobby({snapshot:null,onChoose:id=>solo.push(id),onChooseExternal:id=>tables.push(id)})).filter(e=>e.props.role==='button');
  cards.forEach(card=>card.props.onClick());
  assert.deepEqual(solo,[]);
  assert.deepEqual(tables,['poker','marble']);
 });

 test('standalone lobby explains that table destinations require the casino building',()=>{
  const chosen=[];
  const cards=descendants(CasinoLobby({snapshot:{},onChoose:id=>chosen.push(id)})).filter(e=>e.props.role==='button');
  const tables=cards.slice(4);
  for(const card of tables){
    assert.equal(card.props['aria-disabled'],true);
    assert.equal(card.props.tabIndex,-1);
    assert.ok(descendants(card).some(e=>e.props.children==='카지노 건물 안에서 이용'));
    card.props.onClick();
  }
  assert.deepEqual(chosen,[]);
 });
 test('lobby routes four solo choices and two table choices to their separate destinations',()=>{
  const solo=[],tables=[];
  const cards=descendants(CasinoLobby({snapshot:{},onChoose:id=>solo.push(id),onChooseExternal:id=>tables.push(id)})).filter(e=>e.props.role==='button');
  cards.forEach(card=>card.props.onClick());
  assert.deepEqual(solo,['sicbo','roulette','baccarat','blackjack']);
  assert.deepEqual(tables,['poker','marble']);
 });

function textOf(element) {
  if (typeof element === 'string' || typeof element === 'number') return String(element);
  if (!React.isValidElement(element)) return '';
  return React.Children.toArray(element.props.children).map(textOf).join(' ');
}
test('image-first lobby omits history and wallet footer while describing table capacity and real action limits', () => {
  const lobby = CasinoLobby({snapshot:{history:{sicbo:[{visible:{dice:[6,6,6]},game:'sicbo'}]}},onChoose(){},onChooseExternal(){}});
  const text = textOf(lobby);
  assert.doesNotMatch(text, /6 · 6 · 6|아직 기록|참가 시|공통 지갑|현금 구매|돌려받아요/);
  assert.equal(descendants(lobby).filter(e=>e.props.className==='cl-game-art').length,6);
  assert.equal((text.match(/최대 6명/g)||[]).length,1);
  assert.match(text,/약 60~180초 · 제한 시간 30초/);
  assert.match(text,/2~4명 · 냥 \/ 칩 선택/);
  assert.match(text,/약 4~8분 · 제한 시간 10초/);
});
const ResultPanel = new Function('React', 'ObsidianCard', 'i18n', 'useI18n', `${code}; return ResultPanel;`)(React, null, i18n, () => ({ t: i18n.t }));
test('settlement actions share a footer with the optional per-area breakdown', () => {
  const calls=[];
  const panel=ResultPanel({round:{id:'r1',game:'sicbo',visible:{dice:[1,2,4]},wagerTotal:100,payoutTotal:0,net:-100,balanceAfter:900,settlement:[]},onRepeat:()=>calls.push('repeat'),onNew:()=>calls.push('new'),onOther:()=>calls.push('other'),onExit:()=>calls.push('exit')});
  const footer=descendants(panel).find(e=>e.props.className==='cl-result-footer');
  assert.ok(footer);
  assert.ok(descendants(footer).some(e=>e.type==='summary'&&textOf(e)==='영역별 정산 보기 (수수료 차감 전)'));
  const actions=descendants(footer).filter(e=>e.type==='button');
  actions.forEach(button=>button.props.onClick());
  assert.deepEqual(calls,['repeat','new','other','exit']);
  assert.match(textOf(panel),/순손실/);
});
const ChipSelector = new Function('React', 'ObsidianCard', 'i18n', 'useI18n', `${code}; return ChipSelector;`)(React, null, i18n, () => ({ t: i18n.t }));
test('chip selector offers the requested denominations and reports the selected amount', () => {
  const chosen=[];
  const buttons=descendants(ChipSelector({selected:100,onSelect:value=>chosen.push(value),disabled:false})).filter(e=>e.type==='button');
  assert.deepEqual(buttons.map(button=>textOf(button).replace(' ✓','')),['1','10','50','100','1,000']);
  assert.deepEqual(buttons.map(button=>button.props['aria-pressed']),[false,false,false,true,false]);
  buttons.forEach(button=>button.props.onClick());
  assert.deepEqual(chosen,[1,10,50,100,1000]);
  assert.ok(descendants(ChipSelector({selected:10,onSelect(){},disabled:true})).filter(e=>e.type==='button').every(button=>button.props.disabled));
  const blackjack=descendants(ChipSelector({chips:[1,10,50,100,1000],selected:10,onSelect(){},disabled:false})).filter(e=>e.type==='button');
  assert.deepEqual(blackjack.map(button=>textOf(button).replace(' ✓','')),['1','10','50','100','1,000'],'blackjack adds a single chip');
  assert.deepEqual(blackjack.map(button=>button.props['aria-pressed']),[false,true,false,false,false],'blackjack starts on the 10 chip');
  assert.match(blackjack[0].props.className,/chip-one/);
  assert.match(blackjack[1].props.className,/chip-0/,'existing chips keep their colours');
});

test('chosen chip survives reopening and invalid or inaccessible storage falls back to one', () => {
  const {loadSelectedChip,saveSelectedChip}=new Function('React','ObsidianCard','i18n','useI18n',`${code}; return {loadSelectedChip,saveSelectedChip};`)(React,null,i18n,()=>({t:i18n.t}));
  let value=null; const storage={getItem:()=>value,setItem:(_key,v)=>{value=v;}};
  assert.equal(loadSelectedChip(storage),1); saveSelectedChip(storage,500); assert.equal(loadSelectedChip(storage),1);
  saveSelectedChip(storage,50); assert.equal(loadSelectedChip(storage),50); value='999'; assert.equal(loadSelectedChip(storage),1);
  const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}}; assert.equal(loadSelectedChip(blocked),1); assert.doesNotThrow(()=>saveSelectedChip(blocked,10));
});


test('marble card uses the supplied Seoul illustration without cropping', async () => {
  const tree = CasinoLobby({ snapshot: {}, onChoose() {}, onChooseExternal() {} });
  const card = descendants(tree).find(e => e.props['data-testid'] === 'game-marble');
  const art = descendants(card).find(e => e.props.className === 'oa-game-icon');
  assert.equal(art.props.style.backgroundSize, 'contain');
  assert.equal(art.props.style.backgroundImage, 'url(/assets/casino-obsidian/marble-seoul.webp)');
  const asset = await readFile(new URL('../public/assets/casino-obsidian/marble-seoul.webp', import.meta.url));
  assert.equal(asset.toString('ascii', 8, 12), 'WEBP');
});
