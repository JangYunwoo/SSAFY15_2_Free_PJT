import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { JUA_TEXT, FALLBACK_TEXT } from '../src/data/gameGlyphs.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const css = read('../public/fonts/game-fonts.css');
const faces = [...css.matchAll(/@font-face\{([^}]*)\}/g)].map(([, body]) => ({
  family: body.match(/font-family:'([^']+)'/)[1],
  src: body.match(/url\('\.\/([^']+)'\)/)[1],
  range: body.match(/unicode-range:([^;]+)/)[1],
}));
const codepoints = (range) => range.split(',').flatMap((part) => {
  const [a, b = a] = part.trim().replace(/^U\+/i, '').split('-');
  const lo = parseInt(a, 16), hi = parseInt(b, 16);
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
});
const covered = (family) => new Set(faces.filter((f) => f.family === family).flatMap((f) => codepoints(f.range)));

test('한글 11,172자 전부: 주아 + Gothic A1(주아에 없는 글자)가 빠짐없이 · 고운돋움도 전부', () => {
  const jua = covered('Jua'), fallback = covered('Gothic A1'), gowun = covered('Gowun Dodum');
  for (let c = 0xac00; c <= 0xd7a3; c++) {
    assert.ok(jua.has(c) || fallback.has(c), `U+${c.toString(16)} ${String.fromCharCode(c)}`);
    assert.ok(gowun.has(c), `고운돋움 U+${c.toString(16)}`);
  }
  for (const ch of '쎄뷁똠햏쓩꽥뙇쀍') assert.ok(jua.has(ch.codePointAt(0)) || fallback.has(ch.codePointAt(0)), ch);
  // Gothic A1 은 주아에 없는 글자만 (겹치면 쓸데없이 조각을 받음)
  for (const c of fallback) assert.ok(!jua.has(c), `겹침 U+${c.toString(16)}`);
});

test('조각 파일이 모두 있고 글자 범위 조각 (한 파일 통째가 아님)', () => {
  for (const f of faces) assert.ok(existsSync(new URL(`../public/fonts/${f.src}`, import.meta.url)), f.src);
  for (const family of ['Jua', 'Gothic A1', 'Gowun Dodum']) assert.ok(faces.filter((f) => f.family === family).length > 5, family);
  assert.ok(!existsSync(new URL('../public/fonts/jua-regular.woff2', import.meta.url)), '통째 글꼴은 배포하지 않음');
  assert.ok(existsSync(new URL('../public/fonts/Gothic-A1-OFL.txt', import.meta.url)), 'Gothic A1 라이선스 같이 배포');
});

test('글꼴 대체 순서 · 입력칸 글꼴 상속 · 맞춤법 검사 끔 · 캔버스용 미리 받을 글자', () => {
  const style = read('../src/styles/style.css');
  assert.match(style, /--font: 'Jua', 'Gothic A1', 'Gowun Dodum', sans-serif/);
  assert.match(style, /button, input, textarea, select \{ font-family: inherit;/);
  assert.match(read('../index.html'), /<body spellcheck="false">/);
  assert.match(read('../src/game/textures.js'), /FONT = 'Jua, "Gothic A1", "Gowun Dodum", sans-serif'/);
  assert.match(read('../src/game/engine.js'), /document\.fonts\.load\('20px Jua', JUA_TEXT\)/);
  assert.ok(JUA_TEXT.length > 1000 && JUA_TEXT.includes('섬'));
  const jua = covered('Jua');
  for (const ch of JUA_TEXT) assert.ok(jua.has(ch.codePointAt(0)), ch);
  for (const ch of FALLBACK_TEXT) assert.ok(!jua.has(ch.codePointAt(0)), ch);
});
