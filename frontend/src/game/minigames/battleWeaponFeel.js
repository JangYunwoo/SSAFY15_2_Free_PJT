// Presentation values only. Fire rate, spread, damage and pellets stay in shared rules.
export const BATTLE_FIRE_FEEL=Object.freeze({
  pistol:Object.freeze({fireGain:.82,kickZ:.045,kickPitch:.085,kickRoll:.009,attack:.012,recovery:34,settle:.22,light:2.1,flashMs:35,muzzleSize:.09,smoke:2,shellDelay:0}),
  rifle:Object.freeze({fireGain:.9,kickZ:.075,kickPitch:.07,kickRoll:.015,attack:.025,recovery:22,settle:.25,light:3.5,flashMs:45,muzzleSize:.13,smoke:3,shellDelay:0}),
  shotgun:Object.freeze({fireGain:1,kickZ:.14,kickPitch:.14,kickRoll:.02,attack:.018,recovery:13,settle:.5,light:5,flashMs:60,muzzleSize:.23,smoke:6,shellDelay:.14})
});
export function sampleWeaponKick(category,age){
  const p=BATTLE_FIRE_FEEL[category]||BATTLE_FIRE_FEEL.rifle;
  return !Number.isFinite(age)||age<0||age>p.settle?0:Math.exp(-age*p.recovery)*Math.sin(Math.min(1,age/p.attack)*Math.PI/2);
}
export function sampleShotgunPump(age){
  return !Number.isFinite(age)||age<.08||age>.44?0:Math.sin((age-.08)/.36*Math.PI);
}
