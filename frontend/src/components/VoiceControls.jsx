import { useUi } from '../game/ui.js';
import { voiceStatusKey } from '../game/voiceRules.js';
import { useI18n } from '../i18n.js';
import { englishContent } from '../i18n/content.js';

function VoiceMicIcon({ muted = false }) {
  return (
    <span className="hud-ico" aria-hidden="true">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {muted ? (
          <path d="M2 2l20 20M9 9v3a3 3 0 0 0 5.1 2.1M9 5a3 3 0 0 1 6 0v6M5 10v2a7 7 0 0 0 12 4.9M19 10v2c0 .8-.1 1.5-.4 2.2" />
        ) : (
          <path d="M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2" />
        )}
        <path d="M12 19v3" />
      </svg>
    </span>
  );
}

// 🎙️ 근접 보이스: 켜기 · 끄기 · 누르고 말하기(B) · 입력 장치 · 상태
// 켜기 전에는 마이크 권한을 묻지 않음. 손님은 로그인 안내만
export default function VoiceControls({ engine }) {
  const { language, t } = useI18n();
  const voice = useUi((s) => s.voice);
  const member = useUi((s) => !!s.account?.authenticated);
  const key = voiceStatusKey(voice);
  const label = t(`voiceStatus${key[0].toUpperCase()}${key.slice(1)}`);
  const on = voice.status !== 'off' && voice.status !== 'failed';
  const failed = voice.status === 'failed';
  const live = voice.status === 'listening' || voice.status === 'talking';

  if (!member) {
    return (
      <div className="voice-controls">
        <button type="button" className="pill btn-pill muted" aria-disabled="true" title={t('voiceMembersOnly')}
          onClick={() => engine?.voiceEnable()}><VoiceMicIcon />{t('voiceLabel')}<small>{t('voiceLoginRequired')}</small></button>
      </div>
    );
  }

  // 누르고 있는 동안만 말하기 (마우스 · 터치). 키보드는 B
  const hold = {
    onPointerDown: (e) => { e.preventDefault(); engine?.voiceTalk(true); },
    onPointerUp: () => engine?.voiceTalk(false),
    onPointerLeave: () => engine?.voiceTalk(false),
    onPointerCancel: () => engine?.voiceTalk(false),
    onBlur: () => engine?.voiceTalk(false),
  };

  return (
    <div className={`voice-controls${on ? ' on' : ''}`}>
      <div className="voice-row">
        <button type="button" className={`pill btn-pill voice-toggle${on ? ' on' : ''}`} aria-pressed={on}
          aria-label={on ? t('voiceTurnOffAria', { status: label }) : t(failed ? 'voiceRetryAria' : 'voiceTurnOn')}
          title={t(on ? 'voiceTurnOff' : failed ? 'voiceRetry' : 'voiceTurnOnTitle')}
          onClick={() => (on ? engine?.voiceDisable() : engine?.voiceEnable())}>
          <VoiceMicIcon muted={!on} />{t('voiceLabel')}<span className={`voice-status s-${key}`} role="status" aria-live="polite">{label}</span>
        </button>
        {live && voice.mic === 'ok' && (
          <button type="button" className={`pill btn-pill voice-ptt${voice.talking ? ' talking' : ''}`} aria-pressed={voice.talking}
            aria-label={t('voiceHoldAria')} title={t('voiceHoldTitle')} {...hold}>
            {t(voice.talking ? 'voiceTalking' : 'voiceTalk')} <small>B</small>
          </button>
        )}
        {on && voice.blocked && <button type="button" className="pill btn-pill" onClick={() => engine?.voiceStartAudio()}>🔈 {t('voiceEnableAudio')}</button>}
      </div>
      {(on || failed) && (
        <div className="voice-panel panel small">
          {voice.error && <p className="voice-error" role="alert">{englishContent(voice.error, { language, code: 'VOICE_ERROR', fallback: 'Voice chat is unavailable. Check your microphone and try again.' , overrides: { VOICE_ERROR: 'Voice chat is unavailable. Check your microphone and try again.' } })}</p>}
          {live && voice.devices.length > 1 && (
            <label className="voice-device">
              <span>{t('voiceMicrophone')}</span>
              <select value={voice.device} onChange={(e) => engine?.voiceDevice(e.target.value)}>
                <option value="">{t('voiceDefaultMicrophone')}</option>
                {voice.devices.filter((d) => d.id !== 'default').map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </label>
          )}
          {failed && <button type="button" className="btn voice-close" onClick={() => engine?.voiceDisable()}>{t('close')}</button>}
          <p className="voice-note">{t('voicePrivacyNote')}</p>
        </div>
      )}
    </div>
  );
}
