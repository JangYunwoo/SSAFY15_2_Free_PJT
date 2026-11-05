import { useUi } from '../game/ui.js';
import CoopPanel from './CoopPanel.jsx';
import ConstructionTutorial from './ConstructionTutorial.jsx';
import { useI18n } from '../i18n.js';

export default function ConstructionHud({engine}) {
  const { t } = useI18n();
  const prompt=useUi(s=>s.prompt),exit=useUi(s=>s.coopExitPrompt),status=useUi(s=>s.coop?.status);
  const network=useUi(s=>s.net?.status),skill=useUi(s=>s.coop?.skillGame),phase=useUi(s=>s.coop?.phase),shift=useUi(s=>s.coop?.shiftMinutes);
  const pad=code=>({onPointerDown:e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);engine.padKey(code,true);},
    onPointerUp:()=>engine.padKey(code,false),onPointerCancel:()=>engine.padKey(code,false),onLostPointerCapture:()=>engine.padKey(code,false)});
  return <div className="construction-hud">
    <CoopPanel engine={engine}/>
    <ConstructionTutorial/>
    <div className="construction-help">{t('constructionMove')} · {skill&&phase!=='ROOF'?t('constructionKeysTiming'):skill?t('constructionKeysRoof'):t('constructionKeysBasic')} · {t('constructionKeysExit')}</div>
    {network!=='online'&&<div className="construction-network">{t('constructionReconnecting')}</div>}
    <div className="construction-pad" aria-label={t('constructionPadAria')}>
      <button type="button" aria-label={t('constructionForward')} {...pad('KeyW')}>↑</button>
      <div><button type="button" aria-label={t('constructionLeft')} {...pad('KeyA')}>←</button><button type="button" aria-label={t('constructionBackward')} {...pad('KeyS')}>↓</button><button type="button" aria-label={t('constructionRight')} {...pad('KeyD')}>→</button></div>
    </div>
    {prompt&&!exit&&<button id="prompt" type="button"
      onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);engine.interact();}}
      onPointerUp={()=>engine.coopRelease()} onPointerCancel={()=>engine.coopRelease()} onLostPointerCapture={()=>engine.coopRelease()}
      onClick={e=>{if(e.detail===0)engine.interact();}}><span className="k">E</span>{prompt}</button>}
    {exit&&<div className="construction-exit" role="dialog" aria-modal="true" aria-label={t('constructionExitAria')}>
      <b>{t('constructionExitTitle')}</b><p>{status==='PLAYING'?shift?t('constructionExitShift'):t('constructionExitNoReward'):t('constructionExitEntrance')}</p>
      <button type="button" className="btn" onClick={()=>engine.coopCancelExit()}>{t('constructionContinue')}</button>
      <button type="button" className="btn green" onClick={()=>engine.coopConfirmExit()}>{t('constructionReturnIsland')}</button>
    </div>}
  </div>;
}
