import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { titlesChanged, nameTagTitle, TITLE_SPREAD_MS } from '../src/game/titleSync.js';
import { invalidateRacingTitles, racingTitleOf } from '../src/game/racingTitles.js';
import { invalidateDevelopmentTitles, developmentTitleOf } from '../src/game/developmentTitles.js';
import { IslandNet } from '../src/game/net.js';

const others = readFileSync(new URL('../src/game/others.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));

// 서버 칭호 목록 흉내: 부를 때마다 지금 값을 돌려준다
const server = { racing: [], development: [], calls: { racing: 0, development: 0 } };
function serve() {
  globalThis.fetch = async (url) => {
    const list = String(url).includes('/learning/') ? 'development' : 'racing';
    server.calls[list] += 1;
    return new Response(JSON.stringify(server[list]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
async function load() {
  invalidateRacingTitles(); invalidateDevelopmentTitles();
  racingTitleOf('x'); developmentTitleOf('x');
  await tick(); await tick();
}
const now = (fn) => titlesChanged(fn, { rand: () => 0, later: (f) => { f(); return 1; } });

test('내 이름표와 남의 이름표는 같은 칭호 계산 (관리자 > 대표 > 학습 > 레이싱)', async () => {
  const original = globalThis.fetch;
  serve();
  try {
    server.racing = [{ nickname: '관리', title: '운영 칭호', color: '#123456', custom: true }, { nickname: '레이서', title: '🏆 시즌 챔피언' }, { nickname: '다영감', title: '🏆 시즌 챔피언' }];
    server.development = [{ nickname: '다영감', title: '동글서울 테크 리더' }, { nickname: '관리', title: '교육생' }];
    await load();
    assert.deepEqual(nameTagTitle('다영감'), { text: '동글서울 테크 리더', style: null });
    assert.equal(nameTagTitle('관리').text, '운영 칭호');
    assert.equal(nameTagTitle('관리').style.custom, true);
    assert.equal(nameTagTitle('레이서').text, '🏆 시즌 챔피언');
    assert.deepEqual(nameTagTitle('없는이'), { text: '', style: null });
    // others.js 는 내 이름표 · 남의 이름표 모두 이 함수를 쓴다
    assert.equal(others.match(/nameTagTitle\(/g).length, 2);
    assert.match(others, /nameTagTitle\(r\.member\)/);
    assert.match(others, /nameTagTitle\(this\.me\.name\)/);
  } finally { globalThis.fetch = original; }
});

test('서버가 { t:titles } 를 보내면 그 목록을 다시 받아 다른 주민 칭호가 바로 바뀐다', async () => {
  const original = globalThis.fetch;
  serve();
  try {
    server.racing = [];
    server.development = [{ nickname: '다영감', title: '시니어 개발자' }];
    await load();
    assert.equal(nameTagTitle('다영감').text, '시니어 개발자');
    server.development = [{ nickname: '다영감', title: '동글서울 테크 리더' }];
    assert.equal(nameTagTitle('다영감').text, '시니어 개발자', '알림 전에는 캐시');
    const before = { ...server.calls };
    now('development');
    developmentTitleOf('x'); await tick(); await tick();
    assert.equal(nameTagTitle('다영감').text, '동글서울 테크 리더');
    assert.equal(server.calls.development, before.development + 1);
    assert.equal(server.calls.racing, before.racing, 'development 알림은 레이싱 목록을 다시 받지 않음');
  } finally { globalThis.fetch = original; }
});

test('받는 중에 바뀌었다는 알림이 와도 잃지 않고 한 번 더 받는다', async () => {
  const original = globalThis.fetch;
  let release;
  globalThis.fetch = () => new Promise((r) => { release = () => r(new Response('[{"nickname":"a","title":"옛 칭호"}]', { status: 200, headers: { 'Content-Type': 'application/json' } })); });
  try {
    invalidateRacingTitles(); racingTitleOf('a');
    invalidateRacingTitles(); // 받는 중 알림
    serve(); server.racing = [{ nickname: 'a', title: '새 칭호' }];
    release(); await tick(); await tick();
    assert.equal(racingTitleOf('a').text, '옛 칭호');
    await tick(); await tick(); // stale → 바로 다시 받음
    assert.equal(racingTitleOf('a').text, '새 칭호');
  } finally { globalThis.fetch = original; }
});

test('알림은 0~1.5초 사이로 흩뿌리고 같은 목록은 한 번만 예약한다', () => {
  const scheduled = [];
  const later = (f, ms) => { scheduled.push(ms); return scheduled.length; };
  titlesChanged('racing', { rand: () => 0.999, later });
  titlesChanged('racing', { rand: () => 0.5, later });
  titlesChanged(undefined, { rand: () => 0, later });
  assert.deepEqual(scheduled, [Math.floor(0.999 * TITLE_SPREAD_MS), 0], 'racing 은 이미 예약됨 → development 만 추가');
});

test('net: titles 메시지와 재접속 welcome 이 칭호 목록을 다시 받게 한다', () => {
  const src = readFileSync(new URL('../src/game/net.js', import.meta.url), 'utf8');
  assert.match(src, /case 'titles': titlesChanged\(m\.list\); break;/);
  assert.match(src, /ui\.set\(\{ chat: this\.chat \}\);\s*titlesChanged\(\);/);
  assert.ok(new IslandNet({ hello: () => ({}), pose: () => null, on: {} }));
});

test('남의 이름표 이름은 서버 전체 닉네임 · 텍스트로만 그림 · 긴 칭호는 말줄임', () => {
  assert.match(others, /const fullName = r\.member \|\| r\.name;/);
  assert.match(others, /titlePart\.textContent = title;/);
  assert.doesNotMatch(others, /innerHTML/);
  assert.match(css, /\.nname \{[^}]*max-width: min\(88vw, 420px\);[^}]*text-overflow: ellipsis;/);
});

test('머리 위 상태 배지 (작업지시 4번 운전면허): 칭호 앞에 붙고, 모르는 값 · 없음이면 칭호만', async () => {
  const { withStatus, STATUS_BADGES } = await import('../src/game/titleSync.js');
  assert.equal(withStatus('', 'license_testing'), '🚦 면허 시험 중');
  assert.equal(withStatus('낚시왕', 'license_failed'), '❌ 면허 불합격 · 낚시왕');
  assert.equal(withStatus('낚시왕', null), '낚시왕');
  assert.equal(withStatus('', 'hacked'), '');
  for (const k of ['license_training', 'license_testing', 'license_failed', 'license_retry', 'license_done']) assert.ok(STATUS_BADGES[k], k);
});

test('다른 주민 이름표 · 섬 메시지 · 관리자: 상태를 받아 그린다', async () => {
  const { readFileSync } = await import('node:fs');
  const others = readFileSync(new URL('../src/game/others.js', import.meta.url), 'utf8');
  const net = readFileSync(new URL('../src/game/net.js', import.meta.url), 'utf8');
  const agents = readFileSync(new URL('../admin/Agents.jsx', import.meta.url), 'utf8');
  assert.match(others, /: withStatus\(baseTitle, r\.status\)/);
  assert.match(others, /r\.status = p\.st \?\? null/);
  assert.match(net, /case 'status': this\.on\.status/);
  assert.match(agents, /\/admin\/agents\/licenses/);
  for (const w of ['운전면허 진행', '불합격 사유', '재시도']) assert.match(agents, new RegExp(w));
});
