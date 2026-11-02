// 위험 쓰기 한 번만 (9번 2-c): 폼 · 확인 창 하나에 Idempotency-Key 하나.
// 그 창에서 다시 누름 · 재시도는 같은 키 (서버가 처음 응답을 돌려줌), 성공하면 next() 로 새 키.
import { useCallback, useState } from 'react';
import { newKey } from '../src/api/v1.js';

export function useOnceKey() {
  const [key, setKey] = useState(() => newKey());
  const next = useCallback(() => setKey(newKey()), []);
  return [key, next];
}
