import React from 'react';
import { createRoot } from 'react-dom/client';
import PokerPanel from '../../src/components/PokerPanel.jsx';
import ChatBox from '../../src/components/ChatBox.jsx';
import { ui } from '../../src/game/ui.js';
import '../../src/styles/style.css';

const names=['나','오현민','타도재욱','서울섬최강의포커플레이어','고양이딜러','금요일의에이스'];
const wallets={coinBalance:1000000,chipBalance:2400};
const base={id:'fixture-room',name:'친구들과 반복 플레이하는 홀덤',me:'me',host:'me',solo:false,phase:'playing',rounds:3,buyIn:200,setNumber:1,roundInSet:2,hand:2,street:'turn',revision:1,turn:'me',seconds:21,pot:120,board:[51,33,5,13],coinBalance:1000000,chipBalance:2400,currency:'COIN',handCurrency:'COIN',setComplete:false,settlementPending:false,settlements:[],awards:[],myHand:{name:'원 페어',detail:'A',complete:true,cards:[38,51,33,11,5]},actions:{own:true,call:20,check:false,canRaise:true,allin:true,min:40,max:240,minimumBet:2},message:'내 차례',chat:[{id:'message1',playerId:'p1',sequence:1,name:'오현민',text:'이번엔 좋은 패다 ㅋㅋ',at:1},{id:'message2',playerId:'p2',sequence:2,name:'타도재욱',text:'안 속아!',at:2},{id:'message3',playerId:'me',sequence:3,name:'나',text:'리버까지 가보자!',at:3}],players:names.map((name,i)=>({id:i===0?'me':`p${i}`,name,chips:i===0?240:180-i*10,bet:20,inHand:true,folded:false,left:false,dealer:i===1,cards:i===0?[38,11]:[],lastAction:'call',actionAmount:20,showdownHand:null}))};
let room=structuredClone(base), revision=1, hand=2;
const lobbyRooms=[{id:"fixture-room",name:"오현민의 포커",count:3,buyIn:200,rounds:3,phase:"waiting",canJoin:true},{id:"r2",name:"가볍게 한 판",count:2,buyIn:100,rounds:1,phase:"waiting",canJoin:true},{id:"r3",name:"오늘은 올인",count:5,buyIn:500,rounds:5,phase:"waiting",canJoin:true},{id:"r4",name:"퇴근 후 홀덤",count:4,buyIn:200,rounds:3,phase:"playing",canJoin:false},{id:"r5",name:"우리끼리 한 테이블",count:6,buyIn:1000,rounds:5,phase:"waiting",canJoin:true}];
const fixture={requests:[],blocked:[],state:'playing',api:'Fixture responses only; real backend requests are blocked.',setState(state){
  fixture.state=state;room=state==='lobby'?null:structuredClone(base);
  if(!room)return;room.revision=++revision;room.hand=hand;
  if(state==='spectating'||state==='spectating-showdown'){
    room.me='watcher';room.host='p0';room.players[0].id='p0';room.players[0].name='방장';room.players.forEach(p=>{p.cards=[];});
    room.spectating=true;room.spectatorCount=1;room.myHand=null;room.actions=null;room.canTakeSeat=state==='spectating-showdown';
    if(room.canTakeSeat){room.phase='showdown';room.players.pop();room.turn=null;}
  }
  if(state==='waiting'){room.phase='waiting';room.hand=0;room.roundInSet=0;room.board=[];room.myHand=null;room.players.forEach(p=>{p.cards=[];p.inHand=false});}
  if(state==='showdown'||state==='settled'||state==='won'||state==='split'){room.phase='showdown';room.turn=null;room.actions.own=false;room.board.push(44);room.players.forEach((p,i)=>{if(i>0){p.cards=i===2?[]:[i+2,15+i];p.folded=i===2;p.showdownHand=i===2?null:{name:i===3?'포카드':'원 페어',detail:'7'}}});room.myHand={name:'투 페어',detail:'A · 7',complete:true,cards:[51,38,5,44,11]};room.awards=[{id:'p3',name:names[3],winner:true,prize:120,refund:0,pots:['메인 팟 승리'],hand:'포카드'}];}
  if(state==='split')room.awards=[{id:'p3',name:names[3],winner:true,prize:80,hand:'포카드'},{id:'p1',name:names[1],winner:true,prize:40,hand:'풀 하우스'}];
  if(state==='won')room.awards=[{id:'me',name:'나',winner:true,prize:120,refund:0,pots:['메인 팟 승리'],hand:'투 페어'}];
  if(state==='settled'){room.setComplete=true;room.roundInSet=3;room.settlements=room.players.map(p=>({id:p.id,name:p.name,buyIn:200,gross:p.id==='me'?240:200,profit:p.id==='me'?40:0,fee:p.id==='me'?4:0,payout:p.id==='me'?236:200}));}
}};
fixture.nextHand=state=>{hand++;fixture.setState(state)};
fixture.setCurrency=currency=>{room.currency=currency;room.handCurrency=currency;room.revision=++revision;};
fixture.setChat=count=>{room.chat=Array.from({length:count},(_,i)=>({id:`message-${i}`,playerId:'p1',sequence:i+1,name:names[1],text:`메시지 ${i+1} · ${'긴 채팅 내용 '.repeat(6)}`,at:i}));room.revision=++revision;};
window.pokerFixture=fixture;
if(new URLSearchParams(location.search).get('view')==='lobby')fixture.setState('lobby');
window.fetch=async(input,init={})=>{
  const url=new URL(typeof input==='string'?input:input.url,location.href),method=init.method||'GET',path=url.pathname;
  if(!path.startsWith('/api/'))throw new Error('Unexpected fixture fetch: '+path);
  fixture.requests.push(method+' '+path);
  if(method==='POST'&&path.endsWith('/poker/rooms')&&fixture.failCreate)return new Response(JSON.stringify({message:'지갑이 부족해요'}),{status:409,headers:{'Content-Type':'application/json'}});
  if(method==='POST'&&path.endsWith('/chat')&&fixture.failChat)return new Response(JSON.stringify({message:'채팅을 잠시 후 다시 보내 주세요'}),{status:409,headers:{'Content-Type':'application/json'}});
  const body=init.body?JSON.parse(init.body):null;
  if(method==='POST'&&path.endsWith('/poker/rooms'))fixture.lastCreate=body;
  let result;
  if(path==='/api/v1/auth/csrf')result={headerName:'X-Fixture-CSRF',token:'local-only'};
  else if(path==='/api/v1/me')result={player:{id:'me'}};
  else if(method==='GET'&&path.endsWith('/poker/rooms'))result={items:lobbyRooms};
  else if(method==='GET'&&(path.endsWith('/poker/me')||path.endsWith('/poker/rooms/fixture-room')))result=room?{...room,coinBalance:wallets.coinBalance}:null;
  else if(path.endsWith('/window/close'))result={ok:true};
  else if(path.endsWith('/spectate')){fixture.setState('spectating');result=room;}
  else if(path.endsWith('/settings')){room.nextSettings=body;room.revision=++revision;result=structuredClone(room);}
  else if(path.endsWith('/poker/rooms')||path.endsWith('/join')){fixture.setState('waiting');if(body?.rounds)room.rounds=body.rounds;if(body?.buyIn)room.buyIn=body.buyIn;if(body?.currency){room.currency=body.currency;room.handCurrency=body.currency;}result=room;}
  else if(path.endsWith('/chat')){room.chat.push({id:crypto.randomUUID(),playerId:room.me,name:'나',sequence:room.chat.length+1,text:body.text,at:Date.now()});if(room.chat.length>30)room.chat.shift();result=structuredClone(room);if(fixture.chatDelay)await new Promise(resolve=>setTimeout(resolve,fixture.chatDelay));}
  else if(path.endsWith('/actions')){fixture.setState('playing');result=room;}
  else if(path.endsWith('/leave')){room=null;result={ok:true};}
  else if(path==='/api/v1/casino/chips')result=wallets;
  else if(path==='/api/v1/casino/chips/exchange'){const quantity=body.quantity;wallets.chipBalance+=body.direction==='BUY'?quantity:-quantity;wallets.coinBalance+=body.direction==='BUY'?-quantity*100:quantity*100;result=wallets;}
  else{fixture.blocked.push(method+' '+path);return new Response(JSON.stringify({message:'Fixture blocks unknown API'}),{status:409});}
  return new Response(result==null?null:JSON.stringify(result),{status:result==null?204:200,headers:{'Content-Type':'application/json'}});
};
ui.set({player:{id:'me'},account:{authenticated:true,id:'fixture-account'},casino:{kind:'poker'},casinoChips:wallets.chipBalance,net:{status:'online'},chat:[{key:'global-1',id:'m1',name:'서울 주민',text:'전체 채팅입니다',at:Date.now(),got:Date.now()}]});
const engine={closeCasino(){},marketWallet(){},openCasinoLounge(){},openChat(){ui.set({chatOpen:true,chatHidden:false});},closeChat(){ui.set({chatOpen:false});},hideChat(){ui.set({chatOpen:false,chatHidden:true});},say(text){fixture.globalSent=text;},emote(){}};
const hudScale=Number(new URLSearchParams(location.search).get('hudScale'));
const panel=<PokerPanel engine={engine} onBackToGames={()=>{}} />;
const globalChat=new URLSearchParams(location.search).has('globalChat');
createRoot(document.getElementById('root')).render(hudScale || globalChat ? <section id="hud" style={{'--hud-scale':hudScale || 1}}>{panel}{globalChat && <ChatBox engine={engine} />}</section> : panel);
