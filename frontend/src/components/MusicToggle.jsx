import { useUi } from '../game/ui.js';

// 🎵 배경음악 켜기 · 끄기 (왼쪽 위 ☰ 메뉴 안 · Shift+M) — 폰 설정의 배경음악 스위치와 같은 상태 (ui.music)
export default function MusicToggle({ engine }) {
  const on = useUi((s) => s.music.on);
  return (
    <button type="button" className={`pill btn-pill music-toggle${on ? ' on' : ''}`} aria-pressed={on} data-keep-menu
      aria-label={on ? '배경음악 끄기 (Shift+M)' : '배경음악 켜기 (Shift+M)'} title={on ? '배경음악 끄기 · Shift+M' : '배경음악 켜기 · Shift+M'}
      onClick={() => engine?.musicToggle()}>
      <span className={`hud-ico music-ico${on ? '' : ' off'}`} aria-hidden="true">🎵</span>음악 {on ? '켜짐' : '꺼짐'}
    </button>
  );
}
