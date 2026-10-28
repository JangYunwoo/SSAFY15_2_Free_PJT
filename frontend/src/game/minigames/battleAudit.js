import axe from 'axe-core';

/** Opt-in development audit. No telemetry; results stay in the page or a local download. */
export function installBattleAudit(getGame) {
  const trigger=document.createElement('button');trigger.type='button';trigger.className='battle-audit-trigger';trigger.textContent='UX 점검';trigger.setAttribute('aria-label','개발용 UX 접근성 점검');
  let report;
  const run=async()=>{
    trigger.disabled=true;
    try {
      const result=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}});
      const regions=['.battle-top','.battle-health','.battle-inventory','.battle-tools','.battle-minimap','.battle-pickup','.battle-controls-hint','.battle-compass','.battle-zone-label','.battle-connection','.battle-feedback'];
      const boxes=regions.flatMap(selector=>{const el=document.querySelector(selector);if(!el||el.getBoundingClientRect().width===0||getComputedStyle(el).display==='none')return [];const {x,y,width,height}=el.getBoundingClientRect();return [{selector,x,y,width,height}];});
      const overlaps=[];
      for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];if(a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y)overlaps.push([a.selector,b.selector]);}
      report={at:new Date().toISOString(),viewport:{width:innerWidth,height:innerHeight},axeVersion:axe.version,
        violations:result.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),
        incomplete:result.incomplete.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),passes:result.passes.length,overlaps,regions:boxes,
        limitations:'Canvas 사격감·게임 밸런스는 별도 실플레이 검증이 필요합니다.'};
      const panel=document.createElement('dialog');panel.className='battle-settings battle-audit-report';panel.setAttribute('aria-label','UX 점검 결과');
      const heading=document.createElement('h2');heading.textContent=`UX 점검 · 위반 ${report.violations.length} · HUD 겹침 ${overlaps.length}`;
      const pre=document.createElement('pre');pre.textContent=JSON.stringify(report,null,2);const close=document.createElement('button');close.type='button';close.className='btn';close.textContent='점검 닫기';close.onclick=()=>panel.close();panel.onkeydown=e=>e.stopPropagation();panel.onclose=()=>panel.remove();
      const download=document.createElement('button');download.type='button';download.className='btn';download.textContent='결과 JSON 저장';download.onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='battle-ux-audit.json';a.click();URL.revokeObjectURL(url);};
      panel.append(heading,pre,close,download);document.body.append(panel);panel.showModal();close.focus();
    } catch(error){getGame()?.feedback('UX 점검 실패: '+error.message);}
    finally {trigger.disabled=false;}
  };
  trigger.onclick=run;document.body.append(trigger);
  const game=getGame();if(game)game.runUxAudit=run;
}
