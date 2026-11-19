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
  assert.match(source, /if \(previousScreen === screen\) \{\s*this\.view\.querySelector<HTMLElement>\('\.rc-body'\)!\.scrollTop = previousScrollTop;/);
});

// Value: protects=레이싱 대기실 "AI 주민 고르기" 목록을 내려 보는 동안 위치 유지; fails_when=방 소식마다 대기실을 통째로 다시 그려 목록 스크롤이 0으로 돌아감; seam=RacingCenter.onRoomUpdate · show
test('대기실 AI 주민 목록: 보이는 것이 같으면 다시 그리지 않고, 다시 그려도 목록 스크롤을 지킨다', () => {
  assert.match(source, /if \(this\.screen === 'lobby' && this\.lobbyAgents\.open\) \{\s*[^}]*const sign = lobbySignature\(r\);\s*if \(sign === this\.lobbySign\) return;/);
  assert.match(source, /const previousListTop = previousScreen === screen \? this\.view\.querySelector<HTMLElement>\('\.rc-residents'\)\?\.scrollTop \?\? 0 : 0;/);
  assert.match(source, /const list = this\.view\.querySelector<HTMLElement>\('\.rc-residents'\);\s*if \(list\) list\.scrollTop = previousListTop;/);
  // 대기실에 안 보이는 값(위치 · 서버 시계)은 서명에 넣지 않는다
  const fn = source.slice(source.indexOf('export function lobbySignature'), source.indexOf('/** 대기실에서 부를 수 있는 AI 주민'));
  assert.doesNotMatch(fn, /serverTime|startAt|snaps|sectors/);
});
