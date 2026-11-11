import {useEffect,useRef,useState} from 'react';
import {useUi} from '../game/ui.js';
import {ConstructionTeamClient} from '../game/constructionTeamClient.js';

export default function ConstructionTeamPanel({engine}) {
  const run=useUi(s=>s.constructionTeam),online=useUi(s=>s.net?.status==='online'),root=useRef(null),[error,setError]=useState('');
  useEffect(()=>{
    if(!run)return;
    let disposed=false,game;
    const network=new ConstructionTeamClient({myId:run.myId,getSession:()=>engine.constructionTeamSession(),send:message=>engine.constructionTeamInput(message),isOnline:()=>engine.constructionTeamOnline()});
    import('../constructionGame.js').then(({mountConstructionGame})=>{
      if(disposed)return;
      game=mountConstructionGame(root.current,{integrated:true,network,look:run.look,peerLook:id=>engine.constructionTeamLook(id),
        onExit:()=>engine.constructionTeamClose(),onComplete:()=>engine.constructionTeamFinish()});
    }).catch(e=>{if(!disposed)setError(e.message||'협동 공사장을 열지 못했어요.');});
    return()=>{disposed=true;network.dispose();game?.dispose();};
  },[engine,run?.sessionId]);
  if(!run)return null;
  const session=run.session,failed=session.status==='FINISHED'&&session.outcome!=='SUCCESS';
  return <div className="construction-solo-root construction-team-root" style={{position:'fixed',inset:0,zIndex:100,background:'#FFFAEA'}}>
    <div ref={root}/>
    <div className="construction-team-crew" aria-label="함께 공사 중인 주민">
      {(session.lab?.workers||[]).map(p=><span key={p.id} className={p.id===run.myId?'me':''}>
        <b>{p.nickname}{p.id===run.myId?' (나)':''}</b> · {!p.online?'재접속 대기':session.lab.operator===p.id?'크레인':session.lab.manualBy===p.id?'직접 시공':session.lab.roofBy===p.id?'지붕 조립':`운반 ${p.carry.length}/2`}
      </span>)}
    </div>
    {!online&&<p className="construction-team-connection" role="status">연결을 복구하고 있어요. 내 조작은 잠시 멈춥니다.</p>}
    {(error||failed)&&<div className="construction-team-notice" role="alert"><p>{error||'공사 시간이 끝났어요. 이번 공사의 기여도에 따라 정산됩니다.'}</p><button onClick={()=>engine.constructionTeamClose()}>서울섬으로 돌아가기</button></div>}
  </div>;
}
