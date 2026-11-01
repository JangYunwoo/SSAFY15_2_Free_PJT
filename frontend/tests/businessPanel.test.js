import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const sectors = [
  { code: 'FISHERY', label: '수산 유통', description: '물고기', registrationFee: 3000, weeklyOperatingCost: 800, contractTarget: 12 },
  { code: 'MOTORSPORT', label: '모터스포츠', description: '레이스', registrationFee: 5000, weeklyOperatingCost: 1200, contractTarget: 8 },
];

// Value: protects=business panel (ACT4) shows server statement, goal progress, settle state, sector switch and history; fails_when=panel computes money itself or hides lock/settled states; why_new=7단계 business UI; seam=pure component; no_claim=visual layout
test('사업 패널은 서버 정산 미리보기 · 목표 · 지금 할 일 · 접힌 손익 · 업종 변경 · 이력을 보여 준다', async () => {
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
    // 맨 위 목표 · 한 줄 설명 (서버 정산 규칙: 판매 매출 · 계약 보너스 · 위약금 · 운영비)
    assert.match(html, /목표 · 한 업종으로 주간 정산 3번 중 2번 흑자/);
    assert.match(html, /정산 1\/3 · 흑자 0\/2/);
    assert.match(html, /잡은 물고기를 팔 때마다 매출이 쌓여요\. 정산 전 계약 12건을 채우면 보너스/);
    assert.match(html, /이번 주 계약 12\/12 ✓/);
    // 흑자 예상: 정산이 지금 할 일 (큰 버튼), 손익 상세는 접힘
    assert.match(html, /business-primary"[^>]*>이번 주 정산하기 · 흑자 \+5,760냥 \(지갑 -240냥\)/);
    assert.doesNotMatch(html, /지금 정산하면 적자/);
    assert.match(html, /<details class="business-details"><summary>상세 보기<\/summary>/);
    assert.match(html, /-1,100냥/);
    // 업종 변경은 아래 별도 영역 · 짧은 비교
    assert.match(html, /<details class="business-sectors"><summary>업종 바꾸기<\/summary>/);
    assert.match(html, /업종 변경 · 모터스포츠/);
    assert.match(html, /등록 5,000냥 · 운영비 주 1,200냥 · 계약 8건/);
    assert.doesNotMatch(html, /업종 변경 · 수산 유통/);
    assert.ok(html.indexOf('상세 보기') < html.indexOf('업종 바꾸기'));

    // 적자 예상: 지금 할 일 = 일하러 가기, 정산은 손해 경고와 함께 약하게
    const lossData = { ...data, preview: { ...data.preview, salesCount: 0, contractMet: false,
      statement: { revenue: 0, bonus: 0, operatingCost: 800, penalty: 500, tax: 0, netProfit: -1300, coinDelta: -1300 } } };
    const loss = renderToStaticMarkup(React.createElement(mod.BusinessPanelView, { data: lossData }));
    assert.match(loss, /business-primary"[^>]*>물고기 팔러 가기/);
    assert.match(loss, /지금 정산하면 적자로 기록돼요 \(계약 0\/12 · 위약금 500냥\)/);
    assert.match(loss, /business-settle-loss"[^>]*>그래도 정산하기 \(순이익 -1,300냥/);
    assert.deepEqual(mod.businessNextAction(lossData), { kind: 'work', loss: true });
    assert.deepEqual(mod.businessNextAction({ ...data, business: null }), { kind: 'register' });

    const settled = renderToStaticMarkup(React.createElement(mod.BusinessPanelView, {
      data: { ...data, preview: { ...data.preview, settledThisWeek: true } } }));
    assert.match(settled, /이번 주 정산 완료/);
    assert.doesNotMatch(settled, /이번 주 정산하기/);
    assert.equal(mod.businessGoalText({ sector: 'AGRI', storyGoalMet: true }), '사업 목표 달성! 최종 조건으로 넘어갔어요.');

    const fresh = renderToStaticMarkup(React.createElement(mod.BusinessPanelView, { data: { ...data, business: null, preview: null, history: [] } }));
    assert.match(fresh, /지금 할 일 · 업종을 골라 사업자 등록하기/);
    assert.match(fresh, /수산 유통 시작/);
  } finally {
    await vite.close();
  }
});
