import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React, { useEffect, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transform } from 'esbuild';
import { i18n, useI18n } from '../src/i18n.js';
i18n.set('ko');

const source = await readFile(new URL('../src/components/casinoLounge/CasinoLounge.jsx', import.meta.url), 'utf8');
const { code } = await transform(source.replace(/^import .*;\r?\n/gm, '').replace(/^export (?:default )?/gm, ''), { loader: 'jsx', jsx: 'transform' });
const CasinoLounge = new Function('React', 'useEffect', 'useRef', 'useState', 'createPortal', 'document', 'ObsidianCard', 'i18n', 'useI18n', 'CasinoExchangeButton', `${code}; return CasinoLounge;`)(React, useEffect, useRef, useState, children => children, { body: {} }, null, i18n, useI18n, () => null);

test('initial connection presents a labelled loading dialog without empty lobby controls', () => {
  const html = renderToStaticMarkup(React.createElement(CasinoLounge));
  assert.match(html, /<dialog[^>]*aria-label="카지노 연결 중"/);
  assert.match(html, /role="status"[^>]*>지갑과 경기 기록을 확인하고 있어요/);
  assert.match(html, /<button aria-label="닫기"/);
  assert.doesNotMatch(html, /오늘의 테이블을 골라요|라운지에 연결할 수 없어요/);
});
