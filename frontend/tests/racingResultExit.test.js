// @covers frontend/src/racing/center/RacingCenter.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/racing/center/RacingCenter.ts', import.meta.url), 'utf8');

test('레이싱 결과의 서울섬 복귀는 센터를 닫고 섬 복귀 콜백을 호출한다', () => {
  assert.match(source, /private leaveToIsland\(\): void \{\s*this\.close\(\);\s*this\.opts\.onExit\(\);\s*\}/);
  assert.match(source, /act === 'island'\) \{ if \(this\.opts\.companion\) this\.endCompanion\(\); else this\.leaveToIsland\(\); \}/);
});

test('일반·랭크·멀티 결과 화면은 모두 서울섬 복귀 버튼을 제공한다', () => {
  const normal = source.slice(source.indexOf('private resultBody'), source.indexOf('private readonly onClick'));
  const ranked = source.slice(source.indexOf('private rankedResultBody'), source.indexOf('private openRanking'));
  const net = source.slice(source.indexOf('private netResultBody'), source.indexOf('\n}\n\n/** 맵 id'));

  assert.match(normal, /data-act="island">서울섬으로 돌아가기/);
  assert.match(ranked, /data-act="island">서울섬으로 돌아가기/g);
  assert.match(net, /data-act="island">서울섬으로 돌아가기/);
  assert.doesNotMatch(net, /data-act="lleave">나가기/);
});
