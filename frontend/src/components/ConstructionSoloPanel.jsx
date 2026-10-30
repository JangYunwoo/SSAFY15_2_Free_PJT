import {useEffect,useRef,useState} from 'react';
import {useUi} from '../game/ui.js';

export default function ConstructionSoloPanel({engine}){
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
    }).catch(e=>{if(!disposed)setError(e.message||'공사 화면을 열지 못했어요.');});
    return()=>{disposed=true;game?.dispose();};
  },[engine,run?.ticketId]);
  return <div className="construction-solo-root" style={{position:'fixed',inset:0,zIndex:100,background:'#FFFAEA'}}>
    <div ref={root}/>{error&&<div role="alert">{error}<button onClick={()=>engine.constructionSoloClose()}>서울섬으로 돌아가기</button></div>}
  </div>;
}
