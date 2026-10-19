import { useState } from 'react';
import { useUi } from '../game/ui.js';

const STATUS = {
  connecting: '연결 중…',
  offline: '혼자 노는 중',
  kicked: '연결 끊김',
};
const STATUS_TITLE = {
  offline: '서버에 연결하지 못해서 다른 주민이 안 보여요. 잠시 후 다시 연결해요',
  kicked: '다른 창에서 같은 주민으로 들어왔거나 섬이 꽉 찼어요. 새로고침하면 다시 들어가요',
};

// 👥 같은 섬 주민 수 · 누르면 누가 어디 있는지
export default function ResidentsPanel() {
  const net = useUi((s) => s.net);
  const residents = useUi((s) => s.residents);
  const [open, setOpen] = useState(false);
  const online = net.status === 'online';
  return (
    <>
      <button type="button" className={`pill btn-pill${online ? '' : ' muted'}`} title={STATUS_TITLE[net.status] || '같은 섬에 있는 주민'}
        onClick={() => online && setOpen((o) => !o)} aria-expanded={open && online}>
        👥 {online ? <>주민 <b>{net.count}</b>명</> : STATUS[net.status] || '연결 중…'}
      </button>
      {open && online && (
        <div id="residents" className="panel small">
          <ul>
            {residents.map((r) => (
              <li key={r.id} className={r.me ? 'me' : ''}>
                <i style={{ background: r.shirt || 'var(--accent)' }} />
                <b>{r.name}{r.me && <small> (나)</small>}</b>
                <span>{r.where}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
