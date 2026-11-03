import test from 'node:test';
import assert from 'node:assert/strict';
import { requestMarksActive, requestMarkSymbol, requestMarkList, requestMarkNames, npcRequestQuests, npcRequestQuestCode, REQUEST_MARK_STEP } from '../src/game/requestMarks.js';
import { readFileSync } from 'node:fs';
import { MEMBER_HOST_CHOICES, MEMBER_HOST_KEYS, HOST_CHOICES, ASK_LABEL, choiceKey } from '../src/game/npcResidents.js';

// Value: protects=부탁 표시는 부탁 미션 중 · 할 일 있는 주민에게만 뜨고 평소 섬 화면엔 없다; fails_when=다른 단계 · 비회원에게 뜨거나 받기만 한/끝낸 주민에게 뜸; why_new=1103 사용자 요청 (늘 떠 있으면 별로); seam=requestMarks.js 순수 함수; no_claim=3D 그림 위치
test('request marks show only during the request mission and only for residents with something to do', () => {
  const snap = { status: 'ACTIVE', currentStep: REQUEST_MARK_STEP };
  assert.equal(requestMarksActive(snap, true), true);
  assert.equal(requestMarksActive(snap, false), false, '비회원');
  assert.equal(requestMarksActive({ ...snap, currentStep: 'TRY_TEAM_SPORT' }, true), false, '다른 단계');
  assert.equal(requestMarksActive({ ...snap, status: 'COMPLETED' }, true), false);
  assert.equal(requestMarkSymbol('new'), '🙋');
  assert.equal(requestMarkSymbol('ready'), '✅');
  for (const s of ['open', 'done', 'gift', null]) assert.equal(requestMarkSymbol(s), null, String(s));
  const list = requestMarkList([
    { code: 'rangi', name: '김싸피', requestState: 'new' }, { code: 'karaoke', name: '레미', requestState: 'new' },
    { code: 'claw', name: '탕탕', requestState: 'ready' }, { code: 'kart', name: '부릉', requestState: 'done' }, { code: 'bori', name: '보리', requestState: null }]);
  assert.deepEqual(list.map((r) => r.code), ['karaoke', 'claw'], '김싸피 · 끝낸 주민 · 부탁 없는 주민 제외');
  assert.equal(requestMarkNames(list, 'new'), '레미');
  assert.equal(requestMarkNames(list, 'ready'), '탕탕');
});

// Value: protects=미니게임 입구에서도 회원은 [🙋 부탁 있어?] 를 고를 수 있다; fails_when=입구 선택지에서 부탁이 빠지거나 Esc(no) 가 부탁이 됨; why_new=1103 레미 입구에 부탁 단추가 없었음; seam=npcResidents 선택지; no_claim=대화창 그림
test('member host entrance offers the request choice between play and later', () => {
  assert.deepEqual(MEMBER_HOST_CHOICES, ['나도 해볼래!', ASK_LABEL, '다음에 할래']);
  assert.equal(MEMBER_HOST_CHOICES.length, MEMBER_HOST_KEYS.length);
  assert.equal(choiceKey(MEMBER_HOST_KEYS, 1), 'ask');
  assert.equal(MEMBER_HOST_KEYS.at(-1), 'no');
  assert.deepEqual(HOST_CHOICES, ['나도 해볼래!', '다음에 할래'], '비회원은 그대로');
});

// Value: protects=수락한 주민 부탁(딸기 가져다주기 등)이 📖 받은 퀘스트 칸 · 수첩 진행 중에 진행도와 함께 보이고 끝내면 빠진다; fails_when=받은 퀘스트 칸이 과일 · 이야기 퀘스트만 읽어 부탁을 받아도 0개; why_new=QA 신고 (딸기 부탁 수락 후 "아직 받은 퀘스트가 없어요"); seam=requestMarks.npcRequestQuests + QuestTracker/QuestLog 가 ui.npcRequests 를 읽음; no_claim=서버 부탁 저장
test('accepted resident requests become quest panel rows until finished', () => {
  const rows = npcRequestQuests([
    { code: 'karaoke', name: '레미', request: { label: '🎁 딸기 1개 가져다주기', state: 'open' } },
    { code: 'claw', name: '탕탕', request: { label: '💬 레미에게 말 전하기', state: 'ready' } },
    { code: 'rangi', name: '김싸피', request: { label: '🚶 DDP까지 같이 가기', state: 'open' } },
    { code: 'kart', name: '부릉', request: { label: '🎮 카트 한 판 같이 하기', state: 'done' } },
    { code: 'bori', name: '보리', request: null, requestState: 'new' }]);
  assert.deepEqual(rows.map((r) => r.npc), ['karaoke', 'claw', 'rangi'], '받은 부탁만 (끝낸 부탁 · 안 받은 주민 제외, 김싸피 포함)');
  const [berry, told] = rows;
  assert.equal(berry.code, npcRequestQuestCode('karaoke'));
  assert.equal(berry.code, 'npc-request:karaoke', '부탁 완료 카드(ui.questDone)와 같은 코드');
  assert.equal(berry.title, '레미 · 딸기 1개 가져다주기');
  assert.equal(berry.icon, '🎁');
  assert.deepEqual([berry.status, berry.current, berry.target], ['IN_PROGRESS', 0, 1]);
  assert.deepEqual([told.status, told.current, told.target], ['READY_TO_CLAIM', 1, 1]);
  assert.match(told.next, /탕탕에게 돌아가/);
  assert.deepEqual(npcRequestQuests(null), []);
  assert.deepEqual(npcRequestQuests([{ code: 'claw', name: '탕탕', request: { label: '', state: 'open' } }]), []);
});

// Value: protects=받은 퀘스트 칸 · 수첩이 주민 부탁 목록을 읽고 부탁을 받거나 끝내면 바로 다시 불러온다; fails_when=화면이 ui.npcRequests 를 안 읽거나 부탁 뒤 새로고침이 빠짐; why_new=QA 신고; seam=소스 연결 (React 렌더 없이); no_claim=그림 배치
test('quest tracker, quest log and engine wire resident requests', () => {
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  assert.match(src('components/QuestTracker.jsx'), /s\.npcRequests/);
  assert.match(src('components/QuestLog.jsx'), /s\.npcRequests/);
  const engine = src('game/engine.js');
  assert.match(engine, /npcRequests: npcRequestQuests\(n\?\.residents\)/);
  assert.match(engine, /r\.state === 'asked' \|\| r\.state === 'done'.*refreshRequestMarks\(true\)/);
  assert.match(src('game/ui.js'), /npcRequests: \[\]/);
});
