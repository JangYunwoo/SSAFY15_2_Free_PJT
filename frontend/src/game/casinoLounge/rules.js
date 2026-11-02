export const GAMES = Object.freeze(['sicbo', 'roulette', 'baccarat', 'blackjack']);
export const CHIP_UNITS = Object.freeze([100, 200, 500, 1000]);
export const WHEEL_ORDER = Object.freeze([0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26]);
const RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const targets = {
  sicbo: ['small','big','odd','even','triple', ...Array.from({length:6}, (_,i)=>`number:${i+1}`)],
  roulette: ['red','black','odd','even','low','high','dozen:1','dozen:2','dozen:3', ...Array.from({length:37},(_,i)=>`number:${i}`)],
  baccarat: ['player','banker','tie'], blackjack: ['hand'],
};
export const BET_TARGETS = Object.freeze(targets);
export function validateBets(game, bets, balance = Number.MAX_SAFE_INTEGER) {
  if (!GAMES.includes(game) || !Array.isArray(bets) || !bets.length) throw new Error('베팅 영역을 선택해 주세요.');
  const merged = new Map();
  for (const bet of bets) {
    if (!bet || !targets[game].includes(bet.target) || !Number.isSafeInteger(bet.amount) || bet.amount < 100 || bet.amount % 100) throw new Error('베팅은 유효한 영역에 100칩 단위로 추가해 주세요.');
    merged.set(bet.target, (merged.get(bet.target) || 0) + bet.amount);
  }
  const total = [...merged.values()].reduce((a,b)=>a+b,0);
  if (!Number.isSafeInteger(total * 36)) throw new Error('정확히 계산할 수 있는 칩 수량을 초과했어요.');
  if (total > balance) throw new Error('보유 칩이 부족해요.');
  return [...merged].map(([target,amount])=>({target,amount}));
}
export function randomInt(bound, cryptoSource = globalThis.crypto) {
  if (!Number.isInteger(bound) || bound < 1 || bound > 0x100000000) throw new Error('잘못된 추첨 범위');
  const ceiling = Math.floor(0x100000000 / bound) * bound;
  const words = new Uint32Array(1);
  do { cryptoSource.getRandomValues(words); } while (words[0] >= ceiling);
  return words[0] % bound;
}
export function shuffledDeck(decks, random = randomInt) {
  const cards = Array.from({length:52*decks},(_,i)=>i%52);
  for (let i=cards.length-1;i>0;i--) { const j=random(i+1); [cards[i],cards[j]]=[cards[j],cards[i]]; }
  return cards;
}
function rows(bets, multiplier) { return bets.map(({target,amount})=>{const payout=amount*multiplier(target);return {target,wager:amount,payout,net:payout-amount};}); }
export function settleSicBo(dice, bets) {
  if (dice.length!==3 || dice.some(n=>!Number.isInteger(n)||n<1||n>6)) throw new Error('잘못된 주사위');
  const sum=dice.reduce((a,b)=>a+b,0), triple=dice.every(n=>n===dice[0]);
  return rows(bets,target=>{
    if (target==='triple') return triple?31:0;
    if (target.startsWith('number:')) {const count=dice.filter(n=>n===Number(target.slice(7))).length;return count?count+1:0;}
    if (triple) return 0;
    return ((target==='small'&&sum>=4&&sum<=10)||(target==='big'&&sum>=11&&sum<=17)||(target==='odd'&&sum%2===1)||(target==='even'&&sum%2===0))?2:0;
  });
}
export function rouletteColor(number) { return number===0?'green':RED.has(number)?'red':'black'; }
export function rouletteLanding(number, wheelAngle = 0) {
  const index=WHEEL_ORDER.indexOf(number);
  if(index<0 || !Number.isFinite(wheelAngle)) throw new Error('잘못된 룰렛 숫자');
  return ((wheelAngle-90+index*360/37)%360+360)%360;
}
export function settleRoulette(number, bets) {
  if(!Number.isInteger(number)||number<0||number>36)throw new Error('잘못된 룰렛 숫자');
  return rows(bets,target=>{
    if(target.startsWith('number:'))return Number(target.slice(7))===number?36:0;
    if(number===0)return 0;
    if(target.startsWith('dozen:'))return Math.ceil(number/12)===Number(target.slice(6))?3:0;
    return ((target===rouletteColor(number))||(target==='odd'&&number%2===1)||(target==='even'&&number%2===0)||(target==='low'&&number<=18)||(target==='high'&&number>=19))?2:0;
  });
}
export function baccaratCardValue(card) { const rank=card%13;return rank===12?1:rank>=8?0:rank+2; }
export function baccaratScore(cards) { return cards.reduce((sum,card)=>sum+baccaratCardValue(card),0)%10; }
export function bankerDraws(score, third = null) {
  if(third===null)return score<=5;
  return score<=2 || score===3&&third!==8 || score===4&&third>=2&&third<=7 || score===5&&third>=4&&third<=7 || score===6&&third>=6&&third<=7;
}
export function dealBaccarat(deck) {
  const playerCards=[deck[0],deck[2]],bankerCards=[deck[1],deck[3]];
  let cursor=4;
  const p=baccaratScore(playerCards),b=baccaratScore(bankerCards);
  if(p<8&&b<8){
    let third=null;
    if(p<=5){const card=deck[cursor++];playerCards.push(card);third=baccaratCardValue(card);}
    if(bankerDraws(b,third))bankerCards.push(deck[cursor++]);
  }
  return {playerCards,bankerCards,playerScore:baccaratScore(playerCards),bankerScore:baccaratScore(bankerCards),cardsUsed:cursor};
}
export function settleBaccarat(result,bets) {
  const winner=result.playerScore===result.bankerScore?'tie':result.playerScore>result.bankerScore?'player':'banker';
  return bets.map(({target,amount})=>{
    const payout=winner==='tie'?(target==='tie'?amount*9:amount):target!==winner?0:target==='banker'?amount+amount/100*95:amount*2;
    return {target,wager:amount,payout,net:payout-amount};
  });
}
export function blackjackValue(cards) {
  let total=0,aces=0;
  for(const card of cards){const rank=card%13;total+=rank===12?11:Math.min(rank+2,10);if(rank===12)aces++;}
  while(total>21&&aces>0){total-=10;aces--;}
  return total;
}
export function blackjackSoft(cards) { return cards.some(c=>c%13===12)&&cards.reduce((sum,c)=>sum+(c%13===12?1:Math.min(c%13+2,10)),0)+10===blackjackValue(cards); }
export const blackjackNatural=cards=>cards.length===2&&blackjackValue(cards)===21;
export const blackjackDealerHits=cards=>blackjackValue(cards)<17;
export function blackjackPayout(player,dealer,wager) {
  const p=blackjackValue(player),d=blackjackValue(dealer);
  if(p>21)return 0;
  if(blackjackNatural(dealer))return blackjackNatural(player)?wager:0;
  if(blackjackNatural(player))return wager/2*5;
  if(d>21||p>d)return wager*2;
  return p===d?wager:0;
}
