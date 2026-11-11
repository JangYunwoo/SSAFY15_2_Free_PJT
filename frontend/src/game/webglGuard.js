// WebGL 연결(컨텍스트) 지키기
//  · 크롬은 한 페이지에 WebGL 연결을 16개 정도만 살려 두고, 넘치면 가장 오래된 것(= 게임 화면)을 끊는다
//    → 하얀 화면 + 왼쪽 위 찡그린 얼굴 표시. 미리보기 렌더러는 dispose() 만으로는 연결이 GC 때까지 남으므로 forceContextLoss() 로 바로 놓는다
//  · 그래도 게임 화면 연결이 끊기면: 잠깐 돌아오길 기다렸다가 안 돌아오면 새로고침 (하얀 화면에 멈추지 않게)

/** 미리보기 렌더러 정리: GPU 자원 · WebGL 연결 · 캔버스 */
export function releaseRenderer(renderer) {
  if (!renderer) return;
  try { renderer.dispose(); } catch { /* 이미 정리됨 */ }
  try { renderer.forceContextLoss(); } catch { /* 확장이 없는 브라우저 */ }
  renderer.domElement?.remove();
}

export const RESTORE_WAIT_MS = 2500;

/** 게임 캔버스 연결이 끊기면 안내를 띄우고, RESTORE_WAIT_MS 안에 돌아오지 않으면 reload() */
export function guardMainContext(canvas, { reload = () => location.reload(), doc = typeof document !== 'undefined' ? document : null, wait = RESTORE_WAIT_MS } = {}) {
  let timer = null, note = null;
  const clear = () => { if (timer) clearTimeout(timer); timer = null; note?.remove(); note = null; };
  const onLost = (e) => {
    e.preventDefault(); // 브라우저가 돌려줄 수 있게
    if (timer) return;
    if (doc) {
      note = doc.createElement('div');
      note.className = 'webgl-lost-note';
      note.setAttribute('role', 'status');
      note.textContent = '화면을 다시 불러오고 있어요…';
      Object.assign(note.style, { position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', padding: '14px 22px', borderRadius: '16px', background: '#fff8ec', color: '#4a3b2a', font: '600 16px sans-serif', boxShadow: '0 4px 16px rgba(0,0,0,0.18)', zIndex: 99999 });
      doc.body?.append(note);
    }
    timer = setTimeout(() => { timer = null; reload(); }, wait);
  };
  const onRestored = () => clear(); // three 가 다시 초기화하고 자원은 다음 그릴 때 다시 올림
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  return () => { clear(); canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored); };
}
