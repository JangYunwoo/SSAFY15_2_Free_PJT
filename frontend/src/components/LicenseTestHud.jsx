import { useUi } from '../game/ui.js';
import '../styles/licenseTest.css';
import { useI18n } from '../i18n.js';

// 🚦 운전면허 장내기능시험 HUD (licenseTestRun.js 가 ui.licenseTest 를 채움): 임무 목록 · 지금 할 일 · 큰 안내 · 결과 창
// 1102: 점수 (100점에서 감점) · 무작위 사건 구간 · 결과 점수표
// 1103: 총점 = 100 - 줄마다 보인 감점 합 (0점 아래 없음) · 실격한 줄은 '실격' 표시 · 불합격이면 총점을 합격 색으로 칠하지 않음
const MARK = { done: '✅', fail: '❌', miss: '⚠️', now: '▶', todo: '·' };

function Scorecard({ card }) {
  const { t } = useI18n();
  return (
    <div className="lt-scorecard" aria-label={t('licenseScoreAria')}>
      <ul>
        {card.rows.map((row) => <li key={row.id} className={`${row.lost ? 'lost' : ''}${row.fail ? ' out' : ''}`}><span>{row.event ? '🎲 ' : ''}{row.label}{row.fail ? <em className="lt-out">{t('licenseDisqualified')}</em> : null}</span><b>{row.lost ? `-${row.lost}` : '0'}</b></li>)}
      </ul>
      <p className={card.passed ? 'ok' : 'low'}>{t('licenseTotal')} <b>{card.score}</b>{t('licensePoints')} <small>{t('licensePassLine', { pass: card.pass, failed: card.passed ? '' : t('licenseFailedSuffix') })}</small></p>
    </div>
  );
}
export default function LicenseTestHud({ engine }) {
  const { t } = useI18n();
  const s = useUi((st) => st.licenseTest);
  if (!s) return null;
  const r = s.result;
  return (
    <div className="license-test" aria-live="polite">
      <div className="lt-panel pill">
        <div className="lt-head">
          <b>{t('licenseTitle')}</b>
          {s.score != null && <span className={`lt-score${s.score < s.passScore ? ' low' : ''}`} aria-label={t('licenseScoreLabel', { score: s.score })}>💯 {s.score}</span>}
          <span className={`lt-time${s.time <= 30 ? ' low' : ''}`}>⏱ {Math.floor(s.time / 60)}:{String(s.time % 60).padStart(2, '0')}</span>
          {!r && <button type="button" className="lt-quit" onClick={() => engine?.licenseTestQuit?.()}>{t('licenseQuit')}</button>}
        </div>
        <ol className="lt-missions">
          {s.missions.map((m) => <li key={m.id} className={`${m.state}${m.event ? ' event' : ''}`}>{MARK[m.state] ?? '·'} {m.label}{m.lost ? <em> -{m.lost}</em> : null}</li>)}
        </ol>
        {s.prompt && <p className="lt-prompt">{s.prompt}</p>}
        {!r && s.controls && <p className="lt-controls">{s.controls}</p>}
        {s.off > 0 && !r && <p className="lt-off">{t('licenseOffCourse', { off: s.off.toFixed(1), max: s.offMax })}</p>}
      </div>
      {s.big && !r && <div key={s.big} className={`lt-big ${s.tone}`}>{s.big}</div>}
      {s.examiner && !r && <div key={s.examiner} className="lt-examiner" role="status"><span aria-hidden="true">🧑‍✈️</span> {t('licenseExaminer')} · {s.examiner}</div>}
      {r && (
        <div className={`lt-result ${r.status}`} role="dialog" aria-label={t('licenseResultAria')}>
          <h2>{r.title}</h2>
          {r.stars > 0 && <p className="lt-stars" aria-label={t('licenseStars', { count: r.stars })}>{'★'.repeat(r.stars)}<span>{'★'.repeat(3 - r.stars)}</span></p>}
          {r.card && <div className="lt-card" aria-label={t('licenseCard')}>
            <b>🪪 {t('licenseCard')}</b>
            <span>{r.card.kind}</span>
            <small>{t('licenseCardLine', { issued: r.card.issued, min: Math.floor(r.card.time / 60), sec: r.card.time % 60 })}{r.card.retries ? t('licenseRetries', { count: r.card.retries }) : t('licenseFirstTry')}</small>
          </div>}
          {r.scorecard && <Scorecard card={r.scorecard} />}
          <p>{r.message}</p>
          {r.status !== 'checking' && (
            <div className="btn-row">
              {r.status === 'failed' && <button type="button" className="btn green" onClick={() => void engine?.licenseTestRetry?.()}>{t('licenseRetry')}</button>}
              <button type="button" className="btn" onClick={() => engine?.licenseTestQuit?.()}>{r.status === 'passed' ? t('licenseOk') : t('licenseQuit')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
