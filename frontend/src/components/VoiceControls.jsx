import { useUi } from '../game/ui.js';
import { VOICE_STATUS, voiceStatusKey } from '../game/voiceRules.js';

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
  const voice = useUi((s) => s.voice);
  const member = useUi((s) => !!s.account?.authenticated);
  const key = voiceStatusKey(voice);
  const label = VOICE_STATUS[key];
  const on = voice.status !== 'off' && voice.status !== 'failed';
  const failed = voice.status === 'failed';
  const live = voice.status === 'listening' || voice.status === 'talking';

  if (!member) {
    return (
      <div className="voice-controls">
        <button type="button" className="pill btn-pill muted" aria-disabled="true" title="로그인한 주민만 보이스를 쓸 수 있어요"
          onClick={() => engine?.voiceEnable()}><VoiceMicIcon />보이스<small>로그인 필요</small></button>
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
          aria-label={on ? `보이스 끄기 (지금 ${label})` : failed ? '보이스 다시 켜기 (연결 실패)' : '보이스 켜기'}
          title={on ? '보이스 끄기' : failed ? '다시 켜기' : '보이스 켜기 · 가까운 주민과 B 를 누르고 대화'}
          onClick={() => (on ? engine?.voiceDisable() : engine?.voiceEnable())}>
          <VoiceMicIcon muted={!on} />보이스<span className={`voice-status s-${key}`} role="status" aria-live="polite">{label}</span>
        </button>
        {live && voice.mic === 'ok' && (
          <button type="button" className={`pill btn-pill voice-ptt${voice.talking ? ' talking' : ''}`} aria-pressed={voice.talking}
            aria-label="누르고 있는 동안 말하기 (B)" title="누르고 있는 동안 말하기 · 키보드는 B" {...hold}>
            {voice.talking ? '🔴 말하는 중' : '🗣️ 말하기'} <small>B</small>
          </button>
        )}
        {on && voice.blocked && <button type="button" className="pill btn-pill" onClick={() => engine?.voiceStartAudio()}>🔈 소리 켜기</button>}
      </div>
      {(on || failed) && (
        <div className="voice-panel panel small">
          {voice.error && <p className="voice-error" role="alert">{voice.error}</p>}
          {live && voice.devices.length > 1 && (
            <label className="voice-device">
              <span>마이크</span>
              <select value={voice.device} onChange={(e) => engine?.voiceDevice(e.target.value)}>
                <option value="">기본 마이크</option>
                {voice.devices.filter((d) => d.id !== 'default').map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </label>
          )}
          {failed && <button type="button" className="btn voice-close" onClick={() => engine?.voiceDisable()}>닫기</button>}
          <p className="voice-note">녹음하지 않아요 · 가까이(약 18m) 있는 주민 누구나 들을 수 있어요 (비밀 대화가 아니에요)</p>
        </div>
      )}
    </div>
  );
}
