import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('완공 후 기존 복귀 버튼을 화면 아래 가운데로 옮기고 작업 안내를 숨긴다',async()=>{
  const source=await readFile(new URL('../src/constructionGame.js',import.meta.url),'utf8');
  const css=await readFile(new URL('../src/constructionLab.css',import.meta.url),'utf8');
  assert.match(source,/returnToIsland\?\.classList\.toggle\('lab-exit-complete',state.done\)/);
  assert.match(source,/root\.classList\.toggle\('is-complete',state.done\)/);
  const rule=css.match(/\.construction-game button\.lab-exit-complete\{([^}]+)\}/)?.[1]||'';
  assert.match(rule,/position:fixed/);assert.match(rule,/left:50%/);assert.match(rule,/bottom:max\(24px,env\(safe-area-inset-bottom\)\)/);
  assert.match(rule,/translateX\(-50%\)/);assert.match(css,/\.is-complete \.lab-legend\{display:none\}/);
});
