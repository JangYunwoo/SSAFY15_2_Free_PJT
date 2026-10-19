import { useEffect, useRef, useState } from 'react';
import { createEngine } from './game/engine.js';
import { ui, useUi } from './game/ui.js';
import { onSessionExpired } from './api/v1.js';
import TitleScreen from './components/TitleScreen.jsx';
import MakeScreen from './components/MakeScreen.jsx';
import WorldHud from './components/WorldHud.jsx';
import MiniHud from './components/MiniHud.jsx';
import ResultScreen from './components/ResultScreen.jsx';
import Overlays from './components/Overlays.jsx';
import ChatBox from './components/ChatBox.jsx';
import SessionExpired from './components/SessionExpired.jsx';

// 화면 구성: 캔버스(three.js) 위에 React로 그린 HUD·창들을 겹쳐 놓음
export default function App() {
  const canvasRef = useRef(null), mapRef = useRef(null), floatRef = useRef(null), tagRef = useRef(null);
  const [engine, setEngine] = useState(null);
  const [error, setError] = useState('');
  const mode = useUi((s) => s.mode);
  const dusk = useUi((s) => s.dusk);

  useEffect(() => {
    let alive = true, eng = null;
    createEngine({ canvas: canvasRef.current, minimap: mapRef.current, floaters: floatRef.current, tags: tagRef.current })
      .then((e) => { if (alive) { eng = e; setEngine(e); } else e.dispose(); })
      .catch((err) => { console.error(err); setError(err?.message?.includes('WebGL') ? '이 브라우저에서는 3D(WebGL)를 켤 수 없어요' : `불러오지 못했어요: ${err?.message || err}`); });
    return () => { alive = false; eng?.dispose(); };
  }, []);

  // 로그인했던 사람이 401 을 받으면 "로그인이 풀렸어요" (로그인 안 한 손님은 각 화면 안내만)
  useEffect(() => onSessionExpired(() => { if (ui.get().account) ui.set({ account: null, authExpired: true }); }), []);

  // 해 질 녘~새벽엔 원래 서울섬 노을 테마 (body.dusk → CSS 변수가 바뀜)
  useEffect(() => { document.body.classList.toggle('dusk', dusk); }, [dusk]);

  return (
    <>
      <canvas id="view" ref={canvasRef} tabIndex={0} aria-label="서울섬 3D 화면. WASD 또는 클릭으로 이동, 드래그로 시점 회전" />
      {/* 다른 주민 이름표 · 말풍선 (엔진이 직접 그림) */}
      <div id="nameTags" ref={tagRef} />
      <div id="fade" />
      {(!engine || mode === 'loading') && <div id="loading">{error || '서울섬을 불러오는 중…'}</div>}
      {engine && mode === 'title' && <TitleScreen engine={engine} />}
      {engine && mode === 'make' && <MakeScreen engine={engine} />}
      <WorldHud engine={engine} mapRef={mapRef} visible={!!engine && (mode === 'world' || mode === 'interior')} inside={mode === 'interior'} />
      {/* 미니게임이 시작하자마자 #miniOverlay에 그리기 때문에 늘 붙여 두고 숨기기만 함 */}
      {engine && (mode === 'world' || mode === 'interior') && <ChatBox engine={engine} />}
      <MiniHud engine={engine} visible={!!engine && mode === 'mini'} />
      {engine && <ResultScreen engine={engine} />}
      {engine && <SessionExpired engine={engine} />}
      <Overlays />
      <div id="floaters" ref={floatRef} />
    </>
  );
}
