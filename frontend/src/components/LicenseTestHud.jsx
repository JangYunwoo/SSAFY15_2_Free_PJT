import { useUi } from '../game/ui.js';
import '../styles/licenseTest.css';

// 🚦 운전면허 장내기능시험 HUD (licenseTestRun.js 가 ui.licenseTest 를 채움): 임무 목록 · 지금 할 일 · 큰 안내 · 결과 창
export default function LicenseTestHud({ engine }) {
  const s = useUi((st) => st.licenseTest);
  if (!s) return null;
  const r = s.result;
  return (
    <div className="license-test" aria-live="polite">
      <div className="lt-panel pill">
        <div className="lt-head">
          <b>🚦 장내기능시험</b>
          <span className={`lt-time${s.time <= 30 ? ' low' : ''}`}>⏱ {Math.floor(s.time / 60)}:{String(s.time % 60).padStart(2, '0')}</span>
          {!r && <button type="button" className="lt-quit" onClick={() => engine?.licenseTestQuit?.()}>그만하기</button>}
        </div>
        <ol className="lt-missions">
          {s.missions.map((m) => <li key={m.id} className={m.state}>{m.state === 'done' ? '✅' : m.state === 'fail' ? '❌' : m.state === 'now' ? '▶' : '·'} {m.label}</li>)}
        </ol>
        {s.prompt && <p className="lt-prompt">{s.prompt}</p>}
        {s.off > 0 && !r && <p className="lt-off">코스 이탈 {s.off.toFixed(1)} / {s.offMax}초</p>}
      </div>
      {s.big && !r && <div key={s.big} className={`lt-big ${s.tone}`}>{s.big}</div>}
      {r && (
        <div className={`lt-result ${r.status}`} role="dialog" aria-label="시험 결과">
          <h2>{r.title}</h2>
          <p>{r.message}</p>
          {r.status !== 'checking' && (
            <div className="btn-row">
              {r.status === 'failed' && <button type="button" className="btn green" onClick={() => void engine?.licenseTestRetry?.()}>다시 도전</button>}
              <button type="button" className="btn" onClick={() => engine?.licenseTestQuit?.()}>{r.status === 'passed' ? '확인' : '그만하기'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
