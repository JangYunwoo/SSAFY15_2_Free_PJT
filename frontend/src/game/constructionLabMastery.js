export const LAB_MASTERY_KEY = 'seoul-construction-lab-mastery-v1';
export const LAB_MASTERY_MILESTONES = [0, 1, 2, 3, 5, 7];
const safeClears = value => Number.isSafeInteger(value) && value >= 0 ? Math.min(100000, value) : 0;

const safeCoins=value=>Number.isSafeInteger(value)&&value>=0?value:0;

export function labMastery(clears = 0, xp = safeClears(clears)*100) {
  clears = safeClears(clears);
  xp=Number.isSafeInteger(xp)&&xp>=0?Math.min(10000000,xp):clears*100;
  const progress=xp/100;
  const level = LAB_MASTERY_MILESTONES.filter(n => progress >= n).length - 1;
  const growth = Math.min(7, progress) / 7;
  return { clears, xp, level, next: LAB_MASTERY_MILESTONES[level + 1] ?? null,
    capacity: 2, pickup: level >= 1 ? 2 : 1, jobs: progress >= 7 ? 1 : progress >= 2 ? 2 : 3,
    walkSpeed: 4 * (1 + growth * .2), workSeconds: 1.4 * (1 - growth * .4),
    stabilized: level >= 1, glassWidth: progress >= 3 ? .22 : .16 + Math.min(progress, 3) * .02,
    craneSpeed: 1 + growth * .3 };
}

export function loadLabMastery(storage) {
  try { const data = JSON.parse(storage?.getItem(LAB_MASTERY_KEY) ?? 'null'); return {...labMastery(data?.version === 1 ? data.clears : 0, data?.version === 1 ? data.xp : undefined), coins: data?.version === 1 ? safeCoins(data.coins) : 0}; }
  catch { return {...labMastery(), coins:0}; }
}

// 시간 측정용: 완공 횟수와 테스트 잔액을 보존하고 숙련 효과만 초기화한다.
export function resetLabMasteryXP(storage){
  const previous=loadLabMastery(storage),profile={...labMastery(previous.clears,0),coins:previous.coins};
  try{
    if(!storage)return null;
    storage.setItem(LAB_MASTERY_KEY,JSON.stringify({version:1,clears:profile.clears,xp:0,coins:profile.coins}));
    return profile;
  }catch{return null;}
}

// 실전 시작부터 네 공정을 모두 완료한 판만 한 번 인정한다. 미리보기·공정 연습은 제외한다.
export function recordLabClear(state, storage) {
  if (!state.done || state.practice || state.preview || state.masteryAwarded) return null;
  state.masteryAwarded = true;
  const previous = loadLabMastery(storage);
  const reward = labReward(state);
  const gain=labMasteryGain(state);
  const profile = {...labMastery(Math.max(previous.clears, safeClears(state.masteryClears)) + 1, Math.max(previous.xp,labMastery(state.masteryClears,state.masteryXP).xp)+gain.total), coins: Math.max(previous.coins, safeCoins(state.masteryCoins)) + reward.total};
  let saved = false;
  try { if(storage){storage.setItem(LAB_MASTERY_KEY, JSON.stringify({version:1, clears:profile.clears, xp:profile.xp, coins:profile.coins}));saved=true;} } catch { /* 저장이 막혀도 현재 탭에서는 이어서 체험한다. */ }
  return {...profile, saved, reward, gain};
}

// 테스트 전용 보상. 실제 계정 지갑과 연결하지 않으며 연습·미리보기에는 지급하지 않는다.
export function labReward(state){
  if(!state.done||state.practice||state.preview)return {base:0,bonus:0,total:0};
  const successes=state.perfect+state.good,attempts=successes+state.misses;
  const quality=successes ? Math.max(0,Math.min(1,state.perfect/successes)) : 0;
  const accuracy=attempts ? successes/attempts : 0;
  const bonus=Math.round(150*quality*accuracy);
  return {base:300,bonus,total:300+bonus};
}

export function labMasteryGain(state){
  if(!state.done||state.practice||state.preview)return {base:0,bonus:0,total:0};
  const perfect=Number.isSafeInteger(state.perfect)&&state.perfect>0?state.perfect:0;
  return {base:100,bonus:perfect*5,total:100+perfect*5};
}
