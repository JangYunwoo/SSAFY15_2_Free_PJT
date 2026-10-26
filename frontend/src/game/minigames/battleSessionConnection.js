/** Wall-clock reconnect information is separate from the authoritative match clock. */
export function battleConnectionModel({connection='connecting',lostAt=0,now=Date.now(),graceSeconds=30,wantsConnection=true,finished=false}={}){
  if(finished||connection==='online')return {visible:false,state:'online',message:'연결됨',remaining:0,canRetry:false};
  const grace=Math.max(1,Number(graceSeconds)||30),elapsed=lostAt?Math.max(0,now-lostAt)/1000:0,remaining=Math.max(0,Math.ceil(grace-elapsed));
  const failed=!wantsConnection||remaining===0;
  return {visible:true,state:failed?'failed':lostAt?'reconnecting':'connecting',remaining,
    message:failed?'자동 재접속을 마쳤어요. 다시 연결하거나 경기에서 나갈 수 있어요.':lostAt?'연결이 끊겨 같은 경기에 다시 접속하고 있어요.':'경기 서버에 연결하고 있어요.',canRetry:failed};
}

export function battleRoundStatus(room,me){
  if(!room)return '멀티플레이 · 총 제작 · 연습';
  const players=room.players||[];
  if(room.phase==='waiting')return `${room.roomName||'빠른 매칭'} · 참가 ${players.length}/${room.maxPlayers||8}명${room.lobbyMode==='custom'?` · 준비 ${room.readyCount||0}/${players.length}명`:''}`;
  if(room.phase==='countdown')return `경기 시작까지 ${Math.max(1,Math.ceil(room.countdown||0))}초`;
  if(room.phase==='finished')return `경기 종료${me?.placement>0?' · '+me.placement+'위':''}`;
  return `${room.practice?'BOT 연습':'멀티플레이'} · 생존 ${players.filter(p=>p.alive).length}명 · ${Math.floor(room.elapsed||0)}초${me&&!me.alive?' · 관전':''}`;
}
