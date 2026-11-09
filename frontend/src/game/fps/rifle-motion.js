import { getWeapon } from './weapons.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const approach = (value, target, rate, dt) => target + (value - target) * Math.exp(-rate * dt);
const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export function reloadLabel(rifle) {
  if(rifle.phase==='switching')return rifle.weaponId===rifle.transition?.fromId ? '무기를 집어넣는 중' : '무기를 꺼내는 중';
  const weapon = getWeapon(rifle.weaponId);
  if (rifle.phase === 'throwing') return rifle.throwReleased ? '다음 투척을 준비하고 있어요' : '조준한 방향으로 던질 준비 중';
  if (weapon?.id === 'bow') return rifle.phase === 'charging' ? rifle.chargeProgress >= 1 ? '완충! 놓으면 강하게 날아가요' : '누르고 당긴 뒤 놓아서 발사해요' : '짧게 클릭하거나 길게 당겨 쏘세요';
  if (weapon?.ammoLabel) return rifle.phase === 'reloading' ? `${weapon.ammoLabel}을 보충하고 있어요` : !rifle.magazine ? `R을 눌러 ${weapon.ammoLabel} 보충` : weapon.id === 'bow' ? rifle.phase === 'charging' ? rifle.chargeProgress >= 1 ? '완충! 놓으면 강하게 날아가요' : '누르고 당긴 뒤 놓아서 발사해요' : '짧게 클릭하거나 길게 당겨 쏘세요' : weapon.id === 'ricochet_disc' ? '벽에 튕겨 모퉁이 너머를 노려요' : '던진 뒤 1.35초 후 터져요';
  if (weapon?.ammoMode === 'none') return rifle.phase === 'attacking' ? '휘두르는 중' : '왼쪽 클릭으로 휘둘러요';
  if (weapon?.ammoMode === 'fuel') return rifle.phase === 'reloading' ? '연료통을 교체하고 있어요' : rifle.magazine > 0 ? '누르고 있는 동안 화염을 분사해요' : 'R을 눌러 연료통을 교체해요';
  if (weapon?.ammoKind === 'energycell') return rifle.phase === 'reloading' ? '에너지 셀을 교체하고 있어요' : rifle.magazine > 0 ? weapon.beamMode === 'continuous' ? '왼쪽 클릭을 누르는 동안 빔이 이어져요' : '오른쪽 클릭으로 정밀 조준' : 'R을 눌러 셀을 교체해요';
  if (rifle.phase !== 'reloading') return rifle.magazine > 0 ? '오른쪽 클릭으로 정밀 조준' : 'R을 눌러 장전해요';
  if (weapon?.id === 'revolver') return rifle.reloadProgress < .5 ? '실린더를 열고 있어요' : '새 탄을 채우고 있어요';
  if (rifle.reloadProgress < 55/108) return '탄창을 분리하고 있어요';
  if (rifle.reloadProgress < 80/108) return '새 탄창을 넣고 있어요';
  return '장전을 마무리하고 있어요';
}

export function createRifleMotion({ reducedMotion = false } = {}) {
  let ads, stride, breath, walk, sprint, recoil, bounce, lookX, lookY, previous, pending, pose;
  function reset() {
    ads = stride = breath = walk = sprint = recoil = bounce = lookX = lookY = 0;
    previous = null;
    pending = [];
    pose = { ads: 0, position: [0.235, -0.235, -0.68], rotation: [0, 0, 0], bolt: 0 };
  }
  reset();
  return {
    reset,
    setReducedMotion(value) { reducedMotion = value; if (value) recoil = bounce = lookX = lookY = 0; },
    consume(events) { pending.push(...events); },
    update({ player, rifle, input, active = true }, dt) {
      if (!active) { pending = []; previous = null; return pose; }
      dt = clamp(dt, 0, 0.05);
      const aiming = input.aimHeld && getWeapon(rifle.weaponId)?.aimMode !== 'none' && !['reloading','attacking','switching'].includes(rifle.phase);
      ads = approach(ads, aiming ? 1 : 0, 18, dt);
      if (ads > 0.999) ads = 1;
      if (ads < 0.001) ads = 0;
      const speed = Math.hypot(player.vx, player.vz);
      const moving = player.grounded && speed > 0.1;
      walk = approach(walk, moving ? Math.min(speed / 5, 1) : 0, 10, dt);
      sprint = approach(sprint, !reducedMotion && input.sprintHeld && speed > 5 && !aiming ? 1 : 0, 12, dt);
      breath += dt;
      if (moving) stride += dt * speed * 2.5;
      if (!reducedMotion) {
        for (const event of pending) {
          if (event.type === 'shot') recoil = Math.min(recoil + (getWeapon(event.weaponId)?.visualRecoil ?? 1), 2);
          if (event.type === 'jump') bounce = Math.max(bounce - 0.012, -0.025);
          if (event.type === 'land') bounce = Math.min(bounce + 0.02, 0.035);
        }
        if (previous) {
          lookX = clamp(lookX - angleDelta(player.yaw, previous.yaw) * 0.12, -0.02, 0.02);
          lookY = clamp(lookY - angleDelta(player.pitch, previous.pitch) * 0.12, -0.02, 0.02);
        }
      }
      pending = [];
      previous = { yaw: player.yaw, pitch: player.pitch };
      recoil = approach(recoil, 0, 15, dt);
      bounce = approach(bounce, 0, 9, dt);
      lookX = approach(lookX, 0, 12, dt);
      lookY = approach(lookY, 0, 12, dt);
      const hip = 1 - ads;
      const bob = reducedMotion || !player.grounded ? 0 : walk;
      pose = {
        ads,
        position: [0.235 * hip + (lookX + Math.sin(stride) * 0.007 * bob) * hip,
          -0.12 - 0.115 * hip + (lookY + bounce + Math.abs(Math.cos(stride)) * 0.008 * bob + sprint * 0.025 + (reducedMotion ? 0 : Math.sin(breath * 1.7) * .0018)) * hip,
          -0.68 + recoil * 0.012 * hip],
        rotation: [(-recoil * 0.035 + Math.sin(stride * 2) * 0.008 * bob) * hip,
          lookX * hip, sprint * -0.09 * hip + Math.sin(stride) * 0.012 * bob * hip],
        bolt: recoil * 0.015,
      };
      if (ads === 1) {
        pose.position = [0, -0.12, -0.68];
        pose.rotation = [0, 0, 0];
      }
      return pose;
    },
  };
}
