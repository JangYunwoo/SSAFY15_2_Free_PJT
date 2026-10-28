import RULES from '../../../../shared/survival-boss.json' with { type: 'json' };
export const BOSS_RULES = RULES;
export const bossProfile = round => RULES.profiles[(Math.max(1,round||1)-1)%RULES.profiles.length];
export const BOSS_PHASES = { approach: '접근 중', chargeWarn: '돌진 준비 · 경로를 피하세요', charge: '돌진!', novaWarn: '원형 탄막 준비 · 엄폐하세요', quakeWarn: '범위 공격 준비 · 원 밖으로!', quake: '범위 공격!', recover: '약점 노출 · 집중 공격!' };
export function makeBoss(id, round, players, elapsed, x = 0, z = -10) {
  const hp = RULES.health * RULES.healthGrowth ** (round - 1) * (1 + RULES.playerHealthScale * (players - 1));
  return { id, type: 'boss', round, x, z, y: 1.2, r: RULES.radius, hp, maxHp: hp, phase: 'approach', until: elapsed + RULES.approach, attack: 0, aimX: x, aimZ: z, dx: 0, dz: 1 };
}
// 패턴 상태만 갱신한다. 이동·피해·탄환 판정은 각 모드의 전투 모델이 맡는다.
export function stepBoss(boss, dt, elapsed, target) {
  const actions = [], profile=bossProfile(boss.round);
  if (!target || boss.hp <= 0) return actions;
  if (elapsed >= boss.until) {
    switch (boss.phase) {
      case 'approach': {
        boss.phase = profile.patterns[boss.attack % profile.patterns.length]; boss.until = elapsed + RULES.warning;
        boss.aimX = target.x; boss.aimZ = target.z;
        const d = Math.max(.001, Math.hypot(target.x - boss.x, target.z - boss.z)); boss.dx = (target.x - boss.x) / d; boss.dz = (target.z - boss.z) / d; break;
      }
      case 'chargeWarn': boss.phase = 'charge'; boss.until = elapsed + RULES.chargeDuration; break;
      case 'novaWarn': actions.push({ type: 'nova', count:profile.volley, speed:profile.bulletSpeed }); boss.phase = 'recover'; boss.until = elapsed + RULES.recovery; break;
      case 'quakeWarn': actions.push({ type: 'quake', x: boss.aimX, z: boss.aimZ, radius: RULES.quakeRadius*profile.quake }); boss.phase = 'quake'; boss.until = elapsed + .3; break;
      case 'charge': case 'quake': boss.phase = 'recover'; boss.until = elapsed + RULES.recovery; break;
      case 'recover': boss.attack++; boss.phase = 'approach'; boss.until = elapsed + RULES.approach; break;
    }
  }
  if (boss.phase === 'charge') actions.push({ type: 'move', x: boss.dx * RULES.chargeSpeed * profile.charge * dt, z: boss.dz * RULES.chargeSpeed * profile.charge * dt });
  if (boss.phase === 'approach') {
    const x = target.x - boss.x, z = target.z - boss.z, d = Math.hypot(x, z);
    if (d > 4) actions.push({ type: 'move', x: x / d * 1.8 * dt, z: z / d * 1.8 * dt });
  }
  return actions;
}
export const specialDamage = (p) => 1 + .08 * (p.pierce || 0) + .04 * (p.ricochet || 0) + .06 * (p.blast || 0);
export const blastRadius = (rank) => Math.min(3.2, 1.8 + .2 * (rank - 1));
export const blastPower = (rank) => Math.min(1, .4 + .1 * rank);
