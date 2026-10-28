import RULES from '../../../../shared/survival-combat.json' with {type:'json'};
export const COMBAT = RULES;
export const enemyBob = (enemy, elapsed) => Math.sin(elapsed*RULES.bobSpeed+enemy.id)*RULES.bobHeight;
export const enemyHitHeight = (enemy, elapsed) => enemy.type==='boss'?1.2:RULES.bodyHeight+enemyBob(enemy,elapsed);
