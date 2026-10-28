/// <reference lib="webworker" />
// 가려진 탭에서도 멈추지 않는 박자 (core/GameLoop keepAliveHidden): 페이지의 requestAnimationFrame · 타이머는 탭이 가려지면
// 멈추거나 1초에 한 번으로 줄지만 전용 워커 타이머는 그대로라, 이 박자로 물리를 돌린다. 'stop' 을 받으면 멈춤.
const timer = setInterval(() => postMessage(0), 1000 / 30);
self.onmessage = (e: MessageEvent) => {
  if (e.data === 'stop') clearInterval(timer);
};
