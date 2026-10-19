import { useEffect } from 'react';
import { ui, useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';

// 로그인이 풀렸을 때 (로그인 상태에서 서버가 401): 다시 로그인하러 가거나, 로그인 없이 계속 놀기
//  ui.authExpired = true 일 때만 보임 · 다시 로그인 → 시작 화면의 로그인 화면 (ui.titleView = 'login')
export default function SessionExpired({ engine }) {
  const open = useUi((s) => s.authExpired);
  useEffect(() => { if (open) sfx.miss(); }, [open]);
  if (!open || !engine) return null;
  const later = () => { sfx.click(); ui.set({ authExpired: false }); };
  const relogin = () => {
    ui.set({ authExpired: false, titleView: 'login' });
    if (ui.get().mode === 'title') sfx.click(); else engine.toTitle();
  };
  return (
    <div id="expiredPanel" className="panel" role="alertdialog" aria-labelledby="expiredTitle" aria-describedby="expiredText">
      <h2 id="expiredTitle">로그인이 풀렸어요</h2>
      <p id="expiredText">오래 쉬었거나 다른 곳에서 로그인해서 로그인이 끝났어요.<br />다시 로그인하면 이어서 할 수 있어요.</p>
      <div className="btn-row">
        <button type="button" className="btn" onClick={later}>나중에</button>
        <button type="button" className="btn green" onClick={relogin} autoFocus>다시 로그인</button>
      </div>
    </div>
  );
}
