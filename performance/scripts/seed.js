// 테스트 전용 계정 만들기 (측정 DB 에서만). 실행: performance/run/seed.sh <명수>
// 이미 있으면(409) 그대로 둔다. 코인은 seed.sh 가 SQL 로 넣는다 (가입 직후 잔액은 0).
import { check } from 'k6';
import exec from 'k6/execution';
import { signup } from '../lib/auth.js';
import { intEnv } from '../lib/config.js';

const USERS = intEnv('USERS', 100);
export const options = { scenarios: { seed: { executor: 'shared-iterations', vus: Math.min(4, USERS), iterations: USERS, maxDuration: '10m' } } };

export default function () {
  const res = signup(exec.scenario.iterationInTest + 1);
  check(res, { '가입 201 또는 이미 있음 409': (r) => r.status === 201 || r.status === 409 });
}
