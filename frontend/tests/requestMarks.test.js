import test from 'node:test';
import assert from 'node:assert/strict';
import { requestMarksActive, requestMarkSymbol, requestMarkList, requestMarkNames, REQUEST_MARK_STEP } from '../src/game/requestMarks.js';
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
