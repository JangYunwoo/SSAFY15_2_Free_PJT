import {useEffect,useRef,useState} from 'react';

export default function ConstructionEntry({engine}){
  const [busy,setBusy]=useState(false),first=useRef(null);
  const choose=async choice=>{if(busy)return;setBusy(true);try{await engine.constructionChoose(choice);}finally{setBusy(false);}};
  useEffect(()=>{
    first.current?.focus();
    const key=e=>{if(e.code==='Escape'){e.preventDefault();engine.constructionChoose('close');}};
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  },[engine]);
  return <div className="construction-entry-shade"><section className="construction-entry" role="dialog" aria-modal="true" aria-labelledby="construction-entry-title">
    <small>서울아레나 공사 현장</small><h2 id="construction-entry-title">어떻게 지을까요?</h2>
    <button ref={first} type="button" disabled={busy} onClick={()=>choose('solo')}><b>혼자 짓기</b><span>내 숙련도에 맞춰 4개 공정 진행</span></button>
    <button type="button" disabled={busy} onClick={()=>choose('team')}><b>함께 짓기 · 2~4명</b><span>같은 공사장에서 6단계 협동 건설</span></button>
    <button type="button" className="btn" disabled={busy} onClick={()=>choose('close')}>돌아가기</button>
  </section></div>;
}
