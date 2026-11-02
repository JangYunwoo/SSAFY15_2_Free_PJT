export function battleObserverSubject(room,me,fallbackLook={}){
  const subject=room?.players?.find(player=>player.id===room.observer)||me;
  const look=subject?.look||(subject?.id===me?.id?fallbackLook:{});
  return {subject,look,key:`${subject?.id||''}:${JSON.stringify(look)}`};
}

export function battleObserverPresentation(room,me){
  const subject=room?.players?.find(player=>player.id===room.observer)||me;
  const active=!!me&&!me.alive&&!!subject&&subject.id!==me.id;
  const team=Number(subject?.team)||0;
  const teamKey=team===1?'blue':team===2?'red':'neutral';
  const teamLabel=team===1?'블루팀':team===2?'레드팀':'팀 정보 없음';
  const opponent=room?.gameMode==='team'&&Number(me?.team)>0&&team>0&&team!==Number(me.team);
  const relation=opponent?'상대 관전 중':'관전 중';
  const name=String(subject?.name||'참가자');
  return {active,subject,key:active?String(subject.id):'',team,teamKey,teamLabel,opponent,relation,name,text:active?`${relation} · ${teamLabel} · ${name}`:''};
}
