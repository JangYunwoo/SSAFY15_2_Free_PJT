import { useEffect, useRef, useState } from 'react';
import { createEngine } from './game/engine.js';
import { useUi } from './game/ui.js';
import TitleScreen from './components/TitleScreen.jsx';
import MakeScreen from './components/MakeScreen.jsx';
import WorldHud from './components/WorldHud.jsx';
import MiniHud from './components/MiniHud.jsx';
import ResultScreen from './components/ResultScreen.jsx';
import SurvivalRankingPanel from './components/SurvivalRankingPanel.jsx';
import Overlays from './components/Overlays.jsx';
import QuestComplete from './components/QuestComplete.jsx';
import SessionExpired from './components/SessionExpired.jsx';
import PhotoMode from './components/PhotoMode.jsx';
import ConstructionHud from './components/ConstructionHud.jsx';
import ConstructionSoloPanel from './components/ConstructionSoloPanel.jsx';
import ConstructionEntry from './components/ConstructionEntry.jsx';
import ServerStatus from './components/ServerStatus.jsx';
import MailPopups from './components/MailPopups.jsx';
import FirstTutorial from './components/FirstTutorial.jsx';
import FinaleEnding from './components/FinaleEnding.jsx';

// 화면 구성: 캔버스(three.js) 위에 React로 그린 HUD·창들을 겹쳐 놓음
export default function App({ resetToken: initialResetToken }) {
  const canvasRef = useRef(null), mapRef = useRef(null), floatRef = useRef(null), tagRef = useRef(null);
  const [resetToken, setResetToken] = useState(initialResetToken);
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


  // 해 질 녘~새벽엔 원래 동글서울 노을 테마 (body.dusk → CSS 변수가 바뀜)
  useEffect(() => { document.body.classList.toggle('dusk', dusk); }, [dusk]);

  return (
    <>
      <canvas id="view" ref={canvasRef} tabIndex={0} aria-label="동글서울 3D 화면. WASD 또는 클릭으로 이동, 드래그로 시점 회전" />
      {/* 다른 주민 이름표 · 말풍선 (엔진이 직접 그림) */}
      <div id="nameTags" ref={tagRef} />
      <div id="fade" />
      {(!engine || mode === 'loading') && <div id="loading">{error || '동글서울을 불러오는 중…'}</div>}
      {engine && mode === 'title' && <TitleScreen engine={engine} resetToken={resetToken} onResetCompleted={() => setResetToken(null)} />}
      {engine && mode === 'make' && <MakeScreen engine={engine} />}
      <WorldHud engine={engine} mapRef={mapRef} visible={!!engine && (mode === 'world' || mode === 'interior')} inside={mode === 'interior'} />
      {engine && mode === 'world' && <FirstTutorial engine={engine} />}
      {engine && (mode === 'world' || mode === 'interior') && <FinaleEnding />}
      {/* 미니게임이 시작하자마자 #miniOverlay에 그리기 때문에 늘 붙여 두고 숨기기만 함 */}
      {engine && (mode === 'world' || mode === 'interior') && <PhotoMode engine={engine} />}
      <MiniHud engine={engine} visible={!!engine && mode === 'mini'} />
      {engine && mode === 'construction' && <ConstructionHud engine={engine}/>}
      {engine && mode === 'constructionSolo' && <ConstructionSoloPanel engine={engine}/>}
      {engine && mode === 'constructionEntry' && <ConstructionEntry engine={engine}/>}
      {engine && <ResultScreen engine={engine} />}
      {engine && <SurvivalRankingPanel />}
      {engine && <SessionExpired engine={engine} />}
      <Overlays />
      {(mode === 'world' || mode === 'interior') && <QuestComplete />}
      {engine && <MailPopups engine={engine} />}
      <ServerStatus />
      <div id="floaters" ref={floatRef} />
    </>
  );
}
