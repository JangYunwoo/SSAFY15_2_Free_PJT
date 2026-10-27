import { useUi } from '../game/ui.js';
import CoopPanel from './CoopPanel.jsx';
import ConstructionTutorial from './ConstructionTutorial.jsx';

export default function ConstructionHud({engine}) {
  const prompt=useUi(s=>s.prompt),exit=useUi(s=>s.coopExitPrompt),status=useUi(s=>s.coop?.status);
  const network=useUi(s=>s.net?.status),skill=useUi(s=>s.coop?.skillGame),phase=useUi(s=>s.coop?.phase),shift=useUi(s=>s.coop?.shiftMinutes);
  const pad=code=>({onPointerDown:e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);engine.padKey(code,true);},
    onPointerUp:()=>engine.padKey(code,false),onPointerCancel:()=>engine.padKey(code,false),onLostPointerCapture:()=>engine.padKey(code,false)});
  return <div className="construction-hud">
    <CoopPanel engine={engine}/>
    <ConstructionTutorial/>
    <div className="construction-help">WASD / 방향키 이동 · {skill&&phase!=='ROOF'?'E 시작 → E / Space 타이밍 맞추기':skill?'E 유지 · Space 크레인 지원':'E 길게 조립'} · Esc 나가기</div>
    {network!=='online'&&<div className="construction-network">서버에 다시 연결하는 중이에요. 작업은 잠시 멈춰요.</div>}
    <div className="construction-pad" aria-label="작업장 이동">
      <button type="button" aria-label="앞으로" {...pad('KeyW')}>↑</button>
      <div><button type="button" aria-label="왼쪽으로" {...pad('KeyA')}>←</button><button type="button" aria-label="뒤로" {...pad('KeyS')}>↓</button><button type="button" aria-label="오른쪽으로" {...pad('KeyD')}>→</button></div>
    </div>
    {prompt&&!exit&&<button id="prompt" type="button"
      onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);engine.interact();}}
      onPointerUp={()=>engine.coopRelease()} onPointerCancel={()=>engine.coopRelease()} onLostPointerCapture={()=>engine.coopRelease()}
      onClick={e=>{if(e.detail===0)engine.interact();}}><span className="k">E</span>{prompt}</button>}
    {exit&&<div className="construction-exit" role="dialog" aria-modal="true" aria-label="작업장에서 나가기">
      <b>섬으로 돌아갈까요?</b><p>{status==='PLAYING'?shift?'완료한 작업분은 정산하고, 장기 근무 추가금은 제외해요.':'지금 나가면 이번 판의 내 보상을 받을 수 없어요.':'서울아레나 공사장 입구로 돌아가요.'}</p>
      <button type="button" className="btn" onClick={()=>engine.coopCancelExit()}>계속하기</button>
      <button type="button" className="btn green" onClick={()=>engine.coopConfirmExit()}>섬으로 돌아가기</button>
    </div>}
  </div>;
}
