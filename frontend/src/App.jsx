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
import ConstructionTeamPanel from './components/ConstructionTeamPanel.jsx';
import ConstructionSoloPanel from './components/ConstructionSoloPanel.jsx';
import ConstructionEntry from './components/ConstructionEntry.jsx';
import ServerStatus from './components/ServerStatus.jsx';
import MailPopups from './components/MailPopups.jsx';
import FirstTutorial from './components/FirstTutorial.jsx';
import { localizedErrorMessage, useI18n } from './i18n.js';
import FinaleEnding from './components/FinaleEnding.jsx';
import ChromeGraphicsGuide from './components/ChromeGraphicsGuide.jsx';
import LoadingScreen from './components/LoadingScreen.jsx';
import FilmingPanel from './components/FilmingPanel.jsx';
import FilmingRecordingStatus from './components/FilmingRecordingStatus.jsx';
import {resumeBattleWorld} from './game/minigames/battleMenuNavigation.js';

// 화면 구성: 캔버스(three.js) 위에 React로 그린 HUD·창들을 겹쳐 놓음
export default function App() {
  const canvasRef = useRef(null), mapRef = useRef(null), floatRef = useRef(null), tagRef = useRef(null);
  const [engine, setEngine] = useState(null);
  const [error, setError] = useState('');
  const [returningToWorld,setReturningToWorld]=useState(()=>new URL(location.href).searchParams.get('returnFrom')==='battle');
  const mode = useUi((s) => s.mode);
  const authExpired=useUi((s)=>s.authExpired);
  const dusk = useUi((s) => s.dusk);
  const { t } = useI18n();

  useEffect(() => {
    let alive = true, eng = null;
    createEngine({ canvas: canvasRef.current, minimap: mapRef.current, floaters: floatRef.current, tags: tagRef.current })
      .then(async(e) => { if(!alive){e.dispose();return;}eng=e;try{if(!await resumeBattleWorld(e,new URL(location.href),history))setReturningToWorld(false);}finally{if(alive)setEngine(e);} })
      .catch((err) => {
        console.error(err);setReturningToWorld(false);
        const message = localizedErrorMessage(err, t);
        setError(err?.message?.includes('WebGL') ? t('appWebglError') : t('appLoadError', { message }));
      });
    return () => { alive = false; eng?.dispose(); };
  }, []);

  useEffect(()=>{if(mode!=='title'||authExpired)setReturningToWorld(false);},[mode,authExpired]);


  // 해 질 녘~새벽엔 원래 동글서울 노을 테마 (body.dusk → CSS 변수가 바뀜)
  useEffect(() => { document.body.classList.toggle('dusk', dusk); }, [dusk]);

  return (
    <>
      {/* 언어 단추는 처음 가입 · 로그인 시작 화면(TitleScreen)과 섬 · 건물 안 ☰ 메뉴(WorldHud)에만 · 로딩 · 주민 만들기 · 미니게임 화면엔 따로 띄우지 않음 */}
      <ChromeGraphicsGuide />
      <canvas id="view" ref={canvasRef} tabIndex={0} aria-label={t('canvas')} />
      {/* 다른 주민 이름표 · 말풍선 (엔진이 직접 그림) */}
      <div id="nameTags" ref={tagRef} />
      <div id="fade"><span className="fade-text" aria-live="polite" /></div>
      {(!engine || mode === 'loading') && <LoadingScreen error={error} />}
      {engine && mode === 'title' && !returningToWorld && <TitleScreen engine={engine} />}
      {engine && mode === 'make' && <MakeScreen engine={engine} />}
      <WorldHud engine={engine} mapRef={mapRef} canvasRef={canvasRef} visible={!!engine && (mode === 'world' || mode === 'interior')} inside={mode === 'interior'} />
      <FilmingPanel engine={engine} />
      <FilmingRecordingStatus />
      {engine && mode === 'world' && <FirstTutorial engine={engine} />}
      {engine && (mode === 'world' || mode === 'interior') && <FinaleEnding />}
      {/* 미니게임이 시작하자마자 #miniOverlay에 그리기 때문에 늘 붙여 두고 숨기기만 함 */}
      {engine && (mode === 'world' || mode === 'interior') && <PhotoMode engine={engine} />}
      <MiniHud engine={engine} visible={!!engine && mode === 'mini'} />
      {engine && mode === 'construction' && <ConstructionHud engine={engine}/>}
      {engine && mode === 'constructionTeam' && <ConstructionTeamPanel engine={engine}/>}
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
