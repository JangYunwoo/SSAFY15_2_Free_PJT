import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');

test('chat stays outside the story sidebar · clock heads the top-left column', () => {
  const columnStart = hud.indexOf('<div className="hud-tl">');
  const columnEnd = hud.indexOf('<div className={`hud-map-column', columnStart);
  const bang = hud.indexOf('<QuestBang', columnStart); // 새 퀘스트 1차: 옛 메인 미션 카드 대신 오른쪽(지도 열) ❗
  const chat = hud.indexOf('<ChatBox', columnStart);
  const clock = hud.indexOf('<div id="clock" className={`hud-where', columnStart); // 주민 목록 시트가 열리면 residents-open 이 붙음
  const menu = hud.indexOf('<HudMenu ', columnStart);

  assert.ok(columnStart >= 0 && bang > columnEnd, '편지 ❗ 는 왼쪽 열이 아니라 오른쪽 지도 열');
  // 왼쪽 위 메인 미션 카드는 없음 · MainStoryCard 는 콘텐츠 스탬프 창(미션 숨김)으로만 뜸
  assert.doesNotMatch(hud, /<MainStoryCard engine=\{engine\}(?! hideMission)/, '미션 카드로 쓰는 MainStoryCard 는 없음');
  assert.match(hud, /passportOpen && <MainStoryCard engine=\{engine\} hideMission \/>/, '스탬프 창만');
  assert.ok(chat > columnEnd, 'a tall story/menu must not clip the chat input');
  assert.ok(clock > columnStart && clock < menu, 'time · location card sits above the menu');
  assert.doesNotMatch(hud.slice(columnEnd), /id="clock"/, 'no second bottom-left clock');
  const sidebarRule = css.match(/\.hud-tl\s*\{([^}]+)\}/)[1];
  assert.doesNotMatch(sidebarRule, /overflow:\s*hidden/);
  assert.match(css, /#chatBox\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*18px;/s);
  assert.match(css, /@media \(max-width:\s*760px\)\s*\{\s*#chatBox\s*\{\s*bottom:\s*12px;/);
  assert.match(css, /\.main-story-card #main-story-card-content\s*\{[^}]*overflow-y:\s*auto;/s);
});

test('driving exit prompt sits above the speedometer on desktop and mobile', () => {
  assert.match(hud, /id="prompt" className=\{driving \? 'driving' : undefined\}/);
  assert.match(css, /#prompt\.driving\s*\{\s*bottom:\s*168px;\s*\}/);
  assert.match(css, /@media \(max-width:\s*760px\)[\s\S]*?#hud #prompt\.driving\s*\{\s*bottom:\s*148px;\s*\}/);
});


test('open chat send controls stay above the phone launcher on narrow screens', () => {
  const phoneZ = Number(css.match(/#phoneBtn\s*\{[^}]*z-index:\s*(\d+)/)[1]);
  const chatZ = Number(css.match(/#chatBox\.open\s*\{[^}]*z-index:\s*(\d+)/)[1]);
  assert.ok(chatZ > phoneZ, 'the phone launcher must not intercept the send button');
});


test('battle royale is not in the island menu (enter from the Hongdae playground)', () => {
  const menu = hud.indexOf('<HudMenu ');
  const nav = hud.indexOf('<nav className="hud-menu-items"', menu);
  const end = hud.indexOf('</nav>', nav);
  assert.ok(menu >= 0 && nav > menu && end > nav);
  assert.doesNotMatch(hud.slice(nav, end), /openBattleRoyale|배틀로얄/);
  assert.doesNotMatch(hud, /hud-battle-launch/);
});
