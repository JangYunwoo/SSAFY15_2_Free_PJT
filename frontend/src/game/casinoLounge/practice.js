import { GAMES, validateBets, randomInt, shuffledDeck, settleSicBo, settleRoulette, dealBaccarat, settleBaccarat, blackjackValue, blackjackNatural, blackjackDealerHits, blackjackPayout } from './rules.js';

export const PRACTICE_STORAGE_KEY='casino-lounge-practice-v1';
const copy=value=>JSON.parse(JSON.stringify(value));
const initial=()=>({balance:10000,round:null,lastRound:null,history:Object.fromEntries(GAMES.map(g=>[g,[]])),commands:{},sequence:0});

export function createPracticeService({storage=globalThis.localStorage,storageKey=PRACTICE_STORAGE_KEY,random=randomInt,deckFactory=shuffledDeck,now=()=>new Date().toISOString()}={}) {
  let memory=initial();
  function load(){const raw=storage?.getItem(storageKey);if(raw){try{memory=JSON.parse(raw);}catch{throw new Error('연습 저장 데이터를 읽을 수 없어요. 연습 초기화를 이용해 주세요.');}}return memory;}
  function save(data){storage?.setItem(storageKey,JSON.stringify(data));memory=data;}
  function view(round,balance){
    if(!round)return null;
    const {privateState,...publicRound}=copy(round);
    if(privateState){
      const {player,dealer}=privateState,done=round.state==='SETTLED';
      publicRound.visible={playerCards:player,dealerCards:done?dealer:dealer.slice(0,1),dealerHiddenCount:done?0:1,playerScore:blackjackValue(player),dealerVisibleScore:blackjackValue(done?dealer:dealer.slice(0,1))};
      publicRound.allowedActions=done?[]:['HIT','STAND',...(player.length===2&&balance>=round.wagerTotal?['DOUBLE']:[])];
    }
    return publicRound;
  }
  function snapshot(data){return {mode:'practice',wallet:{balance:data.balance},activeRound:view(data.round,data.balance),lastRound:view(data.lastRound,data.balance),history:copy(data.history)};}
  function settle(data,round,settlement){
    round.settlement=settlement;round.payoutTotal=settlement.reduce((s,r)=>s+r.payout,0);round.net=round.payoutTotal-round.wagerTotal;
    if(!Number.isSafeInteger(round.payoutTotal)||!Number.isSafeInteger(data.balance+round.payoutTotal))throw new Error('정확히 계산할 수 있는 칩 수량을 초과했어요.');
    data.balance+=round.payoutTotal;round.balanceAfter=data.balance;round.state='SETTLED';round.stage='COMPLETE';round.allowedActions=[];round.settledAt=now();
    data.round=null;data.lastRound=round;data.history[round.game]=[view(round,data.balance),...data.history[round.game]].slice(0,3);
  }
  function finishBlackjack(data,round){
    const s=round.privateState;
    if(blackjackValue(s.player)<=21)while(blackjackDealerHits(s.dealer))s.dealer.push(s.deck[s.cursor++]);
    const payout=blackjackPayout(s.player,s.dealer,round.wagerTotal);
    settle(data,round,[{target:'hand',wager:round.wagerTotal,payout,net:payout-round.wagerTotal}]);
  }
  async function command(kind,input,key,mutate){
    if(typeof key!=='string'||!key.length)throw new Error('요청 확인 키가 필요해요.');
    const data=copy(load()),fingerprint=JSON.stringify([kind,input]);
    if(Object.hasOwn(data.commands,key)){if(data.commands[key].fingerprint!==fingerprint)throw new Error('같은 요청 키를 다른 행동에 사용할 수 없어요.');return copy(data.commands[key].response);}
    mutate(data);
    const response=snapshot(data);data.commands={...data.commands,[key]:{fingerprint,response}};save(data);return copy(response);
  }
  return {
    async enter(){const data=load();save(data);return snapshot(data);},
    async state(){return snapshot(load());},
    async reset(){const data=initial();save(data);return snapshot(data);},
    start(request,key){return command('start',request,key,data=>{
      if(data.round)throw new Error('진행 중인 블랙잭을 먼저 마쳐 주세요.');
      const {game}=request,bets=validateBets(game,request.bets,data.balance),wagerTotal=bets.reduce((s,b)=>s+b.amount,0);
      data.balance-=wagerTotal;
      const round={id:`practice-${++data.sequence}`,game,version:0,state:'PLAYING',stage:'PLAYER_ACTION',bets,wagerTotal,payoutTotal:0,net:0,balanceAfter:data.balance,visible:{},settlement:[],allowedActions:[],startedAt:now(),settledAt:null};
      if(game==='sicbo'){round.visible={dice:[random(6)+1,random(6)+1,random(6)+1]};settle(data,round,settleSicBo(round.visible.dice,bets));}
      else if(game==='roulette'){round.visible={number:random(37)};settle(data,round,settleRoulette(round.visible.number,bets));}
      else if(game==='baccarat'){round.visible=dealBaccarat(deckFactory(8,random));settle(data,round,settleBaccarat(round.visible,bets));}
      else {
        const deck=deckFactory(6,random),player=[deck[0],deck[2]],dealer=[deck[1],deck[3]];
        round.privateState={deck,cursor:4,player,dealer};data.round=round;
        if(blackjackNatural(player)||blackjackNatural(dealer)){
          const payout=blackjackPayout(player,dealer,wagerTotal);settle(data,round,[{target:'hand',wager:wagerTotal,payout,net:payout-wagerTotal}]);
        }
      }
    });},
    action(id,request,key){return command('action',{id,...request},key,data=>{
      const round=data.round;
      if(!round||round.id!==id||round.version!==request.expectedVersion)throw new Error('경기 상태가 바뀌었어요. 다시 확인해 주세요.');
      const s=round.privateState;
      if(!['HIT','STAND','DOUBLE'].includes(request.action))throw new Error('잘못된 행동이에요.');
      if(request.action==='DOUBLE'){
        if(s.player.length!==2||data.balance<round.wagerTotal)throw new Error('더블은 최초 두 장이고 칩이 충분할 때 가능해요.');
        data.balance-=round.wagerTotal;round.wagerTotal*=2;round.bets=[{target:'hand',amount:round.wagerTotal}];
      }
      round.version++;
      if(request.action!=='STAND')s.player.push(s.deck[s.cursor++]);
      if(request.action!=='HIT'||blackjackValue(s.player)>=21)finishBlackjack(data,round);
      else round.balanceAfter=data.balance;
    });},
    leave(key){return command('leave',{},key,data=>{if(data.round){data.round.version++;finishBlackjack(data,data.round);}});},
  };
}
