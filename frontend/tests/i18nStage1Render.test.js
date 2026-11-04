import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const noHangul = (html, label) => assert.doesNotMatch(html, /[가-힣]/, label);

function withEnglish(i18n, render) {
  const before = i18n.get();
  i18n.set('en');
  try { return render(); }
  finally { i18n.set(before); }
}

test('stage-one entry surfaces render playable English without Korean leakage', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, { ui }, auth, make, session, tutorial] = await Promise.all([
      vite.ssrLoadModule('/src/i18n.js'),
      vite.ssrLoadModule('/src/game/ui.js'),
      vite.ssrLoadModule('/src/components/AuthScreen.jsx'),
      vite.ssrLoadModule('/src/components/MakeScreen.jsx'),
      vite.ssrLoadModule('/src/components/SessionExpired.jsx'),
      vite.ssrLoadModule('/src/components/FirstTutorial.jsx'),
    ]);
    const AuthScreen = auth.default;
    const MakeScreen = make.default;
    const { SessionExpiredView } = session;
    const { FirstTutorialView } = tutorial;

    withEnglish(i18n, () => {
      for (const mode of ['login', 'signup', 'find']) {
        const html = renderToStaticMarkup(React.createElement(AuthScreen, {
          mode, onMode() {}, onBack() {}, onDone() {},
        }));
        noHangul(html, `${mode} mode leaked Korean`);
        assert.match(html, /Dongle Seoul|Log in|password/i);
      }
    });

    withEnglish(i18n, () => {
      const before = ui.get().account;
      const engine = {
        saved: () => false,
        look: () => ({}),
        name: () => '',
        setLook() {},
        setMakeView() {},
        toTitle() {},
      };
      try {
        ui.set({ account: null });
        noHangul(renderToStaticMarkup(React.createElement(MakeScreen, { engine })), 'guest creation leaked Korean');
        ui.set({ account: { nicknamePending: true } });
        const accountHtml = renderToStaticMarkup(React.createElement(MakeScreen, { engine }));
        noHangul(accountHtml, 'account creation leaked Korean');
        assert.match(accountHtml, /Check availability|nickname/i);
      } finally { ui.set({ account: before }); }
    });

    withEnglish(i18n, () => {
      const expired = renderToStaticMarkup(React.createElement(SessionExpiredView, { open: true, engine: { toTitle() {} }, t: i18n.t }));
      noHangul(expired, 'expired session leaked Korean');
      assert.match(expired, /Later/);

      const duplicate = renderToStaticMarkup(React.createElement(SessionExpiredView, { open: 'duplicate', engine: { toTitle() {} }, t: i18n.t }));
      noHangul(duplicate, 'duplicate session leaked Korean');
      assert.doesNotMatch(duplicate, />Later</);
      assert.match(duplicate, /sign in/i);
    });

    withEnglish(i18n, () => {
      const cutscene = renderToStaticMarkup(React.createElement(FirstTutorialView, {
        ft: {
          phase: 'cutscene', touch: false, confirm: true, snap: null,
          shot: { id: 'cab', n: 1, line: 'Call a taxi.', fullLine: 'Call a taxi.', badge: 'Taxi', cut: true },
        }, engine: {}, t: i18n.t,
      }));
      noHangul(cutscene, 'tutorial cutscene leaked Korean');
      assert.match(cutscene, /Skip tutorial|Where would you like to go/i);

      const goal = renderToStaticMarkup(React.createElement(FirstTutorialView, {
        ft: {
          phase: 'talk', touch: false, confirm: false,
          goal: { title: 'Talk to Kim SSAFY', pc: 'Press E', touch: 'Tap Talk' },
        }, engine: {}, t: i18n.t,
      }));
      noHangul(goal, 'tutorial goal leaked Korean');
      assert.match(goal, /Talk to Kim SSAFY/);
    });
  } finally {
    await vite.close();
  }
});
