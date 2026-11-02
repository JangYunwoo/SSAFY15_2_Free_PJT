import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { askText, askConfirm, tell, attachDialogHost, nextDialog, setDialogBusy } from '../admin/adminDialog.js';

// 관리자 확인 창: prompt · confirm · alert 대신 모달. 위험한 작업은 한 번 더 확인

test('창 하나씩: 열린 창이 있으면 줄을 서고, 닫으면 다음 창', async () => {
  const shown = [];
  const detach = attachDialogHost((req) => { shown.push(req); setDialogBusy(true); });
  const a = askText('사유', '기본');
  const b = askConfirm('정말요?', { danger: true, twice: true });
  assert.equal(shown.length, 1, '두 번째는 줄을 선다');
  assert.equal(shown[0].kind, 'text');
  assert.equal(shown[0].initial, '기본');
  shown[0].resolve('도배'); setDialogBusy(false); nextDialog();
  assert.equal(await a, '도배');
  assert.equal(shown.length, 2);
  assert.deepEqual([shown[1].kind, shown[1].danger, shown[1].twice], ['confirm', true, true]);
  shown[1].resolve(false); setDialogBusy(false);
  assert.equal(await b, false);
  const c = tell('알림'); shown[2]?.resolve(); setDialogBusy(false);
  if (!shown[2]) { nextDialog(); shown[2].resolve(); setDialogBusy(false); }
  assert.equal(await c, undefined);
  detach();
});

test('취소 = null (글) · false (예/아니요), askConfirm 은 true 일 때만 true', async () => {
  const detach = attachDialogHost((req) => { req.resolve(req.kind === 'text' ? null : 'yes'); });
  assert.equal(await askText('x'), null);
  assert.equal(await askConfirm('y'), false, 'true 가 아니면 거절로 본다');
  detach();
});

test('관리자 화면에 브라우저 prompt · confirm · alert 가 남지 않았다', () => {
  const dir = new URL('../admin/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => /\.(jsx?|mjs)$/.test(x))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(src, /window\.(prompt|confirm|alert)\(/, f);
  }
  const app = readFileSync(new URL('../admin/AdminApp.jsx', import.meta.url), 'utf8');
  assert.match(app, /<DialogHost \/>/);
});

test('냥 지급 · 제재 · 강제 종료 · 점검 시작은 한 번 더 확인(twice)', () => {
  const players = readFileSync(new URL('../admin/Players.jsx', import.meta.url), 'utf8');
  assert.match(players, /잔액 \$\{bell\(current\)\} → \$\{bell\(current \+ n\)\}`, \{ danger: true, twice: true/);
  assert.match(players, /바로 접속이 끊겨요\.' : ''\}`, \{ danger: true, twice: true/);
  const battle = readFileSync(new URL('../admin/BattleOps.jsx', import.meta.url), 'utf8');
  assert.match(battle, /twice: true, confirmText: '강제 종료'/);
  const notices = readFileSync(new URL('../admin/Notices.jsx', import.meta.url), 'utf8');
  assert.match(notices, /twice: true, confirmText: startsAt \? '예약' : '점검 시작'/);
});

test('목록 더 보기: 감사 로그는 offset 으로 이어 붙이고, NPC 신고는 500까지 늘린다', () => {
  const audit = readFileSync(new URL('../admin/Audit.jsx', import.meta.url), 'utf8');
  assert.match(audit, /offset: String\(offset\)/);
  assert.match(audit, /더 보기/);
  const npc = readFileSync(new URL('../admin/Npc.jsx', import.meta.url), 'utf8');
  assert.match(npc, /Math\.min\(500, l \+ 100\)/);
});
