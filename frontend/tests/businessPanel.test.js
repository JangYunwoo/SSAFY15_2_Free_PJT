import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const sectors = [
  { code: 'FISHERY', label: '수산 유통', description: '물고기', registrationFee: 3000, weeklyOperatingCost: 800, contractTarget: 12 },
  { code: 'MOTORSPORT', label: '모터스포츠', description: '레이스', registrationFee: 5000, weeklyOperatingCost: 1200, contractTarget: 8 },
];

// Value: protects=4막 business panel shows server statement, goal progress, settle state, sector switch and history; fails_when=panel computes money itself or hides lock/settled states; why_new=7단계 business UI; seam=pure component; no_claim=visual layout
test('사업 패널은 서버 정산 미리보기 · 4막 진행 · 업종 변경 · 이력을 보여 준다', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const mod = await vite.ssrLoadModule('/src/components/BusinessPanel.jsx');
    const locked = renderToStaticMarkup(React.createElement(mod.BusinessPanelView, { data: { available: false } }));
    assert.match(locked, /콘텐츠 여권을 완성하면/);

    const data = {
      available: true, enabled: true, sectors,
      business: { id: 'b1', sector: 'FISHERY' },
      preview: { salesCount: 12, contractTarget: 12, contractMet: true, inventory: 3, settledThisWeek: false,
        statement: { revenue: 6000, bonus: 1200, operatingCost: 800, penalty: 0, tax: 640, netProfit: 5760, coinDelta: -240 } },
      history: [{ id: 's1', weekStart: '2026-11-02', salesCount: 2, contractTarget: 12, netProfit: -1100 }],
      summary: { sector: 'FISHERY', settlements: 1, profitable: 0, cumulativeNetProfit: -1100, storyGoalMet: false },
    };
    const html = renderToStaticMarkup(React.createElement(mod.BusinessPanelView, { data }));
    assert.match(html, /수산 유통/);
    assert.match(html, /정산 1\/3 · 흑자 0\/2/);
    assert.match(html, /계약 12\/12 ✓/);
    assert.match(html, /\+5,760냥/);
    assert.match(html, /이번 주 정산하기 \(-240냥\)/);
    assert.match(html, /업종 변경 · 모터스포츠/);
    assert.doesNotMatch(html, /업종 변경 · 수산 유통/);
    assert.match(html, /-1,100냥/);

    const settled = renderToStaticMarkup(React.createElement(mod.BusinessPanelView, {
      data: { ...data, preview: { ...data.preview, settledThisWeek: true } } }));
    assert.match(settled, /이번 주 정산 완료/);
    assert.equal(mod.businessGoalText({ sector: 'AGRI', storyGoalMet: true }), '사업 목표 달성! 5막으로 넘어갔어요.');
  } finally {
    await vite.close();
  }
});
