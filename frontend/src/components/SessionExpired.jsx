import { useEffect } from 'react';
import { ui, useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';

// 로그인 만료 또는 중복 탭 종료: 중복 탭에서는 안내를 닫고 계속 플레이할 수 없다.
// 다시 로그인 → 시작 화면의 로그인 화면 (ui.titleView = 'login')
export default function SessionExpired({ engine }) {
  const open = useUi((s) => s.authExpired);
  const duplicate = open === 'duplicate';
  useEffect(() => { if (open) sfx.miss(); }, [open]);
  if (!open || !engine) return null;
  const later = () => { sfx.click(); ui.set({ authExpired: false }); };
  const relogin = () => {
    ui.set({ authExpired: false, titleView: 'login' });
    if (ui.get().mode === 'title') sfx.click(); else engine.toTitle();
  };
  return (
    <div id="expiredPanel" className="panel" role="alertdialog" aria-labelledby="expiredTitle" aria-describedby="expiredText">
      <h2 id="expiredTitle">{duplicate ? '다른 창에서 접속했어요' : '로그인이 풀렸어요'}</h2>
      <p id="expiredText">{duplicate ? '이 창의 플레이를 종료했어요. 새로 연 창에서 계속해 주세요.' : <>오래 쉬었거나 다른 곳에서 로그인해서 로그인이 끝났어요.<br />다시 로그인하면 이어서 할 수 있어요.</>}</p>
      <div className="btn-row">
        {!duplicate && <button type="button" className="btn" onClick={later}>나중에</button>}
        <button type="button" className="btn green" onClick={relogin} autoFocus>{duplicate ? '로그인 화면으로' : '다시 로그인'}</button>
      </div>
    </div>
  );
}
