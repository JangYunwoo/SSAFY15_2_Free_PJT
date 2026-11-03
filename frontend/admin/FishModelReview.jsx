import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import { contentLabel, failureText, generationAdminApi } from './generationAdmin.js';
import { askText } from './adminDialog.js';

// 물고기 3D 미리 만들기 — 2D · 3D 나란히 보고 승인 · 반려 · 끄기 (낚시 · 도감 탭 안). 모두 사유 필수 · 감사 로그.
const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const why = (e) => e?.message || '요청에 실패했어요';

function useReason(onDone) {
  const [msg, setMsg] = useState('');
  const act = async (label, fn) => {
    const reason = await askText(`${label} — 사유 (기록용, 꼭 써 주세요)`, '');
    if (reason === null) return;
    if (!reason.trim()) { setMsg('사유를 써야 해요.'); return; }
    setMsg('');
    fn(reason.trim()).then(() => { setMsg(`${label} 했어요.`); onDone?.(); }).catch((e) => setMsg(why(e)));
  };
  return [msg, act];
}

export default function FishModelReview() {
  const api = useMemo(() => generationAdminApi(call), []);
  return <ContentReview api={api} />;
}

function ContentReview({ api }) {
  const [status, setStatus] = useState('PENDING_REVIEW');
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.contentAssets('FISH', status).then((r) => setItems(r.assets)).catch((e) => setError(why(e)));
  }, [api, status]);
  useEffect(load, [load]);
  const [msg, act] = useReason(() => { setOpen(null); load(); });
  const show = (id) => api.contentAsset(id).then(setOpen).catch((e) => setError(why(e)));

  return (
    <section>
      <h3>물고기 3D 미리 만들기 — 2D · 3D 비교 승인</h3>
      <div className="row">
        {['PENDING_REVIEW', 'APPROVED', 'GENERATING', 'FAILED', 'REJECTED', 'DISABLED'].map((s) => (
          <button key={s} type="button" className={status === s ? '' : 'ghost'} onClick={() => setStatus(s)}>{contentLabel(s)}</button>
        ))}
      </div>
      {msg && <p className="muted">{msg}</p>}
      {error && <p className="error">{error}</p>}
      {items && items.length === 0 && <p className="muted">해당하는 결과가 없어요.</p>}
      {items && items.length > 0 && (
        <table>
          <thead><tr><th>어종</th><th>상태</th><th>만든 때</th><th>모델</th><th>실패 이유</th><th /></tr></thead>
          <tbody>
            {items.map((a) => (
              <tr key={a.assetId}>
                <td>{a.contentKey}</td>
                <td>{contentLabel(a.status)}</td>
                <td>{when(a.createdAt)}</td>
                <td><small>{a.modelName} {a.modelVersion}</small></td>
                <td><small>{failureText(a)}</small></td>
                <td><button type="button" className="ghost" onClick={() => show(a.assetId)}>비교</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && (
        <div className="card inner">
          <b>{open.contentKey}</b> <small>{contentLabel(open.status)} · {open.sourceKind} · 프롬프트 {open.promptVersion || '-'}</small>
          <div className="row">
            {open.sourceUrl && <figure><img className="thumb" src={open.sourceUrl} alt="2D 기준 그림" /><figcaption>2D 기준 그림</figcaption></figure>}
            {open.thumbnailUrl && <figure><img className="thumb" src={open.thumbnailUrl} alt="3D 미리보기" /><figcaption>3D 미리보기</figcaption></figure>}
          </div>
          <p><small>
            {open.modelUrl && <a href={open.modelUrl} target="_blank" rel="noreferrer">상세 GLB</a>}
            {open.lodUrl && <> · <a href={open.lodUrl} target="_blank" rel="noreferrer">월드 LOD GLB</a></>}
            {' '}· sha256 {open.modelSha256 ? `${open.modelSha256.slice(0, 12)}…` : '-'} · 2D 모델 {open.imageModel || '-'} ({open.imageModelLicense || '라이선스 없음'})
          </small></p>
          {open.prompt && <p><small>{open.prompt}</small></p>}
          <div className="row">
            {open.status === 'PENDING_REVIEW' && <button type="button" onClick={() => act('승인', (r) => api.approve(open.assetId, r))}>승인</button>}
            {open.status === 'PENDING_REVIEW' && <button type="button" className="ghost" onClick={() => act('반려', (r) => api.reject(open.assetId, r))}>반려</button>}
            {open.status === 'APPROVED' && <button type="button" className="ghost" onClick={() => act('끄기', (r) => api.disableContent(open.assetId, r))}>끄기 (기본 모양으로)</button>}
            {open.status === 'DISABLED' && <button type="button" className="ghost" onClick={() => act('다시 켜기', (r) => api.enableContent(open.assetId, r))}>다시 켜기</button>}
            <button type="button" className="ghost" onClick={() => setOpen(null)}>닫기</button>
          </div>
        </div>
      )}
    </section>
  );
}
