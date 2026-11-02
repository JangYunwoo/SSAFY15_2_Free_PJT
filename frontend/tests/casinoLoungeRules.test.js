import test from 'node:test';
import assert from 'node:assert/strict';
import { WHEEL_ORDER, rouletteColor, rouletteLanding, validateBets, randomInt, shuffledDeck, settleSicBo, settleRoulette, baccaratCardValue, baccaratScore, bankerDraws, dealBaccarat, settleBaccarat, blackjackValue, blackjackNatural, blackjackDealerHits, blackjackPayout } from '../src/game/casinoLounge/rules.js';
import { createPracticeService, PRACTICE_STORAGE_KEY } from '../src/game/casinoLounge/practice.js';

const bet=(target,amount=100)=>({target,amount});
const storage=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),data};};
const card=(value)=>value===1?12:value-2;
const fixedDeck=(cards)=>()=>[...cards,...Array(312).fill(8)];

test('all 216 Sic Bo outcomes settle sums, triples and appearances',()=>{
  let count=0,triples=0;
  for(let a=1;a<=6;a++)for(let b=1;b<=6;b++)for(let c=1;c<=6;c++){
    const dice=[a,b,c],sum=a+b+c,triple=a===b&&b===c;
    const result=Object.fromEntries(settleSicBo(dice,['small','big','odd','even','triple',...Array.from({length:6},(_,i)=>`number:${i+1}`)].map(t=>bet(t))).map(r=>[r.target,r.payout]));
    assert.equal(result.small,!triple&&sum>=4&&sum<=10?200:0);
    assert.equal(result.big,!triple&&sum>=11&&sum<=17?200:0);
    assert.equal(result.odd,!triple&&sum%2===1?200:0);
    assert.equal(result.even,!triple&&sum%2===0?200:0);
    assert.equal(result.triple,triple?3100:0);
    for(let n=1;n<=6;n++){const hits=dice.filter(d=>d===n).length;assert.equal(result[`number:${n}`],hits?(hits+1)*100:0);}
    count++;if(triple)triples++;
  }
  assert.equal(count,216);assert.equal(triples,6);
});
test('European wheel contains each number once and canonical colors',()=>{
  assert.deepEqual([...WHEEL_ORDER].sort((a,b)=>a-b),Array.from({length:37},(_,i)=>i));
  assert.equal(rouletteColor(0),'green');
  assert.equal(WHEEL_ORDER.filter(n=>rouletteColor(n)==='red').length,18);
  assert.equal(WHEEL_ORDER.filter(n=>rouletteColor(n)==='black').length,18);
  assert.equal(rouletteColor(17),'black');assert.equal(rouletteColor(32),'red');
});
test('all 37 roulette results settle number, parity and ranges with zero excluded',()=>{
  for(let number=0;number<=36;number++){
    const targets=['red','black','odd','even','low','high','dozen:1','dozen:2','dozen:3',`number:${number}`];
    const payouts=Object.fromEntries(settleRoulette(number,targets.map(t=>bet(t))).map(r=>[r.target,r.payout]));
    assert.equal(payouts[`number:${number}`],3600);
    assert.equal(payouts.odd,number>0&&number%2===1?200:0);
    assert.equal(payouts.even,number>0&&number%2===0?200:0);
    assert.equal(payouts.low,number>=1&&number<=18?200:0);
    assert.equal(payouts.high,number>=19?200:0);
    for(let d=1;d<=3;d++)assert.equal(payouts[`dozen:${d}`],number>=(d-1)*12+1&&number<=d*12?300:0);
    assert.equal(payouts.red+payouts.black,number===0?0:200);
  }
});
test('ball lands at the selected pocket after arbitrary wheel rotation',()=>{
  for(const angle of [-725,0,27.7,360,1850])for(const number of WHEEL_ORDER){
    const final=rouletteLanding(number,angle);
    const relative=((final-angle+90)%360+360)%360;
    const index=Math.round(relative/(360/37))%37;
    assert.equal(WHEEL_ORDER[index],number);
  }
});
test('baccarat banker third-card matrix covers every point',()=>{
  const draws=[Array.from({length:10},(_,i)=>i),Array.from({length:10},(_,i)=>i),Array.from({length:10},(_,i)=>i),[0,1,2,3,4,5,6,7,9],[2,3,4,5,6,7],[4,5,6,7],[6,7],[],[],[]];
  for(let b=0;b<=9;b++){assert.equal(bankerDraws(b,null),b<=5);for(let third=0;third<=9;third++)assert.equal(bankerDraws(b,third),draws[b].includes(third),`banker ${b}, third ${third}`);}
});
test('baccarat naturals stop at four cards and face cards count zero',()=>{
  for(const value of [8,9]){
    const round=dealBaccarat([card(value),card(2),card(10),card(2),card(5),card(6)]);
    assert.equal(round.cardsUsed,4);assert.equal(round.playerScore,value);
  }
  for(const id of [8,9,10,11])assert.equal(baccaratCardValue(id),0);
  assert.equal(baccaratScore([12,7]),0);
});
test('baccarat player stand and third-card cases deal in the defined order',()=>{
  const stand=dealBaccarat([card(3),card(2),card(3),card(3),card(7)]);
  assert.equal(stand.playerCards.length,2);assert.equal(stand.bankerCards.length,3);assert.equal(stand.bankerScore,2);
  const thirdEight=dealBaccarat([card(2),card(1),card(2),card(2),card(8),card(4)]);
  assert.equal(thirdEight.playerCards.length,3);assert.equal(thirdEight.bankerCards.length,2);
});
test('baccarat 500 banker pays 975 and ties return both main bets',()=>{
  assert.equal(settleBaccarat({playerScore:3,bankerScore:7},[bet('banker',500)])[0].payout,975);
  assert.deepEqual(settleBaccarat({playerScore:7,bankerScore:7},[bet('player'),bet('banker'),bet('tie')]).map(r=>r.payout),[100,100,900]);
});
test('baccarat dealing follows the third-card matrix across initial totals',()=>{
  const drawSets=[[0,1,2,3,4,5,6,7,8,9],[0,1,2,3,4,5,6,7,8,9],[0,1,2,3,4,5,6,7,8,9],[0,1,2,3,4,5,6,7,9],[2,3,4,5,6,7],[4,5,6,7],[6,7],[],[],[]];
  const pointCard=p=>p===0?8:card(p);
  for(let p=0;p<=9;p++)for(let b=0;b<=9;b++)for(let third=0;third<=9;third++){
    const result=dealBaccarat([pointCard(p),pointCard(b),8,8,pointCard(third),0]);
    const natural=p>=8||b>=8,playerDraw=!natural&&p<=5;
    const bankerDraw=!natural&&(playerDraw?drawSets[b].includes(third):b<=5);
    assert.equal(result.playerCards.length,playerDraw?3:2);
    assert.equal(result.bankerCards.length,bankerDraw?3:2);
  }
});
test('blackjack multiple aces, naturals and soft 17',()=>{
  assert.equal(blackjackValue([12,25,0]),14);
  assert.equal(blackjackValue([12,25,38,8]),13);
  assert.equal(blackjackNatural([12,8]),true);
  assert.equal(blackjackNatural([12,3,3]),false);
  assert.equal(blackjackValue([12,3,3]),21);
  assert.equal(blackjackDealerHits([12,4]),false);
});
test('blackjack natural precedence, pushes and player bust precedence',()=>{
  assert.equal(blackjackPayout([12,8],[25,21],100),100);
  assert.equal(blackjackPayout([12,8],[5,5,5],100),250);
  assert.equal(blackjackPayout([5,5,5],[12,8],100),0);
  assert.equal(blackjackPayout([8,8,8],[8,8,8],100),0);
});
test('bet boundary rejects invalid units, unsafe totals, targets and insufficient balance',()=>{
  for(const args of [['sicbo',[bet('small',50)]],['roulette',[bet('number:37')]],['blackjack',[bet('hand',500)],400],['baccarat',[bet('tie',100.5)]]])assert.throws(()=>validateBets(...args));
  assert.deepEqual(validateBets('sicbo',[bet('small'),bet('small',200)],300),[bet('small',300)]);
  assert.deepEqual(validateBets('sicbo',[bet('small',2000),bet('small',3000)],5000),[bet('small',5000)]);
  assert.throws(()=>validateBets('sicbo',[bet('small',9007199254740900),bet('big',100)]));
  assert.throws(()=>validateBets('roulette',[bet('number:0',300000000000000)]));
});
test('random integer rejects modulo-bias tail and deck retains all cards',()=>{
  const source={getRandomValues(array){array[0]=this.first?17:0xffffffff;this.first=true;}};
  assert.equal(randomInt(37,source),17);
  const deck=shuffledDeck(8,bound=>bound-1);
  assert.equal(deck.length,416);for(let i=0;i<52;i++)assert.equal(deck.filter(c=>c===i).length,8);
});
test('practice start replay survives reload and does not touch other storage',async()=>{
  const store=storage();store.setItem('actual-wallet','12345');
  const a=createPracticeService({storage:store,random:()=>0});
  assert.equal((await a.enter()).wallet.balance,10000);
  const request={game:'roulette',bets:[bet('red')]};
  const first=await a.start(request,'one');assert.equal(first.wallet.balance,9900);
  const b=createPracticeService({storage:store,random:()=>1});
  assert.deepEqual(await b.start(request,'one'),first);
  assert.equal((await b.state()).wallet.balance,9900);assert.equal(store.getItem('actual-wallet'),'12345');
  assert.equal(store.data.size,2);assert.ok(store.getItem(PRACTICE_STORAGE_KEY));
  await assert.rejects(()=>b.start({game:'roulette',bets:[bet('black')]},'one'));
});
test('practice shares wallet across games and result net sums every wager',async()=>{
  const service=createPracticeService({storage:storage(),random:()=>0});
  let snap=await service.start({game:'sicbo',bets:[bet('number:1'),bet('small',900)]},'a');
  assert.equal(snap.lastRound.payoutTotal,400);assert.equal(snap.lastRound.net,-600);assert.equal(snap.wallet.balance,9400);
  snap=await service.start({game:'roulette',bets:[bet('red')]},'b');assert.equal(snap.wallet.balance,9300);
  assert.equal(snap.history.sicbo.length,1);assert.equal(snap.history.roulette.length,1);
});
test('practice blackjack hides hole card, persists deck and doubles once',async()=>{
  const store=storage(),factory=fixedDeck([card(5),card(9),card(6),card(7),card(10),card(2)]);
  const service=createPracticeService({storage:store,deckFactory:factory});
  const start=await service.start({game:'blackjack',bets:[bet('hand',1000)]},'start');
  assert.equal(start.activeRound.visible.dealerCards.length,1);assert.equal(start.activeRound.visible.dealerVisibleScore,9);
  assert.equal(start.activeRound.privateState,undefined);
  const reloaded=createPracticeService({storage:store,deckFactory:()=>{throw new Error('must not reshuffle');}});
  assert.deepEqual((await reloaded.state()).activeRound,start.activeRound);
  const request={action:'DOUBLE',expectedVersion:0};
  const result=await reloaded.action(start.activeRound.id,request,'double');
  assert.equal(result.lastRound.visible.playerCards.length,3);assert.equal(result.lastRound.wagerTotal,2000);assert.equal(result.wallet.balance,12000);
  assert.deepEqual(await reloaded.action(start.activeRound.id,request,'double'),result);
  await assert.rejects(()=>reloaded.action(start.activeRound.id,request,'again'));
  assert.equal((await reloaded.state()).wallet.balance,12000);
});
test('practice blackjack hit ending at 21 auto-stands and stale action rejects',async()=>{
  const service=createPracticeService({storage:storage(),deckFactory:fixedDeck([card(5),card(10),card(6),card(8),card(10)])});
  const s=await service.start({game:'blackjack',bets:[bet('hand')]},'s');
  await assert.rejects(()=>service.action(s.activeRound.id,{action:'HIT',expectedVersion:1},'bad'));
  const result=await service.action(s.activeRound.id,{action:'HIT',expectedVersion:0},'hit');
  assert.equal(result.activeRound,null);assert.equal(result.lastRound.visible.playerScore,21);assert.equal(result.lastRound.payoutTotal,200);
});
test('practice leave stands active blackjack and replay cannot settle twice',async()=>{
  const service=createPracticeService({storage:storage(),deckFactory:fixedDeck([card(10),card(10),card(8),card(7)])});
  await service.start({game:'blackjack',bets:[bet('hand')]},'s');
  const result=await service.leave('leave');assert.equal(result.wallet.balance,10100);assert.equal(result.activeRound,null);
  assert.deepEqual(await service.leave('leave'),result);assert.equal((await service.leave('again')).wallet.balance,10100);
});
test('practice reset is isolated',async()=>{
  const store=storage();store.setItem('server-wallet','untouched');
  const service=createPracticeService({storage:store,random:()=>0});
  await service.start({game:'roulette',bets:[bet('red')]},'s');
  assert.equal((await service.reset()).wallet.balance,10000);
  assert.equal(store.getItem('server-wallet'),'untouched');
});
test('practice invalid actions and double after hit leave balance unchanged',async()=>{
  const service=createPracticeService({storage:storage(),deckFactory:fixedDeck([card(2),card(9),card(3),card(8),card(2)])});
  const start=await service.start({game:'blackjack',bets:[bet('hand',1000)]},'s');
  await assert.rejects(()=>service.start({game:'roulette',bets:[bet('red')]},'overlap'));
  await assert.rejects(()=>service.action(start.activeRound.id,{action:'SPLIT',expectedVersion:0},'bad'));
  const hit=await service.action(start.activeRound.id,{action:'HIT',expectedVersion:0},'hit');
  assert.equal(hit.wallet.balance,9000);assert.equal(hit.activeRound.visible.playerCards.length,3);
  await assert.rejects(()=>service.action(start.activeRound.id,{action:'DOUBLE',expectedVersion:1},'double'));
  assert.equal((await service.state()).wallet.balance,9000);
});
test('practice failures never debit and history retains newest three',async()=>{
  const service=createPracticeService({storage:storage(),random:()=>0});
  await assert.rejects(()=>service.start({game:'sicbo',bets:[bet('small',10100)]},'bad'));
  assert.equal((await service.state()).wallet.balance,10000);
  for(let i=0;i<4;i++)await service.start({game:'roulette',bets:[bet('red')]},`s${i}`);
  const snapshot=await service.state();
  assert.equal(snapshot.wallet.balance,9600);assert.deepEqual(snapshot.history.roulette.map(r=>r.id),['practice-4','practice-3','practice-2']);
});

test('practice accepts wagers above 1000 and persists the resulting balance',async()=>{
  const store=storage(),service=createPracticeService({storage:store,random:()=>0});
  const result=await service.start({game:'roulette',bets:[bet('number:0',2000)]},'large');
  assert.equal(result.lastRound.wagerTotal,2000);
  assert.equal(result.lastRound.payoutTotal,72000);
  assert.equal(result.wallet.balance,80000);
  assert.equal((await createPracticeService({storage:store}).state()).wallet.balance,80000);
});

test('practice rejects unsafe payouts without changing persisted chips',async()=>{
  const store=storage();
  store.setItem(PRACTICE_STORAGE_KEY,JSON.stringify({balance:9007199254740900,round:null,lastRound:null,history:{sicbo:[],roulette:[],baccarat:[],blackjack:[]},commands:{},sequence:0}));
  const service=createPracticeService({storage:store,random:()=>0});
  await assert.rejects(()=>service.start({game:'roulette',bets:[bet('number:0',9007199254740900)]},'overflow'));
  assert.equal((await service.state()).wallet.balance,9007199254740900);
});

test('more than 100 chip clicks serialize as one wager per target',()=>{
  const draft=Array.from({length:101},()=>bet('red',1000));
  assert.deepEqual(validateBets('roulette',draft,101000),[bet('red',101000)]);
  assert.equal(draft.length,101);
});

test('large banker wagers calculate commission before multiplying',()=>{
  const wager=4000000000000000;
  assert.equal(settleBaccarat({playerScore:3,bankerScore:7},[bet('banker',wager)])[0].payout,7800000000000000);
});
