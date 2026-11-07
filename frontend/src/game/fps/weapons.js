export const WEAPON_SWITCH_SECONDS = 0.5;

export const WEAPONS = Object.freeze({
  rifle: Object.freeze({
    id: 'rifle', label: 'DS-01 라이플', shortLabel: '라이플', assetUrl: '/fps-assets/dongle-rifle-design-v1.glb',
    automatic: true, magazineSize: 30, reserve: 150, reloadSeconds: 1.8, shotInterval: 0.12, aimedShotInterval: 0.14,
    damage: 25, range: 100, hipSpread: 0.008, aimSpread: 0.001, visualRecoil: 1,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: 0.00115, cameraRecoil: 1,
  }),
  smg: Object.freeze({
    id: 'smg', label: 'DS-02 기관단총', shortLabel: '기관단총', assetUrl: '/fps-assets/dongle-smg-design-v1.glb',
    automatic: true, magazineSize: 32, reserve: 160, reloadSeconds: 1.5, shotInterval: 0.075, aimedShotInterval: 0.085,
    damage: 18, range: 75, hipSpread: 0.012, aimSpread: 0.002, visualRecoil: 0.65,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: 0.00115, cameraRecoil: 1,
  }),
  pistol: Object.freeze({
    id: 'pistol', label: 'DS-03 권총', shortLabel: '권총', assetUrl: '/fps-assets/dongle-pistol-design-v1.glb',
    automatic: false, magazineSize: 12, reserve: 72, reloadSeconds: 1.25, shotInterval: 0.22, aimedShotInterval: 0.22,
    damage: 34, range: 60, hipSpread: 0.008, aimSpread: 0.001, visualRecoil: 1.2,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '단발', aimFov: 58, aimSensitivity: 0.00115, cameraRecoil: 1,
  }),
  sniper: Object.freeze({
    id: 'sniper', label: 'DS-04 저격총', shortLabel: '저격총', assetUrl: '/fps-assets/dongle-sniper-design-v1.glb',
    automatic: false, magazineSize: 3, reserve: 25, reloadSeconds: 2.6, shotInterval: 1.2, aimedShotInterval: 1.2,
    damage: 100, range: 120, hipSpread: 0.045, aimSpread: 0.00015, visualRecoil: 1.8,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'scope', modeLabel: '반자동', aimFov: 28, aimSensitivity: 0.00055, cameraRecoil: 1,
  }),
  shotgun: Object.freeze({
    id: 'shotgun', label: 'DS-05 산탄총', shortLabel: '산탄총', assetUrl: '/fps-assets/dongle-shotgun-design-v1.glb',
    automatic: false, magazineSize: 8, reserve: 40, reloadSeconds: 2.4, shotInterval: 0.85, aimedShotInterval: 0.85,
    damage: 15, range: 18, hipSpread: 0.09, aimSpread: 0.07, visualRecoil: 1.6, pelletCount: 8, falloffStart: 6, minimumDamageScale: 0.35,
    ammoMode: 'magazine', attackType: 'pellets', aimMode: 'sights', modeLabel: '산탄', aimFov: 58, aimSensitivity: 0.00115, cameraRecoil: 1,
  }),
  whip: Object.freeze({
    id: 'whip', label: 'DS-06 회초리', shortLabel: '회초리', assetUrl: '/fps-assets/dongle-whip-v1.glb',
    automatic: false, magazineSize: null, reserve: null, reloadSeconds: 0, shotInterval: 0.55, aimedShotInterval: 0.55,
    damage: 45, range: 4.8, visualRecoil: 0, attackSeconds: 0.55, windupSeconds: 0.11, halfAngle: 12 * Math.PI / 180, verticalHalfAngle: 12 * Math.PI / 180, maxVictims: 1,
    ammoMode: 'none', attackType: 'melee', aimMode: 'none', modeLabel: '근접', aimFov: 78, aimSensitivity: 0.002, cameraRecoil: 0,
  }),
  bat: Object.freeze({
    id: 'bat', label: 'DS-07 야구방망이', shortLabel: '방망이', assetUrl: '/fps-assets/dongle-bat-design-v1.glb',
    automatic: false, magazineSize: null, reserve: null, reloadSeconds: 0, shotInterval: 0.8 / 1.2, aimedShotInterval: 0.8 / 1.2,
    damage: 65, range: 2.2, visualRecoil: 0, attackSeconds: 0.8 / 1.2, windupSeconds: 0.17 / 1.2, halfAngle: 55 * Math.PI / 180, verticalHalfAngle: 35 * Math.PI / 180, maxVictims: 1,
    ammoMode: 'none', attackType: 'melee', aimMode: 'none', modeLabel: '근접', aimFov: 78, aimSensitivity: 0.002, cameraRecoil: 0,
  }),
  flamethrower: Object.freeze({
    id: 'flamethrower', label: 'DS-08 화염방사기', shortLabel: '화염방사기', assetUrl: '/fps-assets/dongle-flamethrower-design-v1.glb',
    automatic: true, magazineSize: 100, reserve: 300, reloadSeconds: 3, shotInterval: 0.1, aimedShotInterval: 0.1,
    damage: 6, range: 6, visualRecoil: 0, halfAngle: 14 * Math.PI / 180, maxVictims: 4,
    ammoMode: 'fuel', attackType: 'flame', aimMode: 'none', modeLabel: '연속', aimFov: 78, aimSensitivity: 0.002, cameraRecoil: 0,
  }),
  carbine: Object.freeze({
    id: 'carbine', label: 'DS-09 카빈', shortLabel: '카빈', assetUrl: '/fps-assets/dongle-carbine-design-v1.glb',
    automatic: true, magazineSize: 28, reserve: 140, reloadSeconds: 1.65, shotInterval: 0.1, aimedShotInterval: 0.1,
    damage: 22, range: 85, hipSpread: 0.009, aimSpread: 0.0014, visualRecoil: 0.75,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 0.8,
  }),
  ak_rifle: Object.freeze({
    id: 'ak_rifle', label: 'DS-10 AK 라이플', shortLabel: 'AK 라이플', assetUrl: '/fps-assets/dongle-ak_rifle-design-v1.glb',
    automatic: true, magazineSize: 30, reserve: 150, reloadSeconds: 2.15, shotInterval: 0.16, aimedShotInterval: 0.16,
    damage: 32, range: 95, hipSpread: 0.014, aimSpread: 0.002, visualRecoil: 1.35,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 1.2,
  }),
  bullpup: Object.freeze({
    id: 'bullpup', label: 'DS-11 불펍', shortLabel: '불펍', assetUrl: '/fps-assets/dongle-bullpup-design-v1.glb',
    automatic: true, magazineSize: 35, reserve: 175, reloadSeconds: 2.05, shotInterval: 0.11, aimedShotInterval: 0.11,
    damage: 24, range: 90, hipSpread: 0.01, aimSpread: 0.0012, visualRecoil: 0.8,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 0.8,
  }),
  dmr: Object.freeze({
    id: 'dmr', label: 'DS-12 지정사수소총', shortLabel: '지정사수소총', assetUrl: '/fps-assets/dongle-dmr-design-v1.glb',
    automatic: false, magazineSize: 5, reserve: 50, reloadSeconds: 2.35, shotInterval: 0.42, aimedShotInterval: 0.42,
    damage: 58, range: 115, hipSpread: 0.025, aimSpread: 0.0005, visualRecoil: 1.35,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'scope', modeLabel: '반자동', aimFov: 42, aimSensitivity: .0008, cameraRecoil: 0.95,
  }),
  lmg: Object.freeze({
    id: 'lmg', label: 'DS-13 경기관총', shortLabel: '경기관총', assetUrl: '/fps-assets/dongle-lmg-design-v1.glb',
    automatic: true, magazineSize: 100, reserve: 240, reloadSeconds: 3.4, shotInterval: 0.14, aimedShotInterval: 0.14,
    damage: 11.2, wallDamage: 28, range: 100, hipSpread: 0.02, aimSpread: 0.003, visualRecoil: 0.95,
    penetration: Object.freeze({ maxThickness: 1.25, damageScale: .65 }),
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 0.9,
  }),
  micro_smg: Object.freeze({
    id: 'micro_smg', label: 'DS-14 마이크로 기관단총', shortLabel: '마이크로 기관단총', assetUrl: '/fps-assets/dongle-micro_smg-design-v1.glb',
    automatic: true, magazineSize: 24, reserve: 168, reloadSeconds: 1.3, shotInterval: 0.055, aimedShotInterval: 0.055,
    damage: 13, range: 45, hipSpread: 0.025, aimSpread: 0.0045, visualRecoil: 0.5,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 0.55,
  }),
  pdw: Object.freeze({
    id: 'pdw', label: 'DS-15 PDW', shortLabel: 'PDW', assetUrl: '/fps-assets/dongle-pdw-design-v1.glb',
    automatic: true, magazineSize: 40, reserve: 200, reloadSeconds: 1.75, shotInterval: 0.08, aimedShotInterval: 0.08,
    damage: 17, range: 65, hipSpread: 0.012, aimSpread: 0.0018, visualRecoil: 0.6,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 0.65,
  }),
  heavy_pistol: Object.freeze({
    id: 'heavy_pistol', label: 'DS-16 중권총', shortLabel: '중권총', assetUrl: '/fps-assets/dongle-heavy_pistol-design-v1.glb',
    automatic: false, magazineSize: 9, reserve: 54, reloadSeconds: 1.45, shotInterval: 0.34, aimedShotInterval: 0.34,
    damage: 48, range: 65, hipSpread: 0.012, aimSpread: 0.0017, visualRecoil: 1.45,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '반자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 1.25,
  }),
  revolver: Object.freeze({
    id: 'revolver', label: 'DS-17 리볼버', shortLabel: '리볼버', assetUrl: '/fps-assets/dongle-revolver-design-v1.glb',
    automatic: false, magazineSize: 6, reserve: 48, reloadSeconds: 2.8, shotInterval: 0.48, aimedShotInterval: 0.48,
    damage: 68, range: 70, hipSpread: 0.015, aimSpread: 0.002, visualRecoil: 1.65,
    ammoMode: 'magazine', attackType: 'ray', aimMode: 'sights', modeLabel: '반자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 1.4,
  }),
  auto_shotgun: Object.freeze({
    id: 'auto_shotgun', label: 'DS-18 자동 산탄총', shortLabel: '자동 산탄총', assetUrl: '/fps-assets/dongle-auto_shotgun-design-v1.glb',
    automatic: true, magazineSize: 10, reserve: 48, reloadSeconds: 2.65, shotInterval: 0.32, aimedShotInterval: 0.32,
    damage: 9, range: 16, hipSpread: 0.08, aimSpread: 0.06, visualRecoil: 1.1,
    ammoMode: 'magazine', attackType: 'pellets', aimMode: 'sights', modeLabel: '자동 산탄', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 1.1, pelletCount: 7, falloffStart: 5, minimumDamageScale: .30,
  }),
  laser_pistol: Object.freeze({
    id: 'laser_pistol', label: 'DS-19 펄스 권총', shortLabel: '펄스 권총', assetUrl: '/fps-assets/dongle-laser_pistol-design-v1.glb',
    automatic: false, magazineSize: 18, reserve: 90, reloadSeconds: 1.2, shotInterval: 0.24, aimedShotInterval: 0.24,
    damage: 30, range: 60, hipSpread: .008, aimSpread: .001, visualRecoil: .2,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'sights', modeLabel: '반자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: .12,
  }),
  laser_smg: Object.freeze({
    id: 'laser_smg', label: 'DS-20 펄스 기관단총', shortLabel: '펄스 기관단총', assetUrl: '/fps-assets/dongle-laser_smg-design-v1.glb',
    automatic: true, magazineSize: 36, reserve: 180, reloadSeconds: 1.5, shotInterval: 0.08, aimedShotInterval: 0.08,
    damage: 15, range: 65, hipSpread: 0, aimSpread: 0, visualRecoil: 0,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'sights', beamMode: 'continuous', modeLabel: '연속빔', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 0,
  }),
  laser_carbine: Object.freeze({
    id: 'laser_carbine', label: 'DS-21 펄스 카빈', shortLabel: '펄스 카빈', assetUrl: '/fps-assets/dongle-laser_carbine-design-v1.glb',
    automatic: true, magazineSize: 28, reserve: 140, reloadSeconds: 1.6, shotInterval: 0.12, aimedShotInterval: 0.12,
    damage: 24, range: 85, hipSpread: .008, aimSpread: .001, visualRecoil: .2,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'sights', modeLabel: '자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: .12,
  }),
  laser_rifle: Object.freeze({
    id: 'laser_rifle', label: 'DS-22 펄스 라이플', shortLabel: '펄스 라이플', assetUrl: '/fps-assets/dongle-laser_rifle-design-v1.glb',
    automatic: true, magazineSize: 30, reserve: 150, reloadSeconds: 1.8, shotInterval: 0.15, aimedShotInterval: 0.15,
    damage: 29, range: 100, hipSpread: 0, aimSpread: 0, visualRecoil: 0,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'sights', beamMode: 'continuous', modeLabel: '연속빔', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 0,
  }),
  laser_marksman: Object.freeze({
    id: 'laser_marksman', label: 'DS-23 펄스 지정사수소총', shortLabel: '펄스 지정사수소총', assetUrl: '/fps-assets/dongle-laser_marksman-design-v1.glb',
    automatic: false, magazineSize: 12, reserve: 60, reloadSeconds: 2.1, shotInterval: 0.45, aimedShotInterval: 0.45,
    damage: 56, range: 115, hipSpread: .008, aimSpread: .001, visualRecoil: .2,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'scope', modeLabel: '반자동', aimFov: 28, aimSensitivity: .00055, cameraRecoil: .12,
  }),
  laser_sniper: Object.freeze({
    id: 'laser_sniper', label: 'DS-24 펄스 저격총', shortLabel: '펄스 저격총', assetUrl: '/fps-assets/dongle-laser_sniper-design-v1.glb',
    automatic: false, magazineSize: 5, reserve: 25, reloadSeconds: 2.6, shotInterval: 1.2, aimedShotInterval: 1.2,
    damage: 100, range: 120, hipSpread: .008, aimSpread: .001, visualRecoil: .2,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'scope', modeLabel: '반자동', aimFov: 28, aimSensitivity: .00055, cameraRecoil: .12,
  }),
  laser_scattergun: Object.freeze({
    id: 'laser_scattergun', label: 'DS-25 펄스 산탄총', shortLabel: '펄스 산탄총', assetUrl: '/fps-assets/dongle-laser_scattergun-design-v1.glb',
    automatic: false, magazineSize: 8, reserve: 40, reloadSeconds: 2.4, shotInterval: 0.85, aimedShotInterval: 0.85,
    damage: 14, range: 20, hipSpread: .08, aimSpread: .06, visualRecoil: .2,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'pellets', aimMode: 'sights', modeLabel: '단발 산탄', aimFov: 58, aimSensitivity: .00115, cameraRecoil: .12, pelletCount: 8, falloffStart: 6, minimumDamageScale: .35,
  }),
  laser_lmg: Object.freeze({
    id: 'laser_lmg', label: 'DS-26 펄스 경기관총', shortLabel: '펄스 경기관총', assetUrl: '/fps-assets/dongle-laser_lmg-design-v1.glb',
    automatic: true, magazineSize: 72, reserve: 288, reloadSeconds: 3.2, shotInterval: 0.14, aimedShotInterval: 0.14,
    damage: 24, wallDamage: 28, range: 95, hipSpread: 0, aimSpread: 0, visualRecoil: 0,
    penetration: Object.freeze({ maxThickness: 1.25, damageScale: .65 }),
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'sights', beamMode: 'continuous', modeLabel: '연속빔', aimFov: 58, aimSensitivity: .00115, cameraRecoil: 0,
  }),
  laser_lance: Object.freeze({
    id: 'laser_lance', label: 'DS-27 펄스 랜스', shortLabel: '펄스 랜스', assetUrl: '/fps-assets/dongle-laser_lance-design-v1.glb',
    automatic: false, magazineSize: 6, reserve: 36, reloadSeconds: 2.5, shotInterval: 0.9, aimedShotInterval: 0.9,
    damage: 78, range: 110, hipSpread: .008, aimSpread: .001, visualRecoil: .2,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'sights', modeLabel: '반자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: .12,
  }),
  laser_repeater: Object.freeze({
    id: 'laser_repeater', label: 'DS-28 펄스 리피터', shortLabel: '펄스 리피터', assetUrl: '/fps-assets/dongle-laser_repeater-design-v1.glb',
    automatic: false, magazineSize: 20, reserve: 100, reloadSeconds: 1.7, shotInterval: 0.28, aimedShotInterval: 0.28,
    damage: 38, range: 80, hipSpread: .008, aimSpread: .001, visualRecoil: .2,
    ammoMode: 'magazine', ammoKind: 'energycell', attackType: 'ray', aimMode: 'sights', modeLabel: '반자동', aimFov: 58, aimSensitivity: .00115, cameraRecoil: .12,
  }),
  bow: Object.freeze({
    id: 'bow', label: '느티나무 활', shortLabel: '느티나무 활', assetUrl: '/fps-assets/dongle-bow-v2.glb',
    automatic: false, magazineSize: null, reserve: null, reloadSeconds: 1, shotInterval: .55, aimedShotInterval: .55,
    damage: 100, range: 100, visualRecoil: 0, ammoMode: 'none', ammoKind: 'arrow', ammoLabel: '화살',
    attackType: 'projectile', aimMode: 'sights', modeLabel: '눌러 당기고 놓아 발사', aimFov: 62, aimSensitivity: .0013, cameraRecoil: 0,
    projectile: Object.freeze({ kind: 'arrow', chargeSeconds: .9, minSpeed: 18, speed: 42, minDamage: 30, gravity: 12, radius: .045, lifetime: 4 }),
  }),
  ricochet_disc: Object.freeze({
    id: 'ricochet_disc', label: '도깨비 원반', shortLabel: '도깨비 원반', assetUrl: '/fps-assets/dongle-ricochet_disc-design-v1.glb',
    automatic: false, magazineSize: 10, reserve: 15, reloadSeconds: 1, shotInterval: .65, aimedShotInterval: .65,
    damage: 55, range: 66, visualRecoil: 0, ammoMode: 'magazine', ammoKind: 'disc', ammoLabel: '원반',
    attackType: 'projectile', aimMode: 'none', modeLabel: '벽에 두 번 튕겨요', aimFov: 78, aimSensitivity: .002, cameraRecoil: 0,
    projectile: Object.freeze({ kind: 'disc', speed: 22, gravity: 0, radius: .18, lifetime: 3, maxBounces: 2, throw: Object.freeze({ windupSeconds: .18, followThroughSeconds: .32 }) }),
  }),
  lob_bomb: Object.freeze({
    id: 'lob_bomb', label: '통통 폭탄', shortLabel: '통통 폭탄', assetUrl: '/fps-assets/dongle-lob_bomb-v4.glb',
    automatic: false, magazineSize: null, reserve: 15, reloadSeconds: 0, shotInterval: .8, aimedShotInterval: .8,
    damage: 90, range: 24, visualRecoil: 0, ammoMode: 'reserve', ammoKind: 'bomb', ammoLabel: '폭탄',
    attackType: 'projectile', aimMode: 'none', modeLabel: '눌렀다 놓아 던지기', aimFov: 78, aimSensitivity: .002, cameraRecoil: 0,
    projectile: Object.freeze({ kind: 'bomb', previewTrajectory: false, speed: 13, lift: 3, gravity: 14, radius: .15, lifetime: 2, fuse: 1.35, splashRadius: 3.5, throw: Object.freeze({ holdToAim: true, holdProgress: .28, releaseSeconds: .066, windupSeconds: .22, followThroughSeconds: .36 }) }),
  }),

});

export const WEAPON_IDS = Object.freeze(Object.keys(WEAPONS));
export const BATTLE_WEAPON_IDS = Object.freeze(WEAPON_IDS.filter(id => WEAPONS[id].ammoKind !== 'energycell'));

export function getWeapon(id = 'rifle') {
  return WEAPON_IDS.includes(id) ? WEAPONS[id] : undefined;
}

export function lookSensitivity(rifle, aimHeld) {
  const weapon = getWeapon(rifle?.weaponId) || WEAPONS.rifle;
  if (!aimHeld || rifle?.phase === 'switching' || weapon.aimMode === 'none' || (weapon.aimMode === 'scope' && rifle?.phase === 'reloading')) return .002;
  return weapon.aimSensitivity;
}

export const WEAPON_MENU_GROUPS = Object.freeze([
  { label: '활 · 투척', ids: ['bow', 'ricochet_disc', 'lob_bomb'] },
  { label: '소총', ids: ['rifle', 'carbine', 'ak_rifle', 'bullpup'] },
  { label: '정밀', ids: ['sniper', 'dmr'] },
  { label: '근거리', ids: ['smg', 'shotgun', 'micro_smg', 'pdw', 'auto_shotgun'] },
  { label: '권총', ids: ['pistol', 'heavy_pistol', 'revolver'] },
  { label: '특수', ids: ['whip', 'bat', 'flamethrower', 'lmg'] },
  { label: '펄스', ids: Object.values(WEAPONS).filter(weapon => weapon.ammoKind === 'energycell').map(weapon => weapon.id) },
]);
export function weaponIdForKey(code) {
  const match = /^Digit([0-9])$/.exec(code);
  return match ? WEAPON_IDS[match[1] === '0' ? 9 : Number(match[1]) - 1] : undefined;
}
export function cycleWeaponId(id, direction) {
  const index = WEAPON_IDS.indexOf(id);
  if (index < 0 || !Number.isFinite(direction) || direction === 0) return undefined;
  return WEAPON_IDS[(index + Math.sign(direction) + WEAPON_IDS.length) % WEAPON_IDS.length];
}
export function nearbyWeaponIds(id, count = 5) {
  const index = WEAPON_IDS.indexOf(id);
  if (index < 0 || !Number.isInteger(count) || count < 1) return [];
  const size = Math.min(count, WEAPON_IDS.length);
  return Array.from({ length: size }, (_, i) => WEAPON_IDS[(index + i - Math.floor(size / 2) + WEAPON_IDS.length) % WEAPON_IDS.length]);
}
