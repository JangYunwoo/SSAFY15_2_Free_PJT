import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');

test('main story and chat share one bounded left HUD column', () => {
  const columnStart = hud.indexOf('<div className="hud-tl">');
  const columnEnd = hud.indexOf('<div className={`hud-map-column', columnStart);
  const story = hud.indexOf('<MainStoryCard', columnStart);
  const chat = hud.indexOf('<ChatBox', columnStart);

  assert.ok(columnStart >= 0 && story > columnStart && chat > story && chat < columnEnd);
  assert.match(css, /\.hud-tl\s*\{[^}]*top:\s*18px;[^}]*bottom:[^;}]+;[^}]*display:\s*flex;[^}]*overflow:\s*hidden;/s);
  assert.match(css, /\.main-story-card\s*\{[^}]*min-height:\s*0;[^}]*flex:\s*0 1 auto;[^}]*overflow:\s*hidden;/s);
  assert.match(css, /\.main-story-card #main-story-card-content\s*\{[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s);
  assert.match(css, /#chatBox\s*\{[^}]*position:\s*static;[^}]*margin-top:\s*auto;[^}]*flex:\s*0 0 auto;/s);
});

test('driving exit prompt sits above the speedometer on desktop and mobile', () => {
  assert.match(hud, /id="prompt" className=\{driving \? 'driving' : undefined\}/);
  assert.match(css, /#prompt\.driving\s*\{\s*bottom:\s*168px;\s*\}/);
  assert.match(css, /@media \(max-width:\s*760px\)[\s\S]*?#hud #prompt\.driving\s*\{\s*bottom:\s*148px;\s*\}/);
});
