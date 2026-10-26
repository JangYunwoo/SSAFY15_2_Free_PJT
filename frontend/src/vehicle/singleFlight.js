// 서버에 쓰는 단추 동작을 한 번에 하나만 (꾸미기 저장 · 장착 · 복제 · 지우기 …)
//  React 는 busy 상태로 단추를 막기 전에 같은 프레임의 두 번째 클릭을 그대로 넘긴다.
//  같은 version 으로 두 번 PATCH 하면 두 번째가 VERSION_CONFLICT 로 사용자에게 오류처럼 보이므로 여기서 거른다.
export function singleFlight() {
  let busy = false;
  return (fn) => async (...args) => {
    if (busy) return null;
    busy = true;
    try { return await fn(...args); } finally { busy = false; }
  };
}
