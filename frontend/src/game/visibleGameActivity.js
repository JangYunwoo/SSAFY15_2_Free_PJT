import { seenOnIsland } from './islandPresence.js';
import { i18n } from '../i18n.js';

const LICENSE = Object.freeze({
  license_testing: ['🚦', 'activityLicenseTest'],
  license_training: ['🚗', 'activityLicensePractice'],
  license_retry: ['🔁', 'activityLicenseRetry'],
});

// 섬에서 보이는 활동만 표시한다. 실내·별도 미니게임의 숨김 규칙은 그대로 둔다.
export function visibleGameActivity({ place, anim, status } = {}, t = i18n.t) {
  if (place === 'shop:casino' && status === 'casino_playing') return `🎲 ${t('activityCasino')}`;
  if (!seenOnIsland(place)) return '';
  const license = Object.hasOwn(LICENSE, status) ? LICENSE[status] : null;
  if (license) return `${license[0]} ${status === 'license_testing' ? t(license[1]) : t('activityPlaying', { game: t(license[1]) })}`;
  return anim === 'fish' ? `🎣 ${t('activityPlaying', { game: t('activityFishing') })}` : '';
}

export function localGameStatus({ place, casino, licenseActive } = {}) {
  if (place === 'shop:casino' && casino) return 'casino_playing';
  return seenOnIsland(place) && licenseActive ? 'license_testing' : null;
}

export function activityStatusChanged(net, status) {
  if (net.activityState === status) return;
  net.activityState = status;
  if (net.online) net.send({ t: 'status', s: status || '' });
}
