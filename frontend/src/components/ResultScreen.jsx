import { useUi } from '../game/ui.js';
import RankingList from './RankingList.jsx';

// 미니게임 결과: 점수 · 최고 기록 · 받은 벨 · 이 게임 랭킹
export default function ResultScreen({ engine }) {
  const r = useUi((s) => s.result);
  const me = useUi((s) => s.player?.nickname);
  if (!r) return null;
  if (r.multi) return ( // 여럿이 한 판: 순위·보상은 서버가 정한 그대로
    <section id="resultScreen" className="screen">
      <div className="panel result-panel">
        <h2>{r.title}</h2>
        <div className="result-rows">
          <div id="resultRows">{r.rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
          <div>내 점수 <b>{r.score}</b></div>
          <div className="earn"><i className="coin" /> +<b>{r.coins}</b>벨 <small>(서버가 한 번만 지급)</small></div>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => engine.retry()}>게임방 목록</button>
          <button type="button" className="btn big green" onClick={() => engine.exitMini()}>서울섬으로 돌아가기</button>
        </div>
      </div>
    </section>
  );
  if (r.kart) return <KartResult r={r} engine={engine} />;
  return (
    <section id="resultScreen" className="screen">
      <div className="panel result-panel">
        <h2>{r.title}</h2>
        <div className="result-rows">
          <div id="resultRows">{r.rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
          <div>점수 <b>{r.score}</b> <span id="rBest">{r.isBest ? '최고 기록!' : `(최고 ${r.best})`}</span></div>
          <div className="earn"><i className="coin" /> +<b>{r.coins}</b>벨</div>
        </div>
        <div className="result-rank">
          <h3>🏆 랭킹 {r.myRank ? <small>내 순위 {r.myRank}위</small> : null}</h3>
          <RankingList list={r.ranking} me={me} online={r.online} />
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => engine.retry()}>다시 하기</button>
          <button type="button" className="btn big green" onClick={() => engine.exitMini()}>서울섬으로 돌아가기</button>
        </div>
      </div>
    </section>
  );
}

// 카트: 회원은 서버 상세 기록이 기준 (저장 실패해도 결과는 바로 보이고 같은 기록으로 다시 시도) · 손님은 이번 접속에서만
const KART_STATE = {
  saving: '기록을 서버에 저장하는 중…',
  saved: '서버에 기록을 저장했어요',
  failed: '기록 저장 실패 — 같은 기록으로 다시 시도할 수 있어요',
  rejected: '기록을 저장하지 못했어요',
  guest: '손님 기록이라 이번 접속에서만 남아요',
};
const sec = (v) => (v == null ? '-' : `${Number(v).toFixed(2)}초`);
function KartResult({ r, engine }) {
  const k = r.kart, settled = k.state === 'saved' || k.state === 'guest';
  return (
    <section id="resultScreen" className="screen">
      <div className="panel result-panel">
        <h2>{r.title}</h2>
        <div className="result-rows">
          <div id="resultRows">{r.rows.map(([a, v]) => <div key={a}><span>{a}</span><b>{v}</b></div>)}</div>
          {settled
            ? <div className="earn"><i className="coin" /> +<b>{k.reward?.awardedCoins ?? 0}</b>벨{k.state === 'saved' ? <small> (서버가 한 번만 지급)</small> : null}</div>
            : <div className="earn"><i className="coin" /> 벨 지급은 저장이 끝나면 확정돼요</div>}
        </div>
        <div className={`kart-save ${k.state}`} id="kartSave" data-state={k.state}>
          <p>{KART_STATE[k.state]}{k.state === 'rejected' && k.message ? ` (${k.message})` : ''}</p>
          {k.records && (
            <div className="kart-records">
              <div>최고 기록 <b>{sec(k.records.bestFinishTime)}</b>{k.records.newBestFinish ? <em> 새 기록!</em> : null}</div>
              <div>베스트 랩 <b>{sec(k.records.bestLapTime)}</b>{k.records.newBestLap ? <em> 새 기록!</em> : null}</div>
            </div>
          )}
          {k.state === 'failed' && <button type="button" className="btn green" id="kartSaveRetry" onClick={() => engine.retryKartSave()}>다시 시도</button>}
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => engine.retry()}>다시 하기</button>
          <button type="button" className="btn big green" onClick={() => engine.exitMini()}>서울섬으로 돌아가기</button>
        </div>
      </div>
    </section>
  );
}
