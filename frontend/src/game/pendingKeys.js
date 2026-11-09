// 재시도 키 보관: 같은 일(예: 'put:<물고기 id>')을 다시 보낼 때 끝나기 전까지는 같은 Idempotency-Key 를 쓴다.
//  통신이 끊겨 결과를 모를 때 다시 눌러도 서버가 같은 요청으로 알아봐 한 번만 처리한다. 끝나면(done) 다음엔 새 키
export function pendingKeys(make) {
  const keys = new Map();
  return {
    get(op) {
      if (!keys.has(op)) keys.set(op, make());
      return keys.get(op);
    },
    done(op) { keys.delete(op); },
    has(op) { return keys.has(op); },
  };
}
