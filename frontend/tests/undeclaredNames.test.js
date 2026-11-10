// @covers frontend/src/ .js .jsx .mjs
// 선언 안 된 이름 검사: 빌드(vite)도 다른 테스트도 못 잡는 "import · const 가 빠진 이름" 을 소스 전체에서 찾는다.
//  2026-11-06 master 를 develop 에 역머지하며 충돌을 한쪽으로 고르다 WorldHud 의 children · i18n import · MainStoryCard 의 label 이 빠져
//  로그인하자마자 React 가 통째로 죽고 배경(하늘색)만 남았다. 빌드와 테스트는 모두 통과했다.
//  이 테스트는 frontend/src 가 바뀌는 모든 MR(야간 develop → master 승격 MR 포함)에서 돌아 그런 머지를 막는다.
//  파서: @babel/core (@vitejs/plugin-react 가 쓰는 것 그대로 · 새 의존성 없음)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parseSync, traverse } from '@babel/core';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'src');

// 브라우저 · 자바스크립트 기본 전역. 대문자 이름(클래스 · 생성자)은 @babel/helper-globals 목록, 소문자는 여기서 직접.
const GLOBALS = new Set([
  ...Object.getOwnPropertyNames(globalThis),
  ...require('@babel/helper-globals/data/builtin-lower.json'),
  ...require('@babel/helper-globals/data/builtin-upper.json'),
  ...require('@babel/helper-globals/data/browser-upper.json'),
  'arguments', 'window', 'document', 'navigator', 'location', 'history', 'screen', 'localStorage', 'sessionStorage', 'indexedDB', 'caches',
  'alert', 'confirm', 'prompt', 'open', 'close', 'focus', 'blur', 'print', 'getComputedStyle', 'matchMedia', 'requestAnimationFrame',
  'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'innerWidth', 'innerHeight', 'outerWidth', 'outerHeight',
  'devicePixelRatio', 'scrollX', 'scrollY', 'scrollTo', 'visualViewport', 'speechSynthesis', 'webkitAudioContext', 'createImageBitmap',
  'addEventListener', 'removeEventListener', 'dispatchEvent', 'self', 'top', 'parent', 'opener', 'frames', 'origin', 'isSecureContext',
  'reportError', 'postMessage', 'external', 'event', 'name', 'status', 'length', 'onerror',
]);

// .ts 는 빼고 봄: Babel 은 타입 이름을 전역으로 세어 오탐이 나고, TypeScript 쪽은 타입 검사가 같은 일을 함
const SOURCE = new Set(['.js', '.jsx', '.mjs']);
const files = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : SOURCE.has(extname(name)) ? [path] : [];
});

export function undeclaredNames(code, filename) {
  const ast = parseSync(code, { filename, sourceType: 'module', babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
  const found = [];
  traverse(ast, {
    Program(path) {
      for (const [name, node] of Object.entries(path.scope.globals)) {
        if (!GLOBALS.has(name)) found.push(`${name}:${node.loc?.start.line ?? '?'}`);
      }
    },
  });
  return found;
}

test('검사기가 빠진 import · 매개변수 · 선언을 찾아낸다', () => {
  assert.deepEqual(undeclaredNames("export default function Hud({ engine }) { return <i>{children}</i>; }", 'a.jsx'), ['children:1']);
  assert.deepEqual(undeclaredNames("import { useUi } from './ui.js';\nexport const A = () => { const { t } = useI18n(); return useUi(t); };", 'a.jsx'), ['useI18n:2']);
  assert.deepEqual(undeclaredNames("const f = (x) => { if (x) set({ tutorial }); };", 'a.js'), ['set:1', 'tutorial:1']);
  assert.deepEqual(undeclaredNames("import { a } from './a.js';\nconst b = window.innerWidth + a; function g() { return arguments.length + b; }\nexport { g };", 'a.js'), []);
});

test('frontend/src 의 모든 파일에 선언 안 된 이름이 없다', () => {
  const problems = files(src).flatMap((path) => {
    const names = undeclaredNames(readFileSync(path, 'utf8'), path);
    return names.length ? [`${relative(root, path).replaceAll('\\', '/')}: ${names.join(', ')}`] : [];
  });
  assert.deepEqual(problems, [], `선언 안 된 이름 (import · 매개변수 · const 가 빠졌는지 확인, 브라우저 전역이면 GLOBALS 에 추가):\n${problems.join('\n')}`);
});
