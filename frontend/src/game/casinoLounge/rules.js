export const GAMES = Object.freeze(['sicbo', 'roulette', 'baccarat', 'blackjack']);
export const WHEEL_ORDER = Object.freeze([0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26]);
const RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const targets = {
  sicbo: ['small','big','odd','even','triple', ...Array.from({length:6}, (_,i)=>`number:${i+1}`)],
  roulette: ['red','black','odd','even','low','high','dozen:1','dozen:2','dozen:3', ...Array.from({length:37},(_,i)=>`number:${i}`)],
  baccarat: ['player','banker','tie'], blackjack: ['hand'],
};
// 네 싱글 게임은 모두 1칩부터 건다 (서버 LoungeRules.betUnit 과 같음).
export const betUnit = () => 1;
export function removeBet(bets, target, amount) {
  let remaining = amount;
  const result = bets.slice();
  for (let i = result.length - 1; i >= 0 && remaining > 0; i--) {
    if (result[i].target !== target) continue;
    const removed = Math.min(result[i].amount, remaining);
    remaining -= removed;
    if (removed === result[i].amount) result.splice(i, 1);
    else result[i] = { ...result[i], amount: result[i].amount - removed };
  }
  return result;
}
export function validateBets(game, bets, balance = Number.MAX_SAFE_INTEGER) {
  const unit = betUnit(game);
  if (!GAMES.includes(game) || !Array.isArray(bets) || !bets.length) throw new Error('베팅 영역을 선택해 주세요.');
  const merged = new Map();
  for (const bet of bets) {
    if (!bet || !targets[game].includes(bet.target) || !Number.isSafeInteger(bet.amount) || bet.amount < unit || bet.amount % unit) throw new Error(`베팅은 유효한 영역에 ${unit}칩 단위로 추가해 주세요.`);
    merged.set(bet.target, (merged.get(bet.target) || 0) + bet.amount);
  }
  const total = [...merged.values()].reduce((a,b)=>a+b,0);
  if (!Number.isSafeInteger(total * 36)) throw new Error('정확히 계산할 수 있는 칩 수량을 초과했어요.');
  if (total > balance) throw new Error('보유 칩이 부족해요.');
  return [...merged].map(([target,amount])=>({target,amount}));
}
export function rouletteColor(number) { return number===0?'green':RED.has(number)?'red':'black'; }
