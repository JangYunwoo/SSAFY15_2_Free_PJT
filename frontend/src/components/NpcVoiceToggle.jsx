import { useSyncExternalStore } from 'react';
import { voiceOn, subscribeVoice } from '../game/npcVoice.js';
import { useI18n } from '../i18n.js';

// 대화창 스피커와 같은 설정. 메뉴는 열린 상태를 유지해 바뀐 값을 바로 보여 준다.
export default function NpcVoiceToggle({ engine }) {
  const { t } = useI18n();
  const on = useSyncExternalStore(subscribeVoice, voiceOn, voiceOn);
  const action = t(on ? 'npcVoiceMenuOff' : 'npcVoiceMenuOn');
  return <button type="button" className={`pill btn-pill npc-voice-toggle${on ? ' on' : ''}`} data-keep-menu
    aria-pressed={on} aria-label={action} title={action} onClick={() => engine?.npcVoiceToggle()}>
    <span className="hud-ico" aria-hidden="true">{on ? '🔊' : '🔇'}</span>
    {t('npcVoiceMenuLabel')} {t(on ? 'musicOn' : 'musicOff')}
  </button>;
}
