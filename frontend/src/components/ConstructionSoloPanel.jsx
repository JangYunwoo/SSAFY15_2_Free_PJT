import {useEffect,useRef,useState} from 'react';
import {useUi} from '../game/ui.js';
import { useI18n } from '../i18n.js';

export default function ConstructionSoloPanel({engine}){
  const { t } = useI18n();
  const run=useUi(s=>s.constructionSolo),root=useRef(null),[error,setError]=useState('');
  useEffect(()=>{
    let disposed=false,game;
    if(!run)return;
    setError('');
    import('../constructionGame.js').then(({mountConstructionGame})=>{
      if(disposed)return;
      game=mountConstructionGame(root.current,{integrated:true,initialProfile:run.profile,look:run.look,
        onComplete:state=>engine.constructionSoloFinish(state),onExit:()=>engine.constructionSoloClose(),
        onReplay:()=>engine.constructionSoloReplay()});
    }).catch(e=>{if(!disposed)setError(e.message||t('constructionOpenFailed'));});
    return()=>{disposed=true;game?.dispose();};
  },[engine,run?.ticketId]);
  return <div className="construction-solo-root" style={{position:'fixed',inset:0,zIndex:100,background:'#FFFAEA'}}>
    <div ref={root}/>{error&&<div role="alert">{error}<button onClick={()=>engine.constructionSoloClose()}>{t('constructionReturnSeoul')}</button></div>}
  </div>;
}
