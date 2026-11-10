import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { voiceOn, setVoiceOn, subscribeVoice } from '../src/game/npcVoice.js';

// @covers ../src/components/NpcVoiceToggle.jsx
// @covers ../src/components/WorldHud.jsx

test('NPC voice preference persists and menu subscribers follow dialogue toggles without duplicate notifications', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) } });
  let changes = 0;
  const off = subscribeVoice(() => changes++);
  try {
    assert.equal(voiceOn(), true);
    setVoiceOn(false);
    assert.equal(values.get('seoulisland.npcVoice'), 'off');
    assert.equal(voiceOn(), false);
    setVoiceOn(false);
    assert.equal(changes, 1);
    setVoiceOn(true);
    assert.equal(voiceOn(), true);
    assert.equal(changes, 2);
    off(); setVoiceOn(false);
    assert.equal(changes, 2);
  } finally {
    off(); setVoiceOn(true);
    if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete globalThis.localStorage;
  }
});

test('blocked preference writes still turn NPC voice off for the current session', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'on', setItem: () => { throw Error('storage blocked'); } } });
  try { setVoiceOn(false); assert.equal(voiceOn(), false); setVoiceOn(true); assert.equal(voiceOn(), true); }
  finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'on', setItem() {} } });
    setVoiceOn(true);
    if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete globalThis.localStorage;
  }
});

test('menu renders both NPC voice states in Korean and English and keeps its own controls separate from music', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [component, prefs, { i18n }] = await Promise.all(['/src/components/NpcVoiceToggle.jsx', '/src/game/npcVoice.js', '/src/i18n.js'].map((p) => vite.ssrLoadModule(p)));
    const language = i18n.get();
    try {
      for (const [locale, label, onText, offText] of [['ko', 'NPC 음성', '켜짐', '꺼짐'], ['en', 'NPC voice', 'On', 'Off']]) {
        i18n.set(locale);
        for (const on of [true, false]) {
          prefs.setVoiceOn(on);
          const html = renderToStaticMarkup(React.createElement(component.default, { engine: {} }));
          assert.match(html, new RegExp(`aria-pressed="${on}"`));
          assert.ok(html.includes(label) && html.includes(on ? onText : offText));
          assert.match(html, /data-keep-menu/);
        }
      }
    } finally { prefs.setVoiceOn(true); i18n.set(language); }
    const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
    assert.ok(hud.indexOf('<MusicToggle engine={engine} />') < hud.indexOf('<NpcVoiceToggle engine={engine} />'));
    assert.ok(hud.indexOf('<NpcVoiceToggle engine={engine} />') < hud.indexOf('</nav>', hud.indexOf('<MusicToggle engine={engine} />')));
  } finally { await vite.close(); }
});

test('the menu engine action immediately stops both nearby and dialog speech when muted, then enables future speech', () => {
  const source = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const method = source.match(/npcVoiceToggle\(\) \{[^\n]+\}/)?.[0];
  assert.ok(method);
  let on = true, nearby = 0, dialogue = 0, pushed = 0;
  const engine = runInNewContext(`({${method}})`, {
    voiceOn: () => on, setVoiceOn: (value) => { on = value; },
    stopNearbyNpcVoice: () => nearby++, npcSpeaker: { stop: () => dialogue++ }, pushDialog: () => pushed++,
  });
  engine.npcVoiceToggle();
  assert.equal(on, false); assert.equal(nearby, 1); assert.equal(dialogue, 1); assert.equal(pushed, 1);
  engine.npcVoiceToggle();
  assert.equal(on, true); assert.equal(nearby, 1); assert.equal(dialogue, 1); assert.equal(pushed, 2);
});
