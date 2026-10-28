import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { prefs } from '../game/prefs.js';
import { constructionLesson,CONSTRUCTION_TUTORIAL_KEY } from '../game/coopTutorial.js';

export default function ConstructionTutorial(){
  const c=useUi(s=>s.coop),exit=useUi(s=>s.coopExitPrompt);
  const [open,setOpen]=useState(()=>!prefs.get(CONSTRUCTION_TUTORIAL_KEY));
  const lesson=constructionLesson(c);
  if(!lesson||exit)return null;
  const close=()=>{prefs.set(CONSTRUCTION_TUTORIAL_KEY,true);setOpen(false);};
  if(!open)return <button type="button" className="construction-tutorial-toggle" onClick={()=>setOpen(true)}>？ 게임 방법</button>;
  return <aside className="construction-tutorial" aria-label="공사 게임 튜토리얼">
    <div className="construction-tutorial-heading"><b>처음이라면 이렇게!</b><button type="button" aria-label="튜토리얼 접기" onClick={close}>접기</button></div>
    <div className="construction-tutorial-steps" aria-label={`${lesson.step} / 4 단계`}>
      {['줍기','운반','조립','지붕'].map((text,i)=><span key={text} className={lesson.step===i+1?'current':lesson.step>i+1?'done':''}>{lesson.step>i+1?'✓ ':''}{text}</span>)}
    </div>
    <strong>{lesson.title}</strong><p>{lesson.text}</p><small>{lesson.hint}</small>
    {lesson.id==='done'&&<button type="button" className="btn green" onClick={close}>알겠어요</button>}
  </aside>;
}
