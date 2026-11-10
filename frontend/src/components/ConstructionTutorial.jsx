import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { prefs } from '../game/prefs.js';
import { constructionLesson,CONSTRUCTION_TUTORIAL_KEY } from '../game/coopTutorial.js';
import { useI18n } from '../i18n.js';

const STEPS=['constructionStepPick','constructionStepCarry','constructionStepAssemble','constructionStepRoof'];

export default function ConstructionTutorial(){
  const { t } = useI18n();
  const c=useUi(s=>s.coop),exit=useUi(s=>s.coopExitPrompt);
  const [open,setOpen]=useState(()=>!prefs.get(CONSTRUCTION_TUTORIAL_KEY));
  const lesson=constructionLesson(c);
  if(!lesson||exit)return null;
  const close=()=>{prefs.set(CONSTRUCTION_TUTORIAL_KEY,true);setOpen(false);};
  if(!open)return <button type="button" className="construction-tutorial-toggle" onClick={()=>setOpen(true)}>{t('constructionHowToPlay')}</button>;
  return <aside className="construction-tutorial" aria-label={t('constructionTutorialAria')}>
    <div className="construction-tutorial-heading"><b>{t('constructionFirstTime')}</b><button type="button" aria-label={t('constructionTutorialFold')} onClick={close}>{t('constructionFold')}</button></div>
    <div className="construction-tutorial-steps" aria-label={t('constructionStepAria', { step: lesson.step })}>
      {STEPS.map((key,i)=><span key={key} className={lesson.step===i+1?'current':lesson.step>i+1?'done':''}>{lesson.step>i+1?'✓ ':''}{t(key)}</span>)}
    </div>
    <strong>{lesson.title}</strong><p>{lesson.text}</p><small>{lesson.hint}</small>
    {lesson.id==='done'&&<button type="button" className="btn green" onClick={close}>{t('constructionGotIt')}</button>}
  </aside>;
}
