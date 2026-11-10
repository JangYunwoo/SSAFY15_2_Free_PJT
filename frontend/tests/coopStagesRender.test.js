import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { panelView } from '../src/game/coopRules.js';

test('근무 선택·진행·완공 화면에서 한 건물의 공정과 정산 대기를 안내한다', async () => {
  // JSX와 panelView 연결을 검증한다. SSR이 없는 브라우저 저장소의 구독만 동기 스냅샷으로 대체한다.
  const vite = await createServer({
    server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent',
    plugins: [{ name: 'coop-render-store-snapshot', enforce: 'pre', transform(code, id) {
      if (id.replaceAll('\\', '/').endsWith('/src/game/ui.js')) {
        return code.replace('return useSyncExternalStore(ui.subscribe, () => select(state));', 'return select(state);');
      }
    } }],
  });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko');
    const { default: CoopPanel } = await vite.ssrLoadModule('/src/components/CoopPanel.jsx');
    const { ui } = await vite.ssrLoadModule('/src/game/ui.js');
    const session = {
      status: 'WAITING', skillGame: true, shiftMinutes: 5, hostId: 'a', players: [],
      shiftPlans: [1, 3, 5].map(minutes => ({ minutes, stages: minutes + 3, pay: minutes * 100 })),
      buildStages: ['기초', '설비', '하부', '상부', '프레임', '외벽', '내부', '지붕'],
      buildStage: { index: 4, count: 8, name: '프레임', completed: 1, total: 4 },
      phase: 'BUILD', goal: 31, assembled: 18, slots: [],
    };
    const render = () => {
      ui.set({ coop: panelView(session, 'a', 0, 5000) });
      return renderToStaticMarkup(React.createElement(CoopPanel));
    };
    let html = render();
    for (const minutes of [1, 3, 5]) assert.match(html, new RegExp(`${minutes}분 · ${minutes + 3}단계`));
    assert.match(html, /최대 500냥/);
    assert.doesNotMatch(html, /벨/);
    assert.match(html, /시간 변경 시 모두 다시 준비/);
    session.status = 'PLAYING';
    html = render();
    assert.match(html, /5 \/ 8 · 프레임/);
    assert.match(html, /aria-current="step">5\. 프레임/);
    assert.match(html, /현재 공정 1\/4/);
    assert.match(html, /쌓인 기본급 0냥/);
    assert.doesNotMatch(html, /벨/);
    assert.equal((html.match(/<li class=/g) || []).length, 8);
    session.phase = 'CELEBRATE'; session.assembled = 31; session.completedRounds = 1;
    session.tourEndsAt = 4000;
    html = render();
    assert.match(html, /서울아레나 한 동 완공/);
    assert.match(html, /근무 종료 정산을 기다리세요/);
    assert.doesNotMatch(html, /aria-current="step"|다음 작업이 시작|조립을 시작/);
    ui.set({ coop: null });
  } finally {
    await vite.close();
  }
});
