import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MarketSession, MARKET_CATEGORIES, MODERATION_LABELS } from '../api/marketApi.js';
import { useUi } from '../game/ui.js';
import VehicleMarket from './VehicleMarket.jsx';
import { market } from '../game/market.js';
import VehiclePreview from './VehiclePreview.jsx';
import MarketDialog from './MarketDialog.jsx';
import { loadMarketView, marketMessage } from '../api/marketView.js';
import { MARKET_SHOPS } from '../game/marketShop.js';
import DrawnHairPreview from './DrawnHairPreview.jsx';
import HairMarketUpload from './HairMarketUpload.jsx';

const names = { VEHICLE: '자동차', FURNITURE: '가구', ACCESSORY: '옷' };
const coins = (n) => Number(n || 0).toLocaleString();
const message = marketMessage;
const empty = { templates: [], designs: [], licenses: [], targets: [], sales: [], purchases: [] };

function Cover({ item, icon }) {
  const [failed, setFailed] = useState(false);
  return <span className="market-cover" aria-hidden="true">{item.hasPreview && !failed
    ? <img src={`${import.meta.env?.VITE_API_BASE || ''}/api/v1/design-versions/${item.designVersionId || item.id}/preview`} alt="" onError={() => setFailed(true)} />
    : <span className="market-cover-icon">{icon}</span>}<span className="market-cover-tag">주민의 작품</span></span>;
}

const USE = { ACCESSORY: ['입기', '입고 있어요'], HAIR: ['이 머리로 하기', '이 머리예요'], VEHICLE: ['이 차로 타기', '타는 차예요'] };
function UseButton({ engine, version, templateId, busy, act }) {
  if (templateId !== 'top-v1' && templateId !== 'hair-v1' && !templateId?.startsWith('vehicle-')) return null;
  const [label, using] = USE[templateId === 'top-v1' ? 'ACCESSORY' : templateId === 'hair-v1' ? 'HAIR' : 'VEHICLE'];
  const inUse = engine.marketInUse(market.byVersion(version));
  return <button type="button" className="btn" disabled={busy || inUse} onClick={() => act(async () => { const result = await engine.marketUse(version); if (!result?.ok) throw new Error('지금은 이 작품을 사용할 수 없어요. 다시 연결해 사용 상태를 확인해 주세요.'); }, '작품을 사용했어요.')}>{inUse ? using : label}</button>;
}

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

export default function ServerMarket({ engine, player, kind, tab, onNew }) {
  const account = useUi((s) => s.account);
  const client = useMemo(() => new MarketSession(player.id, () => mounted.current && engine.canTrade(kind)), [player.id, account?.authenticated, engine, kind]);
  const [data, setData] = useState(null), [rows, setRows] = useState([]), [next, setNext] = useState(null);
  const [query, setQuery] = useState(''), [search, setSearch] = useState(''), [detail, setDetail] = useState(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null), [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState(''), [description, setDescription] = useState(''), [templateId, setTemplateId] = useState(''), [file, setFile] = useState(null);
  const [prices, setPrices] = useState({}), [reason, setReason] = useState(''), [admin, setAdmin] = useState(false);
  const [reviewRows, setReviewRows] = useState([]), [reports, setReports] = useState([]), [ownerId, setOwnerId] = useState('');
  const [adminTemplate, setAdminTemplate] = useState(''), [adminOpen, setAdminOpen] = useState(false), [confirmBuy, setConfirmBuy] = useState(false);
  const [loadError, setLoadError] = useState(''), [ready, setReady] = useState(false), [bought, setBought] = useState(new Set());
  const detailRef = useRef(null), registerRef = useRef(null), selectedId = useRef(null);
  const lock = useRef(false), generation = useRef(0), selection = useRef(0), mounted = useRef(true);
  const category = MARKET_CATEGORIES[kind], shelf = MARKET_SHOPS[kind].templateId; // 헤어는 윗옷과 같은 분류라 템플릿으로 거름
  const mineKind = (row) => (shelf ? row.templateId === shelf : row.category === category);
  const hair = kind === 'hair';
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; }; }, []);
  const load = useCallback(async () => {
    if (!account?.authenticated) return;
    const run = ++generation.current; setLoading(true); setReady(false); setLoadError('');
    try {
      const selectionRun = selection.current;
      const [{ me, listed, wallet, ...view }, latestDetail] = await Promise.all([
        loadMarketView(client, tab, shelf ? { templateId: shelf, q: search, size: 20 } : { category, q: search, size: 20 }),
        selectedId.current ? client.detail(selectedId.current).catch(() => null) : null,
      ]);
      if (!mounted.current || run !== generation.current) return;
      if (me.player.id !== player.id) { const error = new Error('로그인 계정이 바뀌었어요. 다시 로그인해 주세요.'); error.code = 'SESSION_CHANGED'; throw error; }
      setData({ ...empty, ...view }); if (listed) { setRows(listed.items); setNext(listed.nextCursor); }
      setAdmin(me.account.role === 'ADMIN'); engine.marketWallet(wallet.coinBalance, player.id);
      if (selectionRun === selection.current && selectedId.current) setDetail(latestDetail);
      setReady(true);
      if (view.targets) engine.refreshMarketAppearance(view.targets).catch(() => { if (mounted.current && run === generation.current) setError('거래 내역은 연결됐지만 3D 작품을 복원하지 못했어요. 상점을 다시 열어 확인해 주세요.'); });
    } catch (e) { if (mounted.current && run === generation.current) setLoadError(message(e)); }
    finally { if (mounted.current && run === generation.current) setLoading(false); }
  }, [client, category, shelf, search, tab, account?.authenticated, engine, player.id]);
  useEffect(() => { selection.current++; selectedId.current = null; setDetail(null); setPreview(null); setError(''); load(); }, [load, tab]);
  useEffect(() => {
    if (!adminOpen || !admin) return;
    let live = true;
    Promise.all([client.queue(), client.reports()]).then(([queue, reported]) => { if (live) { setReviewRows(queue); setReports(reported); } }).catch((e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [adminOpen, admin, client, data]);
  async function act(work, success) {
    if (lock.current || !ready || !account?.authenticated || !engine.canTrade(kind)) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try { const result = await work(); if (mounted.current) { setNotice(typeof result === 'string' ? result : success); if (!result?.skipReload) await load(); } }
    catch (e) { if (mounted.current) setError(message(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function chooseListing(row) {
    if (lock.current) return;
    const run = ++selection.current;
    selectedId.current = row.id;
    setDetail(null); setPreview(null); setError('');
    try { const value = await client.detail(row.id); if (mounted.current && run === selection.current) { setDetail(value); setRows((old) => old.flatMap((item) => item.id !== row.id ? [item] : value.data.status === 'ACTIVE' ? [{ ...item, ...value.data }] : [])); requestAnimationFrame(() => detailRef.current?.focus()); } }
    catch (e) { if (mounted.current && run === selection.current) setError(message(e)); }
  }
  if (!account?.authenticated) return <p className="shop-empty">로그인 상태를 확인해 주세요. 거래소는 로그인해야 쓸 수 있어요.</p>;
  const versionRows = (data?.designs || []).flatMap((d) => d.versions.filter(mineKind).map((v) => ({ ...v, designId: d.id, title: d.title, listing: d.listings?.find((l) => l.designVersionId === v.id && l.status === 'ACTIVE') })));
  const licenses = data?.licenses.filter(mineKind) || [];
  const targets = data?.targets.filter(mineKind) || [];
  const selected = detail?.data;
  const own = selected?.sellerPlayerId === player.id;
  const owned = selected && (bought.has(selected.designVersionId) || data?.licenses.some((l) => l.designVersionId === selected.designVersionId));
  const matching = targets.filter((t) => t.templateId === (preview?.templateId || selected?.templateId));
  const chosenTarget = matching.find((t) => t.id === targetId) || matching[0];
  const applyVersion = preview?.id || (owned || own ? selected?.designVersionId : null);
  const changePrice = (key, value) => setPrices((p) => ({ ...p, [key]: value }));
  const templateName = (id) => data?.templates.find((t) => t.id === id)?.name || '작품 외형';
  const blocked = busy || loading || !ready;
  async function refreshAppearance() {
    try { await engine.refreshMarketAppearance(); }
    catch { if (mounted.current) setError('적용 기록은 저장됐지만 3D 파일을 표시하지 못했어요. 상점을 다시 열어 확인해 주세요.'); }
  }
  const purchase = () => act(async () => {
    try {
      const result = await client.buy(selected.id, detail.etag);
      if (mounted.current) { setBought((old) => new Set([...old, selected.designVersionId])); engine.marketWallet(result.coinBalance, player.id); setConfirmBuy(false); }
      return `구매 완료! ${coins(result.paidCoins)}냥 결제 · 제작자 ${coins(result.creatorEarnings)}냥 · 상점 수수료 ${coins(result.platformFee)}냥`;
    } catch (e) {
      if (mounted.current) setConfirmBuy(false);
      if ([404, 409, 412].includes(e.status)) { const latest = await client.detail(selected.id).catch(() => null); if (mounted.current) setDetail(latest); await load(); }
      throw e;
    }
  });
  return <section className="server-market" aria-label={`${hair ? MARKET_SHOPS.hair.name : names[category]} 작품 거래소`}>
    <div className="market-intro"><div><span>이 상점의 주민 작품</span><h3>{MARKET_SHOPS[kind].note}</h3></div><button className="btn" type="button" disabled={blocked || loading} onClick={() => { setError(''); load(); }}>↻ 새로고침</button></div>
    {error && <p className="market-error" role="alert">{error}</p>}
    {notice && <p className="market-notice" role="status">{notice}</p>}
    {loading && <p role="status">거래 내역을 불러오는 중…</p>}
    {loadError && <div className="market-error" role="alert"><p>{loadError}</p><button type="button" className="btn" onClick={load}>다시 연결</button></div>}
    {!data && !loading && <button type="button" className="btn" onClick={load}>다시 연결</button>}
    {data && <>
      {tab === 'market' && <>
        <form className="market-search" onSubmit={(e) => { e.preventDefault(); if (search === query.trim()) load(); else setSearch(query.trim()); }}><label htmlFor="market-search">작품 찾기</label><input id="market-search" value={query} maxLength={100} placeholder="마음에 드는 작품 이름" onChange={(e) => setQuery(e.target.value)} /><button type="submit" className="btn" disabled={blocked}>검색</button></form>
        <div className="market-browse"><div className="market-shelf"><div className="market-cards">{rows.map((l) => <button key={l.id} type="button" disabled={blocked || loading} aria-pressed={selected?.id === l.id} className={`market-work${selected?.id === l.id ? ' selected' : ''}`} onClick={() => chooseListing(l)}><Cover item={l} icon={MARKET_SHOPS[kind].icon} /><span className="market-work-text"><b>{l.title}</b><small>{l.creatorNickname}님의 작품</small><strong>{coins(l.price)}<span> 냥</span></strong></span></button>)}</div>
        {!rows.length && !loading && !loadError && <div className="market-empty"><span aria-hidden="true">{MARKET_SHOPS[kind].icon}</span><h4>{search ? '찾는 작품이 없어요' : '첫 작품을 기다리고 있어요'}</h4><p>{search ? '다른 이름으로 검색해 보세요.' : '내 작품에서 등록하면 이 상점의 진열대에 올라와요.'}</p></div>}
        {next && <button type="button" className="btn" disabled={blocked || loading} onClick={() => act(async () => { const page = await client.listings({ ...(shelf ? { templateId: shelf } : { category }), q: search, cursor: next, size: 20 }); if (mounted.current) { setRows((p) => [...p, ...page.items]); setNext(page.nextCursor); } return { skipReload: true }; }, '')}>더 보기</button>}
        </div><aside className="market-inspect" ref={detailRef} tabIndex={-1} aria-label="선택한 작품 상세">{selected ? <><span className="market-badge">{own ? '내가 만든 작품' : owned ? '✓ 보유한 작품' : selected.status === 'ACTIVE' ? '검수 승인 작품' : '판매 종료'}</span><h3>{selected.title}</h3><p className="market-by">{selected.creatorNickname}님의 작품</p><p>{selected.description || '주민이 직접 만든 외형으로 개성을 더해 보세요.'}</p><p>{templateName(selected.templateId)} · 영구 개인 사용권</p><p className="market-price">{coins(selected.price)}<span> 냥</span></p>
          {own || owned ? <button type="button" className="btn green market-primary" disabled={blocked} onClick={() => setPreview({ id: selected.designVersionId, templateId: selected.templateId, hairStyle: selected.hairStyle, title: selected.title, allowApply: selected.moderationStatus === 'APPROVED' })}>3D 보기 · 작품 적용</button> : <><button type="button" className="btn green market-primary" disabled={blocked || !detail.etag || player.coins < selected.price || selected.status !== 'ACTIVE'} onClick={() => setConfirmBuy(true)}>{selected.status !== 'ACTIVE' ? '판매가 끝났어요' : player.coins < selected.price ? '냥이 모자라요' : `${coins(selected.price)}냥에 구매`}</button><p className="market-fine">외형의 사용권을 구매해요. 적용할 대상은 별도로 보유해야 해요.</p></>}
          <details className="market-report"><summary>이 작품 신고하기</summary><label>신고 사유 <input maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label><button type="button" className="btn" disabled={blocked || reason.trim().length < 2} onClick={() => act(() => client.report(selected.designVersionId, reason.trim()), '신고를 접수했어요.')}>신고 접수</button></details>
        </> : <div className="market-inspect-empty"><span aria-hidden="true">↖</span><h3>어떤 작품이 마음에 드나요?</h3><p>진열대에서 작품을 골라<br />가격과 상세 정보를 확인하세요.</p></div>}</aside></div>
      </>}
      {tab === 'mine' && <>
        <div className="market-create-actions">{onNew && <button type="button" className="btn" disabled={blocked} onClick={onNew}>✎ 새 {kind === 'car' ? '자동차' : kind === 'top' ? '윗옷' : hair ? '헤어' : '의자'} 그림 그리기</button>}<span>그린 작품은 팔지 않고 간직할 수 있어요. 나중에 판매로 올려 보세요.</span></div>
        {hair && <HairMarketUpload client={client} player={player} templates={data.templates} blocked={blocked} act={act} />}
        {!hair && <details className="market-register-box"><summary>＋ 완성된 GLB 작품 등록</summary><form ref={registerRef} className="market-register" onSubmit={(e) => { e.preventDefault(); act(async () => { await client.register({ title: title.trim(), description, templateId, file }); if (mounted.current) { setFile(null); setTitle(''); setDescription(''); setTemplateId(''); registerRef.current?.reset(); } }, '등록하고 검수를 요청했어요. 승인 후 아래에서 판매 가격을 정해 주세요.'); }}>
          <h3>새 {names[category]} 작품 등록</h3><p>완성된 GLB 파일을 등록해요. 생성 중인 자동차는 내 차 만들기에서 먼저 완성해 주세요.</p>
          <label>작품 이름 <input required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>설명 <textarea maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          <label>기능 템플릿 <select required value={templateId} onChange={(e) => setTemplateId(e.target.value)}><option value="">선택해 주세요</option>{data.templates.filter((t) => t.category === category).map((t) => <option key={t.id} value={t.id}>{t.name} · {t.id}</option>)}</select></label>
          <label>GLB 파일 · 최대 10MiB <input type="file" accept=".glb,model/gltf-binary" required onChange={(e) => setFile(e.target.files[0] || null)} /></label>
          <button type="submit" className="btn green" disabled={blocked || !title.trim() || !templateId || !file}>{busy ? '등록 중…' : '등록·검수 요청'}</button>
        </form></details>}
        <h3>내가 등록한 버전</h3>
        {versionRows.map((v) => <article key={v.id} className="market-detail"><b>{v.title} · v{v.versionNo}</b><span>{v.moderationStatus === 'DRAFT' ? '내 소장 · 팔지 않는 작품' : MODERATION_LABELS[v.moderationStatus]} · {templateName(v.templateId)}</span>
          <button type="button" className="btn" disabled={blocked} onClick={() => setPreview({ ...v, allowApply: v.moderationStatus === 'APPROVED' })}>3D 보기</button>
          <UseButton engine={engine} version={v.id} templateId={v.templateId} busy={blocked} act={act} />
          {['DRAFT', 'REJECTED'].includes(v.moderationStatus) && <button type="button" className="btn" disabled={blocked} onClick={() => act(() => client.submit(v.designId, v.id), '검수를 요청했어요. 승인되면 가격을 정해 판매할 수 있어요.')}>{v.moderationStatus === 'DRAFT' ? '판매로 올리기 (검수 요청)' : '검수 요청'}</button>}
          {v.moderationStatus === 'APPROVED' && <><label>판매 가격 (냥) <input aria-label={`${v.title} 판매 가격`} type="number" min="1" max="1000000000" step="1" value={prices[v.id] ?? v.listing?.price ?? 100} onChange={(e) => changePrice(v.id, e.target.value)} /></label>
            <button type="button" className="btn green" disabled={blocked || !Number.isSafeInteger(Number(prices[v.id] ?? v.listing?.price ?? 100)) || Number(prices[v.id] ?? v.listing?.price ?? 100) < 1 || Number(prices[v.id] ?? v.listing?.price ?? 100) > 1000000000} onClick={() => act(async () => { const price = Number(prices[v.id] ?? v.listing?.price ?? 100); if (v.listing) { const latest = await client.detail(v.listing.id); await client.change(v.listing.id, price, latest.etag); } else await client.list(v.id, price); }, '판매 가격을 반영했어요.')}>{v.listing ? '가격 변경' : '판매 시작'}</button></>}
          {v.listing && <button type="button" className="btn" disabled={blocked} onClick={() => act(async () => { const latest = await client.detail(v.listing.id); await client.cancel(v.listing.id, latest.etag); }, '판매를 중단했어요. 기존 사용권은 유지돼요.')}>판매 중단</button>}
        </article>)}
        <h3>내가 산 사용권</h3>{licenses.length ? licenses.map((l) => <article key={l.id} className="market-detail"><b>{l.title}</b><span>{l.usable ? '영구 개인 사용권' : '사용 정지'} · {templateName(l.templateId)}</span><button type="button" className="btn" disabled={!l.usable} onClick={() => setPreview({ id: l.designVersionId, templateId: l.templateId, hairStyle: l.hairStyle, title: l.title, allowApply: true })}>3D 보기·적용</button>{l.usable && <UseButton engine={engine} version={l.designVersionId} templateId={l.templateId} busy={blocked} act={act} />}</article>) : <p>구매한 사용권이 없어요.</p>}
        <h3>보유 대상과 적용 상태</h3>{targets.length ? targets.map((t) => <article key={t.id} className="market-detail"><span>{templateName(t.templateId)} · 대상 {targets.indexOf(t) + 1}</span><span>{t.designVersionId ? t.designUsable ? '외형 적용 중' : '외형 사용 정지' : '기본 외형'}</span>{t.designVersionId && <button type="button" className="btn" disabled={blocked} onClick={() => act(async () => { await client.unapply(t); await refreshAppearance(); }, '외형을 해제했어요.')}>적용 해제</button>}</article>) : <p>보유 대상이 없어요. 관리자가 지급한 대상에 외형을 적용할 수 있어요.</p>}
      </>}
      {confirmBuy && selected && <MarketDialog title="작품 구매 확인" busy={busy} onClose={() => setConfirmBuy(false)}><div className="market-confirm"><span className="market-badge">영구 개인 사용권</span><h3>{selected.title}</h3><dl><div><dt>구매 가격</dt><dd>{coins(selected.price)}냥</dd></div><div><dt>현재 잔액</dt><dd>{coins(player.coins)}냥</dd></div></dl><p>이 작품의 외형을 개인적으로 사용할 수 있어요. {targets.some((t) => t.templateId === selected.templateId) ? '같은 종류의 보유 대상에 적용할 수 있어요.' : '현재 적용할 대상이 없어요. 대상은 구매와 별도로 지급받아야 해요.'}</p><button type="button" className="btn green market-primary" disabled={blocked || player.coins < selected.price} onClick={purchase}>{busy ? '구매 처리 중…' : `${coins(selected.price)}냥 결제하기`}</button></div></MarketDialog>}
      {preview && <MarketDialog title={(preview.title || '작품') + ' · 3D 작품'} busy={busy} onClose={() => setPreview(null)}>{preview.templateId === 'hair-v1'
        ? <DrawnHairPreview art={`${import.meta.env?.VITE_API_BASE || ''}/api/v1/design-versions/${preview.id}/preview`} look={{ ...player.look, hairStyle: preview.hairStyle || player.look.hairStyle }} mode="surface" />
        : <Preview key={preview.id} client={client} version={preview.id} />}<div className="market-apply">
        {!preview.allowApply ? <p>승인된 작품만 적용할 수 있어요.</p> : preview.templateId === 'hair-v1' ? <UseButton engine={engine} version={preview.id} templateId="hair-v1" busy={blocked} act={act} /> : matching.length > 0 ? <><label>적용 대상 <select value={chosenTarget?.id || ''} onChange={(e) => setTargetId(e.target.value)}>{matching.map((t) => <option key={t.id} value={t.id}>{templateName(t.templateId)} · 대상 {matching.indexOf(t) + 1}</option>)}</select></label><button type="button" className="btn green" disabled={blocked || !chosenTarget || !applyVersion || chosenTarget.designVersionId === applyVersion} onClick={() => act(async () => { await client.apply(chosenTarget, applyVersion); await refreshAppearance(); }, '외형을 적용했어요. 자동차는 V로, 의자는 내 집에서, 모자는 캐릭터에서 확인해 주세요.')}>{chosenTarget?.designVersionId === applyVersion ? '✓ 이 외형을 적용 중이에요' : '이 작품 적용하기'}</button></> : <p>사용권은 보유하고 있어요. 같은 종류의 적용 대상을 지급받으면 사용할 수 있어요.</p>}
        {notice && <p className="market-notice" role="status">{notice}</p>}{error && <p className="market-error" role="alert">{error}</p>}</div></MarketDialog>}
      {tab === 'earn' && data.earnings && <><div className="earn-sum"><div><small>팔린 횟수</small><b>{coins(data.earnings.saleCount)}번</b></div><div><small>판매 총액</small><b>{coins(data.earnings.grossCoins)}</b></div><div><small>수수료</small><b>{coins(data.earnings.platformFees)}</b></div><div className="mine"><small>지급된 수익</small><b>{coins(data.earnings.earnedCoins)}</b></div></div><p>판매와 동시에 지갑에 지급돼요. 수수료는 각 거래에 확정된 금액이에요.</p><ul className="earn-list">{data.sales.map((s) => <li key={s.id}><b>{s.title}</b><span>{coins(s.price)}냥 · 수수료 {coins(s.platformFee)}</span><strong>+{coins(s.creatorEarnings)}</strong></li>)}</ul><h3>구매 내역</h3><ul>{data.purchases.map((p) => <li key={p.id}>{p.title} · {coins(p.price)}냥</li>)}</ul></>}
      {admin && <details className="market-detail market-admin" open={adminOpen} onToggle={(e) => setAdminOpen(e.currentTarget.open)}><summary>관리자 도구 · 검수와 신고</summary><label>검수·조치·지급 사유 (2자 이상) <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></label>
        {reviewRows.map((v) => <article key={v.id}><b>{v.title} · {v.templateId}</b><button type="button" className="btn" onClick={() => setPreview({ ...v, allowApply: false })}>파일 확인</button>{['APPROVED', 'REJECTED'].map((status) => <button key={status} type="button" className="btn" disabled={blocked || reason.trim().length < 2 || v.creatorPlayerId === player.id} onClick={() => act(() => client.moderate(v.id, status, reason.trim()), '검수 결과를 저장했어요.')}>{MODERATION_LABELS[status]}</button>)}</article>)}
        {reports.filter((r) => r.status === 'OPEN').map((r) => <article key={r.id}><p>신고: {r.reason}</p><span>{r.designVersionId}</span><button type="button" className="btn" disabled={blocked || reason.trim().length < 2} onClick={() => act(() => client.moderate(r.designVersionId, 'SUSPENDED', reason.trim(), r.id), '신고한 버전을 정지했어요.')}>사용 정지</button></article>)}
        <label>지급할 플레이어 ID <input value={ownerId} onChange={(e) => setOwnerId(e.target.value)} placeholder="플레이어 UUID" /></label><label>대상 템플릿 <select value={adminTemplate} onChange={(e) => setAdminTemplate(e.target.value)}><option value="">선택해 주세요</option>{data.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label><button type="button" className="btn" disabled={blocked || !/^[a-f0-9-]{36}$/i.test(ownerId) || !adminTemplate || reason.trim().length < 2} onClick={() => act(() => client.provision(ownerId, adminTemplate, reason.trim()), '대상을 지급했어요.')}>대상 지급</button>
      </details>}
    </>}
    {data && kind === 'car' && (tab === 'market' || tab === 'mine') && <VehicleMarket client={client} tab={tab} player={player} onWallet={(coins) => engine.marketWallet(coins, player.id)} />}
  </section>;
}
