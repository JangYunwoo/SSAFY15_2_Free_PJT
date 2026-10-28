import RULES from '../../../../shared/survival-rewards.json' with {type:'json'};
export const GROWTH = RULES.extras;
export const GROWTH_KINDS = ['crit','range','dash','sustain'];
export const growthRank = p => Math.min(GROWTH.cap, Math.max(0,p||0));
export const shotSpeed = p => 24*(1+GROWTH.rangeSpeed*growthRank(p.range));
export const shotLife = p => 1.8*(1+GROWTH.rangeLife*growthRank(p.range));
export const dashDelay = p => 2-GROWTH.dashReduction*growthRank(p.dash);
export const sustainNeed = p => Math.max(GROWTH.sustainMin,GROWTH.sustainBase-GROWTH.sustainReduction*growthRank(p.sustain));
export const criticalMultiplier = (p,random) => (p.crit||0)>0&&random()<GROWTH.critChance*growthRank(p.crit)?2:1;
