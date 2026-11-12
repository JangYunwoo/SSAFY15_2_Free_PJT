import {battleFpsOptions} from './battleFpsMaps.js';

export const MULTIPLAYER_COPY=Object.freeze({
  title:'멀티플레이',back:'연습 선택으로',quick:'매칭 찾기',create:'방 만들기',join:'코드로 참가',resume:'이전 경기로 돌아가기',refresh:'새로고침',leave:'방에서 나가기',ready:'준비 완료',unready:'준비 취소',start:'경기 시작',copy:'코드 복사',retry:'다시 연결',
});

export function normalizeBattleJoinCode(value){return String(value??'').normalize('NFKC').trim().toUpperCase().replace(/[\s-]/g,'');}
export function validBattleJoinCode(value){return /^[A-HJ-NP-Z2-9]{6}$/.test(normalizeBattleJoinCode(value));}
export function battleRoomSummary(room={}){
  return {id:String(room.id??''),name:String(room.name||room.roomName||'동글스울 대기실'),count:Math.max(0,Number(room.count??room.players?.length)||0),capacity:Math.max(1,Number(room.capacity??room.maxPlayers)||8),minPlayers:Math.max(1,Number(room.minPlayers)||2),visibility:room.visibility||'public',lobbyMode:room.lobbyMode||'queue',gameMode:room.gameMode==='team'?'team':'solo',...(room.combatEngine==='fps'?battleFpsOptions(room.mapId):{})};
}
export function battleLobbyModel(room={},connection='online'){
  const players=(room.players||[]).map(p=>({...p,id:String(p.id),name:String(p.name||'참가자'),ready:p.ready===true,connected:p.connected===true}));
  const you=String(room.you??''),host=String(room.host??''),me=players.find(p=>p.id===you),custom=room.lobbyMode==='custom';
  const capacity=Math.max(players.length,Number(room.capacity??room.maxPlayers)||8),minPlayers=Math.max(1,Number(room.minPlayers)||2);
  const connected=players.filter(p=>p.connected).length,ready=players.filter(p=>p.ready).length;
  const isOnline=connection==='online',waiting=(room.phase||'waiting')==='waiting';
  let startReason=room.startReason||'';
  if(!startReason){
    if(!isOnline)startReason='연결을 복구하고 있어요. 잠시 기다려 주세요.';
    else if(!waiting)startReason='경기를 준비하고 있어요.';
    else if(players.length<minPlayers)startReason=`${minPlayers-players.length}명이 더 모이면 시작할 수 있어요.`;
    else if(connected<players.length)startReason='모든 참가자의 연결을 기다리고 있어요.';
    else if(ready<players.length)startReason='모두 준비되면 방장이 시작을 눌러 주세요.';
    else startReason='모두 준비됐어요. 방장이 시작을 눌러 주세요.';
  }
  return {id:String(room.id??''),name:String(room.roomName||room.name||(custom?'동글서울 대기실':'빠른 매칭 대기실')),code:String(room.joinCode||room.code||''),visibility:room.visibility||'public',custom,gameMode:room.gameMode==='team'?'team':'solo',players,you,host,me,isHost:host===you,capacity,minPlayers,connected,ready,isOnline,waiting,canReady:isOnline&&waiting&&!!me?.connected,canStart:isOnline&&waiting&&(room.canStart??(players.length>=minPlayers&&connected===players.length&&ready===players.length)),startReason,aiFill:Math.max(0,Math.min(7,Number(room.aiFill)||0)),maxAiFill:Math.max(0,Math.min(7,capacity-players.filter(p=>!p.bot).length)),queueSeconds:Math.max(0,Math.ceil(room.queueIn||0)),graceSeconds:Math.max(0,Number(room.reconnectGraceSeconds)||30)};
}
export function battleConnectionCopy(connection='online',graceSeconds=30){
  if(connection==='online')return {kind:'online',label:'연결됨',detail:'친구들과 같은 경기장에 있어요.'};
  if(connection==='connecting')return {kind:'connecting',label:'연결 확인 중',detail:'대기실에 연결하고 있어요.'};
  if(connection==='finished')return {kind:'finished',label:'경기 종료',detail:'경기 결과를 확인할 수 있어요.'};
  return {kind:'offline',label:'다시 연결 중',detail:`연결이 돌아오면 자동으로 복귀해요. 최대 ${graceSeconds}초 동안 자리를 보관합니다.`};
}
export function battleLobbyPlayerStatus(player){
  if(!player.connected){const seconds=Math.max(0,Math.ceil((player.reconnectMs||0)/1000));return seconds?`다시 연결 중 · ${seconds}초`:'연결 확인 중';}
  return player.ready?'준비 완료':'준비 중';
}

export function filterBattleRooms(rooms=[],{name='',mapId='',gameMode='',vacancies=false}={}){
  const query=name.trim().toLocaleLowerCase();
  return rooms.filter(room=>!room.phase||room.phase==='waiting').map(battleRoomSummary).filter(room=>
    room.visibility!=='private'&&room.name.toLocaleLowerCase().includes(query)&&
    (!mapId||(room.mapId||'classic')===mapId)&&(!gameMode||room.gameMode===gameMode)&&
    (!vacancies||room.count<room.capacity));
}
