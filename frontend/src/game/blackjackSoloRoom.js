import { i18n } from '../i18n.js';

export function requireBlackjackSoloRoom(room) {
  if (room?.solo === true && Array.isArray(room.members)
    && room.members.filter((member) => member.bot === true).length === 2) return room;
  throw new Error(i18n.t('blackjackSoloNoAi'));
}
