import { getWeapon } from './weapons.js';

const appearances = {
  rifle: { width: .013, streak: 1.5, casing: [.012, .043], casingColor: '#d6a65f', eject: [.065, .025, -.03], smoke: 1, flash: [1, 1], sound: [.09, 2400, 150, .24] },
  smg: { width: .009, streak: 1.1, casing: [.01, .026], casingColor: '#d4ac70', eject: [.06, .025, -.015], smoke: .65, flash: [.7, .7], sound: [.065, 3100, 190, .18] },
  pistol: { width: .012, streak: 1.0, casing: [.012, .027], casingColor: '#e0b879', eject: [.055, .035, -.02], smoke: .8, flash: [.85, .7], sound: [.075, 2800, 175, .23] },
  sniper: { width: .016, streak: 2.2, casing: [.014, .06], casingColor: '#d2a05a', eject: [.07, .02, .015], smoke: 1.3, flash: [.95, 1.45], sound: [.16, 1700, 100, .31] },
  shotgun: { width: .008, streak: .65, casing: [.022, .06], casingColor: '#a84e3e', eject: [.07, .025, .015], smoke: 1.45, flash: [1.5, .9], sound: [.14, 1450, 85, .3] },
  carbine: { width: .011, streak: 1.3, casing: [.011, .04], casingColor: '#d6a65f', eject: [.06, .035, -.10], smoke: .75, flash: [.8, .9], sound: [.075, 2700, 165, .21] },
  ak_rifle: { width: .014, streak: 1.7, casing: [.012, .043], casingColor: '#d2a05a', eject: [.065, .025, -.10], smoke: 1.1, flash: [1.1, 1.2], sound: [.115, 1900, 125, .28] },
  bullpup: { width: .011, streak: 1.3, casing: [.011, .04], casingColor: '#d6a65f', eject: [.06, .025, .14], smoke: .8, flash: [.85, .95], sound: [.08, 2600, 170, .22] },
  dmr: { width: .015, streak: 2, casing: [.014, .05], casingColor: '#d2a05a', eject: [.065, .035, -.12], smoke: 1.15, flash: [1, 1.3], sound: [.135, 1800, 110, .29] },
  lmg: { width: .013, streak: 1.6, casing: [.012, .043], casingColor: '#d6a65f', eject: [.16, .035, -.14], smoke: 1, flash: [1, 1.1], sound: [.1, 2100, 135, .26] },
  micro_smg: { width: .008, streak: .8, casing: [.009, .024], casingColor: '#d4ac70', eject: [.055, .035, -.10], smoke: .45, flash: [.55, .6], sound: [.05, 3400, 210, .16] },
  pdw: { width: .009, streak: 1, casing: [.008, .028], casingColor: '#d9b879', eject: [.04, -.055, -.10], smoke: .55, flash: [.65, .7], sound: [.06, 3000, 195, .18] },
  heavy_pistol: { width: .013, streak: 1.2, casing: [.013, .032], casingColor: '#e0b879', eject: [.06, .05, -.10], smoke: 1, flash: [1.2, 1], sound: [.115, 2100, 120, .28] },
  revolver: { width: .014, streak: 1.5, casing: null, casingColor: '#d6a65f', eject: [.055, .035, -.10], smoke: 1.2, flash: [1.25, 1.1], sound: [.14, 1900, 105, .30] },
  auto_shotgun: { width: .008, streak: .65, casing: [.022, .055], casingColor: '#a84e3e', eject: [.07, .03, -.10], smoke: 1.2, flash: [1.3, .95], sound: [.13, 1550, 90, .28] },
  laser_pistol: { kind: 'pulse-beam', color: '#3fe7ff', width: 0.012, lifetime: .06, impactLifetime: .18, sound: { startHz: 750, endHz: 300, duration: .1, gain: .07 } },
  laser_smg: { kind: 'pulse-beam', color: '#aaffbc', width: 0.014, lifetime: .06, impactLifetime: .18, sound: { startHz: 820, endHz: 335, duration: .1, gain: .07 } },
  laser_carbine: { kind: 'pulse-beam', color: '#ffd359', width: 0.016, lifetime: .06, impactLifetime: .18, sound: { startHz: 890, endHz: 370, duration: .1, gain: .07 } },
  laser_rifle: { kind: 'pulse-beam', color: '#59e7ff', width: 0.018, lifetime: .06, impactLifetime: .18, sound: { startHz: 960, endHz: 405, duration: .1, gain: .07 } },
  laser_marksman: { kind: 'pulse-beam', color: '#cba0ff', width: 0.020, lifetime: .06, impactLifetime: .18, sound: { startHz: 1030, endHz: 440, duration: .1, gain: .07 } },
  laser_sniper: { kind: 'pulse-beam', color: '#aad3ff', width: 0.022, lifetime: .06, impactLifetime: .18, sound: { startHz: 1100, endHz: 475, duration: .1, gain: .07 } },
  laser_scattergun: { kind: 'pulse-beam', color: '#ff897c', width: 0.024, lifetime: .06, impactLifetime: .18, sound: { startHz: 1170, endHz: 510, duration: .1, gain: .07 } },
  laser_lmg: { kind: 'pulse-beam', color: '#ffda61', width: 0.026, lifetime: .06, impactLifetime: .18, sound: { startHz: 1240, endHz: 545, duration: .1, gain: .07 } },
  laser_lance: { kind: 'pulse-beam', color: '#6cffe7', width: 0.028, lifetime: .06, impactLifetime: .18, sound: { startHz: 1310, endHz: 580, duration: .1, gain: .07 } },
  laser_repeater: { kind: 'pulse-beam', color: '#ff98e6', width: 0.030, lifetime: .06, impactLifetime: .18, sound: { startHz: 1380, endHz: 615, duration: .1, gain: .07 } },
};

export function getFirearmAppearance(id = 'rifle') {
  const type = getWeapon(id)?.attackType;
  return type === 'ray' || type === 'pellets' ? appearances[id] : null;
}
