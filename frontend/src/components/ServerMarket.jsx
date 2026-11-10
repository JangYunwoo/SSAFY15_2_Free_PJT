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
import { i18n, useI18n } from '../i18n.js';

// 분류 · 검수 상태 · 진열대 이름은 번역 키 (api/marketApi.js · game/marketShop.js 의 한국어 표와 같은 뜻)
const names = { VEHICLE: 'marketCategoryVehicle', FURNITURE: 'marketCategoryFurniture', ACCESSORY: 'marketCategoryAccessory' };
const MODERATION = { DRAFT: 'marketModerationDraft', PENDING_REVIEW: 'marketModerationPending', APPROVED: 'marketModerationApproved', REJECTED: 'marketModerationRejected', SUSPENDED: 'marketModerationSuspended' };
const moderationLabel = (status) => (MODERATION[status] ? i18n.t(MODERATION[status]) : MODERATION_LABELS[status]);
const SHOP_NOTES = { car: 'marketShopNoteCar', furniture: 'marketShopNoteFurniture', top: 'marketShopNoteTop', hair: 'marketShopNoteHair' };
const DRAW_KINDS = { car: 'marketKindCar', top: 'marketKindTop', hair: 'marketKindHair' };
const coins = (n) => Number(n || 0).toLocaleString();
const message = marketMessage;
const empty = { templates: [], designs: [], licenses: [], targets: [], sales: [], purchases: [] };

function Cover({ item, icon }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  return <span className="market-cover" aria-hidden="true">{item.hasPreview && !failed
    ? <img src={`${import.meta.env?.VITE_API_BASE || ''}/api/v1/design-versions/${item.designVersionId || item.id}/preview`} alt="" onError={() => setFailed(true)} />
    : <span className="market-cover-icon">{icon}</span>}<span className="market-cover-tag">{t('marketResidentWork')}</span></span>;
}

const USE = { ACCESSORY: ['marketUseTop', 'marketUsingTop'], HAIR: ['marketUseHair', 'marketUsingHair'], VEHICLE: ['marketUseCar', 'marketUsingCar'] };
function UseButton({ engine, version, templateId, busy, act }) {
  const { t } = useI18n();
  if (templateId !== 'top-v1' && templateId !== 'hair-v1' && !templateId?.startsWith('vehicle-')) return null;
  const [label, using] = USE[templateId === 'top-v1' ? 'ACCESSORY' : templateId === 'hair-v1' ? 'HAIR' : 'VEHICLE'];
  const inUse = engine.marketInUse(market.byVersion(version));
  return <button type="button" className="btn" disabled={busy || inUse} onClick={() => act(async () => { const result = await engine.marketUse(version); if (!result?.ok) throw new Error(i18n.t('marketUseUnavailable')); }, i18n.t('marketUsed'))}>{inUse ? t(using) : t(label)}</button>;
}

function Preview({ client, version }) {
  const { t } = useI18n();
  const [url, setUrl] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    let live = true, objectUrl;
    setUrl(null); setError('');
    client.artifact(version).then((blob) => { if (live) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } })
      .catch((e) => { if (live) setError(message(e)); });
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [client, version]);
  if (error) return <p role="alert">{error}</p>;
  return url ? <VehiclePreview url={url} fit="model" height={220} /> : <p role="status">{t('marketLoading3d')}</p>;
}

export default function ServerMarket({ engine, player, kind, tab, onNew }) {
  const { t } = useI18n();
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
  const categoryName = names[category] ? t(names[category]) : category;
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
      if (me.player.id !== player.id) { const error = new Error(i18n.t('marketErrorSessionChanged')); error.code = 'SESSION_CHANGED'; throw error; }
      setData({ ...empty, ...view }); if (listed) { setRows(listed.items); setNext(listed.nextCursor); }
      setAdmin(me.account.role === 'ADMIN'); engine.marketWallet(wallet.coinBalance, player.id);
      if (selectionRun === selection.current && selectedId.current) setDetail(latestDetail);
      setReady(true);
      if (view.targets) engine.refreshMarketAppearance(view.targets).catch(() => { if (mounted.current && run === generation.current) setError(i18n.t('marketRestoreFailed')); });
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
  if (!account?.authenticated) return <p className="shop-empty">{t('marketLoginRequired')}</p>;
  const versionRows = (data?.designs || []).flatMap((d) => d.versions.filter(mineKind).map((v) => ({ ...v, designId: d.id, title: d.title, listing: d.listings?.find((l) => l.designVersionId === v.id && l.status === 'ACTIVE') })));
  const licenses = data?.licenses.filter(mineKind) || [];
  const targets = data?.targets.filter(mineKind) || [];
  const selected = detail?.data;
  const own = selected?.sellerPlayerId === player.id;
  const owned = selected && (bought.has(selected.designVersionId) || data?.licenses.some((l) => l.designVersionId === selected.designVersionId));
  const matching = targets.filter((target) => target.templateId === (preview?.templateId || selected?.templateId));
  const chosenTarget = matching.find((target) => target.id === targetId) || matching[0];
  const applyVersion = preview?.id || (owned || own ? selected?.designVersionId : null);
  const changePrice = (key, value) => setPrices((p) => ({ ...p, [key]: value }));
  const templateName = (id) => data?.templates.find((template) => template.id === id)?.name || t('marketTemplateFallback');
  const blocked = busy || loading || !ready;
  async function refreshAppearance() {
    try { await engine.refreshMarketAppearance(); }
    catch { if (mounted.current) setError(i18n.t('marketApplyDisplayFailed')); }
  }
  const purchase = () => act(async () => {
    try {
      const result = await client.buy(selected.id, detail.etag);
      if (mounted.current) { setBought((old) => new Set([...old, selected.designVersionId])); engine.marketWallet(result.coinBalance, player.id); setConfirmBuy(false); }
      return i18n.t('marketPurchaseDone', { paid: coins(result.paidCoins), creator: coins(result.creatorEarnings), fee: coins(result.platformFee) });
    } catch (e) {
      if (mounted.current) setConfirmBuy(false);
      if ([404, 409, 412].includes(e.status)) { const latest = await client.detail(selected.id).catch(() => null); if (mounted.current) setDetail(latest); await load(); }
      throw e;
    }
  });
  return <section className="server-market" aria-label={t('marketExchangeAria', { name: hair ? t('marketKindHair') : categoryName })}>
    <div className="market-intro"><div><span>{t('marketShopWorks')}</span><h3>{SHOP_NOTES[kind] ? t(SHOP_NOTES[kind]) : MARKET_SHOPS[kind].note}</h3></div><button className="btn" type="button" disabled={blocked || loading} onClick={() => { setError(''); load(); }}>{t('marketRefresh')}</button></div>
    {error && <p className="market-error" role="alert">{error}</p>}
    {notice && <p className="market-notice" role="status">{notice}</p>}
    {loading && <p role="status">{t('marketLoadingHistory')}</p>}
    {loadError && <div className="market-error" role="alert"><p>{loadError}</p><button type="button" className="btn" onClick={load}>{t('marketReconnect')}</button></div>}
    {!data && !loading && <button type="button" className="btn" onClick={load}>{t('marketReconnect')}</button>}
    {data && <>
      {tab === 'market' && <>
        <form className="market-search" onSubmit={(e) => { e.preventDefault(); if (search === query.trim()) load(); else setSearch(query.trim()); }}><label htmlFor="market-search">{t('marketSearchLabel')}</label><input id="market-search" value={query} maxLength={100} placeholder={t('marketSearchPlaceholder')} onChange={(e) => setQuery(e.target.value)} /><button type="submit" className="btn" disabled={blocked}>{t('marketSearch')}</button></form>
        <div className="market-browse"><div className="market-shelf"><div className="market-cards">{rows.map((l) => <button key={l.id} type="button" disabled={blocked || loading} aria-pressed={selected?.id === l.id} className={`market-work${selected?.id === l.id ? ' selected' : ''}`} onClick={() => chooseListing(l)}><Cover item={l} icon={MARKET_SHOPS[kind].icon} /><span className="market-work-text"><b>{l.title}</b><small>{t('marketByNick', { name: l.creatorNickname })}</small><strong>{coins(l.price)}<span> {t('currency')}</span></strong></span></button>)}</div>
        {!rows.length && !loading && !loadError && <div className="market-empty"><span aria-hidden="true">{MARKET_SHOPS[kind].icon}</span><h4>{search ? t('marketSearchNone') : t('marketWaitingFirst')}</h4><p>{search ? t('marketSearchOther') : t('marketRegisterHint')}</p></div>}
        {next && <button type="button" className="btn" disabled={blocked || loading} onClick={() => act(async () => { const page = await client.listings({ ...(shelf ? { templateId: shelf } : { category }), q: search, cursor: next, size: 20 }); if (mounted.current) { setRows((p) => [...p, ...page.items]); setNext(page.nextCursor); } return { skipReload: true }; }, '')}>{t('marketMore')}</button>}
        </div><aside className="market-inspect" ref={detailRef} tabIndex={-1} aria-label={t('marketDetailAria')}>{selected ? <><span className="market-badge">{own ? t('marketMadeTitle') : owned ? t('marketOwnedBadge') : selected.status === 'ACTIVE' ? t('marketApprovedBadge') : t('marketSaleClosed')}</span><h3>{selected.title}</h3><p className="market-by">{t('marketByNick', { name: selected.creatorNickname })}</p><p>{selected.description || t('marketDefaultDescription')}</p><p>{templateName(selected.templateId)} · {t('marketLicense')}</p><p className="market-price">{coins(selected.price)}<span> {t('currency')}</span></p>
          {own || owned ? <button type="button" className="btn green market-primary" disabled={blocked} onClick={() => setPreview({ id: selected.designVersionId, templateId: selected.templateId, hairStyle: selected.hairStyle, title: selected.title, allowApply: selected.moderationStatus === 'APPROVED' })}>{t('marketViewApply')}</button> : <><button type="button" className="btn green market-primary" disabled={blocked || !detail.etag || player.coins < selected.price || selected.status !== 'ACTIVE'} onClick={() => setConfirmBuy(true)}>{selected.status !== 'ACTIVE' ? t('marketSaleEnded') : player.coins < selected.price ? t('shopShort') : t('marketBuyAt', { price: coins(selected.price) })}</button><p className="market-fine">{t('marketLicenseNote')}</p></>}
          <details className="market-report"><summary>{t('marketReportTitle')}</summary><label>{t('marketReportReason')} <input maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label><button type="button" className="btn" disabled={blocked || reason.trim().length < 2} onClick={() => act(() => client.report(selected.designVersionId, reason.trim()), i18n.t('marketReported'))}>{t('marketReportSubmit')}</button></details>
        </> : <div className="market-inspect-empty"><span aria-hidden="true">↖</span><h3>{t('marketPickPrompt')}</h3><p>{t('marketPickHint1')}<br />{t('marketPickHint2')}</p></div>}</aside></div>
      </>}
      {tab === 'mine' && <>
        <div className="market-create-actions">{onNew && <button type="button" className="btn" disabled={blocked} onClick={onNew}>{t('marketDrawNewPicture', { kind: t(DRAW_KINDS[kind] || 'marketKindChair') })}</button>}<span>{t('marketKeepHint')}</span></div>
        {hair && <HairMarketUpload client={client} player={player} templates={data.templates} blocked={blocked} act={act} />}
        {!hair && <details className="market-register-box"><summary>{t('marketRegisterGlb')}</summary><form ref={registerRef} className="market-register" onSubmit={(e) => { e.preventDefault(); act(async () => { await client.register({ title: title.trim(), description, templateId, file }); if (mounted.current) { setFile(null); setTitle(''); setDescription(''); setTemplateId(''); registerRef.current?.reset(); } }, i18n.t('marketRegistered')); }}>
          <h3>{t('marketRegisterTitle', { name: categoryName })}</h3><p>{t('marketRegisterDesc')}</p>
          <label>{t('marketFieldTitle')} <input required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>{t('marketFieldDescription')} <textarea maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          <label>{t('marketFieldTemplate')} <select required value={templateId} onChange={(e) => setTemplateId(e.target.value)}><option value="">{t('marketChoose')}</option>{data.templates.filter((template) => template.category === category).map((template) => <option key={template.id} value={template.id}>{template.name} · {template.id}</option>)}</select></label>
          <label>{t('marketFieldFile')} <input type="file" accept=".glb,model/gltf-binary" required onChange={(e) => setFile(e.target.files[0] || null)} /></label>
          <button type="submit" className="btn green" disabled={blocked || !title.trim() || !templateId || !file}>{busy ? t('marketRegistering') : t('marketRegisterSubmit')}</button>
        </form></details>}
        <h3>{t('marketMyVersions')}</h3>
        {versionRows.map((v) => <article key={v.id} className="market-detail"><b>{v.title} · v{v.versionNo}</b><span>{v.moderationStatus === 'DRAFT' ? t('marketKeptShort') : moderationLabel(v.moderationStatus)} · {templateName(v.templateId)}</span>
          <button type="button" className="btn" disabled={blocked} onClick={() => setPreview({ ...v, allowApply: v.moderationStatus === 'APPROVED' })}>{t('marketView3d')}</button>
          <UseButton engine={engine} version={v.id} templateId={v.templateId} busy={blocked} act={act} />
          {['DRAFT', 'REJECTED'].includes(v.moderationStatus) && <button type="button" className="btn" disabled={blocked} onClick={() => act(() => client.submit(v.designId, v.id), i18n.t('marketReviewRequested'))}>{v.moderationStatus === 'DRAFT' ? t('marketListRequestReview') : t('marketRequestReview')}</button>}
          {v.moderationStatus === 'APPROVED' && <><label>{t('marketPriceAria')} <input aria-label={t('marketPriceFor', { title: v.title })} type="number" min="1" max="1000000000" step="1" value={prices[v.id] ?? v.listing?.price ?? 100} onChange={(e) => changePrice(v.id, e.target.value)} /></label>
            <button type="button" className="btn green" disabled={blocked || !Number.isSafeInteger(Number(prices[v.id] ?? v.listing?.price ?? 100)) || Number(prices[v.id] ?? v.listing?.price ?? 100) < 1 || Number(prices[v.id] ?? v.listing?.price ?? 100) > 1000000000} onClick={() => act(async () => { const price = Number(prices[v.id] ?? v.listing?.price ?? 100); if (v.listing) { const latest = await client.detail(v.listing.id); await client.change(v.listing.id, price, latest.etag); } else await client.list(v.id, price); }, i18n.t('marketPriceSaved'))}>{v.listing ? t('marketChangePrice') : t('marketStartSale')}</button></>}
          {v.listing && <button type="button" className="btn" disabled={blocked} onClick={() => act(async () => { const latest = await client.detail(v.listing.id); await client.cancel(v.listing.id, latest.etag); }, i18n.t('marketSaleStopped'))}>{t('marketStopSale')}</button>}
        </article>)}
        <h3>{t('marketMyLicenses')}</h3>{licenses.length ? licenses.map((l) => <article key={l.id} className="market-detail"><b>{l.title}</b><span>{l.usable ? t('marketLicense') : t('marketModerationSuspended')} · {templateName(l.templateId)}</span><button type="button" className="btn" disabled={!l.usable} onClick={() => setPreview({ id: l.designVersionId, templateId: l.templateId, hairStyle: l.hairStyle, title: l.title, allowApply: true })}>{t('marketViewApplyShort')}</button>{l.usable && <UseButton engine={engine} version={l.designVersionId} templateId={l.templateId} busy={blocked} act={act} />}</article>) : <p>{t('marketNoLicenses')}</p>}
        <h3>{t('marketTargetsTitle')}</h3>{targets.length ? targets.map((target) => <article key={target.id} className="market-detail"><span>{t('marketTargetLabel', { template: templateName(target.templateId), number: targets.indexOf(target) + 1 })}</span><span>{target.designVersionId ? target.designUsable ? t('marketApplied') : t('marketAppliedSuspended') : t('marketDefaultAppearance')}</span>{target.designVersionId && <button type="button" className="btn" disabled={blocked} onClick={() => act(async () => { await client.unapply(target); await refreshAppearance(); }, i18n.t('marketUnapplied'))}>{t('marketUnapply')}</button>}</article>) : <p>{t('marketNoTargets')}</p>}
      </>}
      {confirmBuy && selected && <MarketDialog title={t('marketConfirmTitle')} busy={busy} onClose={() => setConfirmBuy(false)}><div className="market-confirm"><span className="market-badge">{t('marketLicense')}</span><h3>{selected.title}</h3><dl><div><dt>{t('marketPrice')}</dt><dd>{t('shopNyang', { amount: coins(selected.price) })}</dd></div><div><dt>{t('marketBalance')}</dt><dd>{t('shopNyang', { amount: coins(player.coins) })}</dd></div></dl><p>{t('marketConfirmUse')} {targets.some((target) => target.templateId === selected.templateId) ? t('marketConfirmTargetYes') : t('marketConfirmTargetNo')}</p><button type="button" className="btn green market-primary" disabled={blocked || player.coins < selected.price} onClick={purchase}>{busy ? t('marketPurchasing') : t('marketPayAmount', { amount: coins(selected.price) })}</button></div></MarketDialog>}
      {preview && <MarketDialog title={`${preview.title || t('marketWork')} · ${t('marketWork3d')}`} busy={busy} onClose={() => setPreview(null)}>{preview.templateId === 'hair-v1'
        ? <DrawnHairPreview art={`${import.meta.env?.VITE_API_BASE || ''}/api/v1/design-versions/${preview.id}/preview`} look={{ ...player.look, hairStyle: preview.hairStyle || player.look.hairStyle }} mode="surface" />
        : <Preview key={preview.id} client={client} version={preview.id} />}<div className="market-apply">
        {!preview.allowApply ? <p>{t('marketApprovedOnly')}</p> : preview.templateId === 'hair-v1' ? <UseButton engine={engine} version={preview.id} templateId="hair-v1" busy={blocked} act={act} /> : matching.length > 0 ? <><label>{t('marketApplyTarget')} <select value={chosenTarget?.id || ''} onChange={(e) => setTargetId(e.target.value)}>{matching.map((target) => <option key={target.id} value={target.id}>{t('marketTargetLabel', { template: templateName(target.templateId), number: matching.indexOf(target) + 1 })}</option>)}</select></label><button type="button" className="btn green" disabled={blocked || !chosenTarget || !applyVersion || chosenTarget.designVersionId === applyVersion} onClick={() => act(async () => { await client.apply(chosenTarget, applyVersion); await refreshAppearance(); }, i18n.t('marketAppliedDone'))}>{chosenTarget?.designVersionId === applyVersion ? t('marketApplyingThis') : t('marketApplyThis')}</button></> : <p>{t('marketLicenseNoTarget')}</p>}
        {notice && <p className="market-notice" role="status">{notice}</p>}{error && <p className="market-error" role="alert">{error}</p>}</div></MarketDialog>}
      {tab === 'earn' && data.earnings && <><div className="earn-sum"><div><small>{t('marketSalesCount')}</small><b>{t('marketTimes', { count: coins(data.earnings.saleCount) })}</b></div><div><small>{t('marketGrossTotal')}</small><b>{coins(data.earnings.grossCoins)}</b></div><div><small>{t('marketFee')}</small><b>{coins(data.earnings.platformFees)}</b></div><div className="mine"><small>{t('marketPaidEarnings')}</small><b>{coins(data.earnings.earnedCoins)}</b></div></div><p>{t('marketEarnPaidNote')}</p><ul className="earn-list">{data.sales.map((s) => <li key={s.id}><b>{s.title}</b><span>{t('marketSaleLine', { price: coins(s.price), fee: coins(s.platformFee) })}</span><strong>+{coins(s.creatorEarnings)}</strong></li>)}</ul><h3>{t('marketPurchases')}</h3><ul>{data.purchases.map((p) => <li key={p.id}>{p.title} · {t('shopNyang', { amount: coins(p.price) })}</li>)}</ul></>}
      {admin && <details className="market-detail market-admin" open={adminOpen} onToggle={(e) => setAdminOpen(e.currentTarget.open)}><summary>{t('marketAdminTitle')}</summary><label>{t('marketAdminReason')} <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></label>
        {reviewRows.map((v) => <article key={v.id}><b>{v.title} · {v.templateId}</b><button type="button" className="btn" onClick={() => setPreview({ ...v, allowApply: false })}>{t('marketAdminCheckFile')}</button>{['APPROVED', 'REJECTED'].map((status) => <button key={status} type="button" className="btn" disabled={blocked || reason.trim().length < 2 || v.creatorPlayerId === player.id} onClick={() => act(() => client.moderate(v.id, status, reason.trim()), i18n.t('marketAdminModerated'))}>{moderationLabel(status)}</button>)}</article>)}
        {reports.filter((r) => r.status === 'OPEN').map((r) => <article key={r.id}><p>{t('marketAdminReport', { reason: r.reason })}</p><span>{r.designVersionId}</span><button type="button" className="btn" disabled={blocked || reason.trim().length < 2} onClick={() => act(() => client.moderate(r.designVersionId, 'SUSPENDED', reason.trim(), r.id), i18n.t('marketAdminSuspended'))}>{t('marketModerationSuspended')}</button></article>)}
        <label>{t('marketAdminOwner')} <input value={ownerId} onChange={(e) => setOwnerId(e.target.value)} placeholder={t('marketAdminOwnerPlaceholder')} /></label><label>{t('marketAdminTemplate')} <select value={adminTemplate} onChange={(e) => setAdminTemplate(e.target.value)}><option value="">{t('marketChoose')}</option>{data.templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label><button type="button" className="btn" disabled={blocked || !/^[a-f0-9-]{36}$/i.test(ownerId) || !adminTemplate || reason.trim().length < 2} onClick={() => act(() => client.provision(ownerId, adminTemplate, reason.trim()), i18n.t('marketAdminProvisioned'))}>{t('marketAdminProvision')}</button>
      </details>}
    </>}
    {data && kind === 'car' && (tab === 'market' || tab === 'mine') && <VehicleMarket client={client} tab={tab} player={player} onWallet={(coins) => engine.marketWallet(coins, player.id)} />}
  </section>;
}
