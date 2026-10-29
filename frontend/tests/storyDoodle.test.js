import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('first doodle offers three starter drawings and keeps later separate from completion', () => {
  const source = read('../src/components/StoryDoodle.jsx');
  assert.match(source, /addTemplate\('face'\)/);
  assert.match(source, /addTemplate\('star'\)/);
  assert.match(source, /addTemplate\('heart'\)/);
  assert.match(source, /<DrawCanvas[^>]*vehicleGuide=\{false\}[^>]*square/);

  const later = source.slice(source.indexOf('const later'), source.indexOf('const finish'));
  assert.match(later, /storyDoodle: null/);
  assert.doesNotMatch(later, /firstDoodle|thumbnailDataUrl/);

  const finish = source.slice(source.indexOf('const finish'), source.indexOf('return <div'));
  assert.match(finish, /board\.isEmpty\(\)/);
  assert.match(finish, /thumbnailDataUrl\(await board\.toBlob\(\)\)/);
  assert.match(finish, /mainStory\.firstDoodle\(thumbnail\)/);
});

test('drawing board exposes templates without baking the guide into the PNG', () => {
  const source = read('../src/components/DrawCanvas.jsx');
  assert.match(source, /onReady\?\.\(\{ toBlob, measure, isEmpty:[^}]*addTemplate \}\)/);
  assert.match(source, /const doodleStrokes =|function doodleStrokes/);
  assert.match(source, /const w = square \? H : W, h = H/);
  const repaint = source.slice(source.indexOf('const repaint'), source.indexOf('useEffect(() => { repaint'));
  assert.doesNotMatch(repaint, /draw-guide|CAR_BODY|SQUARE_GUIDE/);
});

test('local NPC completion opens the doodle and Escape only closes it', () => {
  const engine = read('../src/game/engine.js');
  assert.match(engine, /snapshot\?\.currentStep === 'FIRST_DOODLE'[\s\S]*openStoryDoodle/);
  assert.match(engine, /if \(ui\.get\(\)\.storyDoodle\)[\s\S]*storyDoodle: null/);
  assert.match(engine, /openStoryDoodle/);
  assert.match(engine, /closeStoryDoodle/);
});
