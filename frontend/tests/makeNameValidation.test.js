import assert from 'node:assert/strict';
import test from 'node:test';
import { canContinueFromName } from '../src/components/makeNameValidation.js';

const onboarding = { account: true, nicknameLocked: false, checking: false };

test('회원가입 이름 단계는 현재 닉네임의 중복 확인이 성공해야 다음으로 갈 수 있다', () => {
  assert.equal(canContinueFromName({ ...onboarding, name: '새이름', checkedName: '' }), false);
  assert.equal(canContinueFromName({ ...onboarding, name: '새이름', checkedName: '다른이름' }), false);
  assert.equal(canContinueFromName({ ...onboarding, name: '새이름', checkedName: '새이름', checking: true }), false);
  assert.equal(canContinueFromName({ ...onboarding, name: '새이름', checkedName: '새이름' }), true);
  assert.equal(canContinueFromName({ ...onboarding, name: '바꾼이름', checkedName: '새이름' }), false);
});

test('손님 체험과 이미 확정된 닉네임은 기존 흐름을 유지한다', () => {
  assert.equal(canContinueFromName({ ...onboarding, account: false, name: '손님', checkedName: '' }), true);
  assert.equal(canContinueFromName({ ...onboarding, nicknameLocked: true, name: '기존이름', checkedName: '' }), true);
  assert.equal(canContinueFromName({ ...onboarding, account: false, name: ' ', checkedName: '' }), false);
});
