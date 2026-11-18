// Regression: ISSUE-001 — 멀티 방 설정 재렌더가 스크롤을 위로 고정
// Found by /qa on 2026-11-03
// Report: .gstack/qa-reports/qa-report-jngbnmn-com-2026-11-03.md
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/racing/center/RacingCenter.ts', import.meta.url), 'utf8');

// Value: protects=방 설정 버튼 선택 뒤에도 사용자가 보던 세로 위치 유지; fails_when=show가 rc-body를 교체하며 scrollTop을 0으로 초기화; why_new=멀티 방 설정은 한 화면에서 여러 번 재렌더; seam=RacingCenter.show; no_claim=브라우저별 스크롤바 모양
test('같은 레이싱 설정 화면을 다시 그릴 때만 rc-body 스크롤 위치를 복원한다', () => {
  assert.match(source, /const previousScreen = this\.screen;/);
  assert.match(source, /previousScreen === screen[\s\S]*?querySelector<HTMLElement>\('\.rc-body'\)\?\.scrollTop \?\? 0/);
  assert.match(source, /if \(previousScreen === screen\) this\.view\.querySelector<HTMLElement>\('\.rc-body'\)!\.scrollTop = previousScrollTop;/);
});
