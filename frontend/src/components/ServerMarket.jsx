import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MarketSession, MARKET_CATEGORIES, MODERATION_LABELS } from '../api/marketApi.js';
import { useUi } from '../game/ui.js';
import VehiclePreview from './VehiclePreview.jsx';
import { market } from '../game/market.js';

const names = { VEHICLE: '자동차', FURNITURE: '가구', ACCESSORY: '옷' };
const coins = (n) => Number(n || 0).toLocaleString();
// 내가 만든 · 산 작품 바로 쓰기 (작업실 '내가 갖기'와 같은 길): 윗옷은 입고 자동차는 내 차로
const USE = { ACCESSORY: ['입기', '입고 있어요'], VEHICLE: ['이 차로 타기', '타는 차예요'] };
function UseButton({ engine, version, templateId, busy, onUsed }) {
  if (templateId !== 'top-v1' && !templateId?.startsWith('vehicle-')) return null;
  const [label, using] = USE[templateId === 'top-v1' ? 'ACCESSORY' : 'VEHICLE'];
  const inUse = engine.marketInUse(market.byVersion(version));
  return <button type="button" className="btn" disabled={busy || inUse} onClick={() => engine.marketUse(version).then(onUsed)}>{inUse ? using : label}</button>;
}
const message = (e) => e.code === 'PRICE_CHANGED' ? '가격이 바뀌었어요. 새 가격을 확인한 뒤 다시 구매해 주세요.' : e.message || '처리하지 못했어요. 다시 시도해 주세요.';

function Preview({ client, version }) {
  const [url, setUrl] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    let live = true, objectUrl;
    setUrl(null); setError('');
    client.artifact(version).then((blob) => { if (live) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } })
      .catch((e) => { if (live) setError(message(e)); });
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [client, version]);
  if (error) return <p role="alert">{error}</p>;
  return url ? <VehiclePreview url={url} fit="model" height={220} /> : <p role="status">3D 파일을 불러오는 중…</p>;
}

export default function ServerMarket({ engine, player, kind, tab, onNew, madeOnly }) {
  const account = useUi((s) => s.account);
  const client = useMemo(() => new MarketSession(player.id), [player.id, account?.authenticated]);
  const [data, setData] = useState(null), [rows, setRows] = useState([]), [next, setNext] = useState(null);
  const [query, setQuery] = useState(''), [search, setSearch] = useState(''), [detail, setDetail] = useState(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null), [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState(''), [description, setDescription] = useState(''), [templateId, setTemplateId] = useState(''), [file, setFile] = useState(null);
  const [prices, setPrices] = useState({}), [reason, setReason] = useState(''), [admin, setAdmin] = useState(false);
  const [reviewRows, setReviewRows] = useState([]), [reports, setReports] = useState([]), [ownerId, setOwnerId] = useState('');
  const [, setUsed] = useState(0); const used = () => setUsed((n) => n + 1);
  useUi((s) => s.player?.look);
  const lock = useRef(false), generation = useRef(0), selection = useRef(0), mounted = useRef(true);
  const category = MARKET_CATEGORIES[kind];
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; }; }, []);
  const load = useCallback(async () => {
    if (!account?.authenticated) return;
    const run = ++generation.current; setLoading(true);
    try {
      const [me, templates, designs, licenses, targets, earnings, sales, purchases, listed, wallet] = await Promise.all([
        client.read('/me'), client.templates(), client.designs(), client.licenses(), client.targets(), client.earnings(), client.sales(), client.purchases(),
        client.listings({ category, q: search, size: 20 }), client.wallet(),
      ]);
      if (!mounted.current || run !== generation.current) return;
      if (me.player.id !== player.id) { const error = new Error('로그인 계정이 바뀌었어요. 다시 로그인해 주세요.'); error.code = 'SESSION_CHANGED'; throw error; }
      setData({ templates, designs, licenses, targets, earnings, sales, purchases }); setRows(listed.items); setNext(listed.nextCursor);
      setAdmin(me.account.role === 'ADMIN'); engine.marketWallet(wallet.coinBalance, player.id);
      await engine.refreshMarketAppearance(targets);
      if (me.account.role === 'ADMIN') {
        const [queue, reported] = await Promise.all([client.queue(), client.reports()]);
        if (mounted.current && run === generation.current) { setReviewRows(queue); setReports(reported); }
      }
    } catch (e) { if (mounted.current && run === generation.current) setError(message(e)); }
    finally { if (mounted.current && run === generation.current) setLoading(false); }
  }, [client, category, search, account?.authenticated, engine, player.id]);
  useEffect(() => { selection.current++; setDetail(null); setPreview(null); setError(''); load(); }, [load, tab]);
  async function act(work, success) {
    if (lock.current || !account?.authenticated) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try { const result = await work(); if (mounted.current) { setNotice(typeof result === 'string' ? result : success); if (!result?.skipReload) await load(); } }
    catch (e) { if (mounted.current) setError(message(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function chooseListing(row) {
    const run = ++selection.current;
    setDetail(null); setPreview(null); setError('');
    try { const value = await client.detail(row.id); if (mounted.current && run === selection.current) setDetail(value); }
    catch (e) { if (mounted.current && run === selection.current) setError(message(e)); }
  }
  if (!account?.authenticated) return <p className="shop-empty">로그인 상태를 확인해 주세요. 거래소는 로그인해야 쓸 수 있어요.</p>;
  const versionRows = (data?.designs || []).flatMap((d) => d.versions.filter((v) => v.category === category).map((v) => ({ ...v, designId: d.id, title: d.title, listing: d.listings?.find((l) => l.designVersionId === v.id && l.status === 'ACTIVE') })));
  const licenses = data?.licenses.filter((l) => l.category === category) || [];
  const targets = data?.targets.filter((t) => t.category === category) || [];
  const selected = detail?.data;
  const own = selected?.sellerPlayerId === player.id;
  const owned = selected && data?.licenses.some((l) => l.designVersionId === selected.designVersionId);
  const matching = targets.filter((t) => t.templateId === (preview?.templateId || selected?.templateId));
  const chosenTarget = matching.find((t) => t.id === targetId) || matching[0];
  const applyVersion = preview?.id || (owned || own ? selected?.designVersionId : null);
  const changePrice = (key, value) => setPrices((p) => ({ ...p, [key]: value }));
  return <section className="server-market" aria-label={`${names[category]} 거래소`}>
    <div className="market-toolbar"><button className="btn" type="button" disabled={busy || loading} onClick={() => { setError(''); load(); }}>새로고침</button></div>
    {error && <p className="market-error" role="alert">{error}</p>}
    {notice && <p className="market-notice" role="status">{notice}</p>}
    {loading && <p role="status">거래 내역을 불러오는 중…</p>}
    {!data && !loading && <button type="button" className="btn" onClick={load}>다시 연결</button>}
    {data && <>
      {tab === 'market' && <>
        <form className="market-toolbar" onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); }}><label>작품 검색 <input value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} /></label><button type="submit" className="btn">검색</button></form>
        <div className="item-grid">{rows.map((l) => <button key={l.id} type="button" className={`item-card${selected?.id === l.id ? ' sel' : ''}`} onClick={() => chooseListing(l)}><span className="item-icon">{category === 'VEHICLE' ? '🚗' : category === 'FURNITURE' ? '🪑' : '👒'}</span><b>{l.title}</b><span>{coins(l.price)}벨</span><small>{l.creatorNickname} · {l.templateId}</small></button>)}</div>
        {!rows.length && !loading && <p className="shop-empty">판매 중인 작품이 없어요.</p>}
        {next && <button type="button" className="btn" disabled={busy || loading} onClick={() => act(async () => { const page = await client.listings({ category, q: search, cursor: next, size: 20 }); if (mounted.current) { setRows((p) => [...p, ...page.items]); setNext(page.nextCursor); } return { skipReload: true }; }, '')}>더 보기</button>}
        {selected && <div className="market-detail"><h3>{selected.title}</h3><p>{selected.description}</p><p>{selected.creatorNickname} · {coins(selected.price)}벨 · {selected.templateId}</p>
          {own || owned ? <><button type="button" className="btn" onClick={() => setPreview({ id: selected.designVersionId, templateId: selected.templateId })}>3D 보기·적용</button><span>{own ? '내 작품' : '보유한 사용권'}</span></> : <><p>검수 승인된 작품이에요. 구매 후 3D 보기와 적용을 사용할 수 있어요.</p><button type="button" className="btn green" disabled={busy || !detail.etag || player.coins < selected.price || selected.status !== 'ACTIVE'} onClick={() => act(async () => {
            try { const result = await client.buy(selected.id, detail.etag); return `구매 완료 · ${coins(result.paidCoins)}벨 / 제작자 ${coins(result.creatorEarnings)}벨 / 수수료 ${coins(result.platformFee)}벨 · 내 작품에서 적용해 보세요.`; }
            catch (e) { if (e.status === 412) setDetail(await client.detail(selected.id)); throw e; }
          }, '사용권을 구매했어요. 내 작품에서 적용해 보세요.')}>{busy ? '구매 확인 중…' : player.coins < selected.price ? '벨이 모자라요' : `${coins(selected.price)}벨에 구매`}</button></>}
          <label>신고 사유 <input maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label><button type="button" className="btn" disabled={busy || !reason.trim()} onClick={() => act(() => client.report(selected.designVersionId, reason.trim()), '신고를 접수했어요.')}>신고</button>
        </div>}
      </>}
      {tab === 'mine' && <>
        {onNew && <button type="button" className="btn green" disabled={busy} onClick={onNew}>새 {kind === 'top' ? '윗옷' : kind === 'car' ? '자동차' : '의자'} 그림 그리기</button>}
        {onNew && <p className="shop-desc">그린 작품은 팔지 않고 내가 가질 수도 있어요. 가진 작품은 아래에서 언제든 판매로 올릴 수 있어요.</p>}
        {!madeOnly && <form className="market-register" onSubmit={(e) => { e.preventDefault(); act(async () => { await client.register({ title: title.trim(), description, templateId, file }); setFile(null); }, '등록하고 검수를 요청했어요. 승인 후 아래에서 판매 가격을 정해 주세요.'); }}>
          <h3>새 {names[category]} 등록</h3><p>완성된 GLB 파일을 등록해요. 생성 중인 자동차는 내 차 만들기에서 먼저 완성해 주세요.</p>
          <label>작품 이름 <input required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>설명 <textarea maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          <label>기능 템플릿 <select required value={templateId} onChange={(e) => setTemplateId(e.target.value)}><option value="">선택해 주세요</option>{data.templates.filter((t) => t.category === category).map((t) => <option key={t.id} value={t.id}>{t.name} · {t.id}</option>)}</select></label>
          <label>GLB 파일 · 최대 10MiB <input type="file" accept=".glb,model/gltf-binary" required onChange={(e) => setFile(e.target.files[0] || null)} /></label>
          <button type="submit" className="btn green" disabled={busy || !title.trim() || !templateId || !file}>{busy ? '등록 중…' : '등록·검수 요청'}</button>
        </form>}
        <h3>{madeOnly ? '내가 만든 작품' : '내가 등록한 버전'}</h3>{madeOnly && !versionRows.length && <p>아직 만든 작품이 없어요.</p>}
        {versionRows.map((v) => <article key={v.id} className="market-detail"><b>{v.title} · v{v.versionNo}</b><span>{v.moderationStatus === 'DRAFT' ? '내 소장 · 팔지 않는 작품' : MODERATION_LABELS[v.moderationStatus]} · {v.templateId}</span>
          <button type="button" className="btn" onClick={() => setPreview(v)}>3D 보기</button>
          <UseButton engine={engine} version={v.id} templateId={v.templateId} busy={busy} onUsed={used} />
          {['DRAFT', 'REJECTED'].includes(v.moderationStatus) && <button type="button" className="btn" disabled={busy} onClick={() => act(() => client.submit(v.designId, v.id), '검수를 요청했어요. 승인되면 여기서 가격을 정해 판매를 시작해요.')}>{v.moderationStatus === 'DRAFT' ? '판매로 올리기 (검수 요청)' : '검수 요청'}</button>}
          {v.moderationStatus === 'APPROVED' && <><label>판매 가격 (벨) <input aria-label={`${v.title} 판매 가격`} type="number" min="1" max="1000000000" step="1" value={prices[v.id] ?? v.listing?.price ?? 100} onChange={(e) => changePrice(v.id, e.target.value)} /></label>
            <button type="button" className="btn green" disabled={busy || !Number.isSafeInteger(Number(prices[v.id] ?? v.listing?.price ?? 100)) || Number(prices[v.id] ?? v.listing?.price ?? 100) < 1 || Number(prices[v.id] ?? v.listing?.price ?? 100) > 1000000000} onClick={() => act(async () => { const price = Number(prices[v.id] ?? v.listing?.price ?? 100); if (v.listing) { const latest = await client.detail(v.listing.id); await client.change(v.listing.id, price, latest.etag); } else await client.list(v.id, price); }, '판매 가격을 반영했어요.')}>{v.listing ? '가격 변경' : '판매 시작'}</button></>}
          {v.listing && <button type="button" className="btn" disabled={busy} onClick={() => act(async () => { const latest = await client.detail(v.listing.id); await client.cancel(v.listing.id, latest.etag); }, '판매를 중단했어요. 기존 사용권은 유지돼요.')}>판매 중단</button>}
        </article>)}
        {!madeOnly && <><h3>내가 산 사용권</h3>{licenses.length ? licenses.map((l) => <article key={l.id} className="market-detail"><b>{l.title}</b><span>{l.usable ? '영구 개인 사용권' : '사용 정지'} · {l.templateId}</span><button type="button" className="btn" disabled={!l.usable} onClick={() => setPreview({ id: l.designVersionId, templateId: l.templateId })}>3D 보기·적용</button>{l.usable && <UseButton engine={engine} version={l.designVersionId} templateId={l.templateId} busy={busy} onUsed={used} />}</article>) : <p>구매한 사용권이 없어요.</p>}
        <h3>보유 대상과 적용 상태</h3>{targets.length ? targets.map((t) => <article key={t.id} className="market-detail"><span>{t.templateId} · {t.id.slice(0, 8)}</span><span>{t.designVersionId ? t.designUsable ? '적용 중' : '사용 정지' : '기본 모양'}</span>{t.designVersionId && <button type="button" className="btn" disabled={busy} onClick={() => act(async () => { await client.unapply(t); await engine.refreshMarketAppearance(); }, '적용을 해제했어요.')}>적용 해제</button>}</article>) : <p>보유 대상이 없어요. 관리자가 지급한 대상에 작품을 적용할 수 있어요.</p>}</>}
      </>}
      {preview && <div className="market-detail"><h3>3D 미리보기</h3><Preview client={client} version={preview.id} /><button type="button" className="btn" onClick={() => setPreview(null)}>미리보기 닫기</button>
        {matching.length > 0 ? <><label>적용 대상 <select value={chosenTarget?.id || ''} onChange={(e) => setTargetId(e.target.value)}>{matching.map((t) => <option key={t.id} value={t.id}>{t.templateId} · {t.id.slice(0, 8)}</option>)}</select></label><button type="button" className="btn green" disabled={busy || !chosenTarget || !applyVersion} onClick={() => act(async () => { await client.apply(chosenTarget, applyVersion); await engine.refreshMarketAppearance(); }, '적용했어요. 자동차는 V로, 가구는 내 집에서, 옷은 캐릭터에서 확인해 주세요.')}>이 작품 적용</button></> : <p>같은 템플릿의 보유 대상이 있어야 적용할 수 있어요.</p>}
      </div>}
      {tab === 'earn' && <><div className="earn-sum"><div><small>팔린 횟수</small><b>{coins(data.earnings.saleCount)}번</b></div><div><small>판매 총액</small><b>{coins(data.earnings.grossCoins)}</b></div><div><small>수수료</small><b>{coins(data.earnings.platformFees)}</b></div><div className="mine"><small>지급된 수익</small><b>{coins(data.earnings.earnedCoins)}</b></div></div><p>팔리면 바로 내 벨로 들어와요. 수수료는 거래마다 정해진 금액이에요.</p><ul className="earn-list">{data.sales.map((s) => <li key={s.id}><b>{s.title}</b><span>{coins(s.price)}벨 · 수수료 {coins(s.platformFee)}</span><strong>+{coins(s.creatorEarnings)}</strong></li>)}</ul><h3>구매 내역</h3><ul>{data.purchases.map((p) => <li key={p.id}>{p.title} · {coins(p.price)}벨</li>)}</ul></>}
      {admin && <details className="market-detail"><summary>관리자 검수·신고·대상 지급</summary><label>검수·조치 사유 <input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></label>
        {reviewRows.map((v) => <article key={v.id}><b>{v.title} · {v.templateId}</b><button type="button" className="btn" onClick={() => setPreview(v)}>파일 확인</button>{['APPROVED', 'REJECTED'].map((status) => <button key={status} type="button" className="btn" disabled={busy || !reason.trim() || v.creatorPlayerId === player.id} onClick={() => act(() => client.moderate(v.id, status, reason.trim()), '검수 결과를 저장했어요.')}>{MODERATION_LABELS[status]}</button>)}</article>)}
        {reports.filter((r) => r.status === 'OPEN').map((r) => <article key={r.id}><p>신고: {r.reason}</p><span>{r.designVersionId}</span><button type="button" className="btn" disabled={busy || !reason.trim()} onClick={() => act(() => client.moderate(r.designVersionId, 'SUSPENDED', reason.trim(), r.id), '신고한 버전을 정지했어요.')}>사용 정지</button></article>)}
        <label>지급할 플레이어 ID <input value={ownerId} onChange={(e) => setOwnerId(e.target.value)} placeholder="플레이어 UUID" /></label><label>대상 템플릿 <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}><option value="">선택해 주세요</option>{data.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label><button type="button" className="btn" disabled={busy || !/^[a-f0-9-]{36}$/i.test(ownerId) || !templateId} onClick={() => act(() => client.provision(ownerId, templateId), '대상을 지급했어요.')}>대상 지급</button>
      </details>}
    </>}
  </section>;
}
