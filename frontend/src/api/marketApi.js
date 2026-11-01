import { call, sessionVersion, V1Error } from './v1.js';
import { PendingActions } from '../game/questActions.js';
import { sha256Hex } from '../lib/secureCrypto.js';

export const MARKET_CATEGORIES = { car: 'VEHICLE', furniture: 'FURNITURE', top: 'ACCESSORY', hair: 'CHARACTER' };
export const MODERATION_LABELS = { DRAFT: '초안', PENDING_REVIEW: '검수 중', APPROVED: '승인', REJECTED: '반려', SUSPENDED: '사용 정지' };
const id = encodeURIComponent;
export const artifactPath = (version) => `/design-versions/${id(version)}/artifact`;

// 계정 전환 이후에는 이어지는 등록 단계나 늦은 잔액 응답을 새 계정에 적용하지 않는다.
export class MarketSession {
  constructor(playerId, mayWrite = () => true) { this.owner = playerId; this.epoch = sessionVersion(); this.mayWrite = mayWrite; this.pending = new PendingActions(`market:${playerId}`); }
  assertCurrent() {
    if (this.epoch !== sessionVersion()) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요. 다시 열어 주세요.');
  }
  async read(path, options) {
    this.assertCurrent(); const result = await call('GET', path, null, null, 15000, { ...options, headers: { ...options?.headers, 'X-Player-ID': this.owner } }); this.assertCurrent(); return result;
  }
  async write(method, path, body, action, headers, keep = false) {
    this.assertCurrent();
    if (!this.mayWrite()) throw new V1Error(403, 'SHOP_REQUIRED', '해당 상점 안에서 거래해 주세요.');
    const identity = `${method}:${path}:${action}`;
    try {
      const result = await call(method, path, body, this.pending.key(identity), 30000, { headers: { ...headers, 'X-Player-ID': this.owner }, beforeSend: () => {
        this.assertCurrent(); if (!this.mayWrite()) throw new V1Error(403, 'SHOP_REQUIRED', '해당 상점 안에서 거래해 주세요.');
      } });
      this.assertCurrent(); if (!keep) this.pending.done(identity); return result;
    } catch (e) {
      if (e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status)) this.pending.done(identity);
      throw e;
    }
  }
  async all(path) {
    const result = [], seen = new Set(); let cursor;
    do {
      const page = await this.read(`${path}${path.includes('?') ? '&' : '?'}size=100${cursor ? `&cursor=${id(cursor)}` : ''}`);
      result.push(...page.items); cursor = page.nextCursor;
      if (cursor && seen.has(cursor)) throw new Error('목록을 이어서 읽지 못했어요. 다시 열어 주세요.');
      if (cursor) seen.add(cursor);
    } while (cursor);
    return result;
  }
  templates = () => this.read('/design-templates');
  designs = () => this.all('/me/designs');
  licenses = () => this.all('/me/licenses');
  targets = () => this.all('/me/design-targets');
  earnings = () => this.read('/me/market/earnings');
  sales = () => this.all('/me/market/sales');
  purchases = () => this.all('/me/market/purchases');
  queue = () => this.all('/admin/design-versions');
  reports = () => this.all('/admin/content-reports');
  wallet = () => this.read('/me/wallet');
  artifact = (version) => this.read(artifactPath(version), { responseType: 'blob' });
  listings = (filters = {}) => this.read('/market/listings?' + new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v != null)));
  detail = (listing) => this.read(`/market/listings/${id(listing)}`, { withHeaders: true });
  buy = (listing, etag) => this.write('POST', `/market/listings/${id(listing)}/purchase`, null, etag, { 'If-Match': etag });
  list = (version, price) => this.write('POST', '/market/listings', { designVersionId: version, price }, `${version}:${price}`);
  change = (listing, price, etag) => this.write('PATCH', `/market/listings/${id(listing)}`, { price }, `${price}:${etag}`, { 'If-Match': etag });
  cancel = (listing, etag) => this.write('DELETE', `/market/listings/${id(listing)}`, null, etag, { 'If-Match': etag });
  submit = (design, version) => this.write('POST', `/designs/${id(design)}/submit?versionId=${id(version)}`, null, version);
  apply = (target, version) => this.write('PUT', `/me/design-applications/${target.category}/${id(target.id)}`, { designVersionId: version }, version);
  unapply = (target) => this.write('DELETE', `/me/design-applications/${target.category}/${id(target.id)}`, null, target.designVersionId);
  report = (version, reason) => this.write('POST', '/reports', { designVersionId: version, reason }, JSON.stringify([version, reason]));
  moderate = (version, status, reason, reportId) => this.write('POST', `/admin/design-versions/${id(version)}/moderation`, { status, reason, ...(reportId ? { reportId } : {}) }, JSON.stringify([status, reason, reportId]));
  provision = (player, template, reason) => this.write('POST', `/admin/players/${id(player)}/design-targets`, { templateId: template, reason }, template);
  // submit=false 면 초안 · 버전까지만 (내가 갖기: 검수에 내지 않음) → 버전 + designId
  // hairStyle: 헤어(hair-v1) 그림이 맞춰진 머리 모양
  async register({ title, description = '', templateId, file, preview, hairStyle }, { submit = true } = {}) {
    if (!file || file.size === 0 || file.size > 10485760) throw new Error('10MiB 이하의 GLB 파일을 골라 주세요.');
    const bytes = await file.arrayBuffer(); this.assertCurrent();
    const digest = await sha256Hex(bytes);
    const previewDigest = preview ? await sha256Hex(await preview.arrayBuffer()) : null;
    this.assertCurrent();
    const group = JSON.stringify([title, description, templateId, digest, previewDigest, ...(hairStyle ? [hairStyle] : [])]);
    // 전체 과정이 끝날 때까지 성공한 단계의 키도 보존한다. 업로드/제출 실패 후 재시도 시 초안을 중복 생성하지 않는다.
    const design = await this.write('POST', '/designs', { title, description }, group, null, true);
    const form = new FormData(); form.append('templateId', templateId); form.append('file', file, file.name || 'design.glb');
    if (preview) form.append('preview', preview, 'preview.png');
    if (hairStyle) form.append('hairStyle', hairStyle);
    const uploadPath = `/designs/${id(design.id)}/versions`;
    const version = await this.write('POST', uploadPath, form, group, null, true);
    if (!submit) {
      for (const [method, path] of [['POST', '/designs'], ['POST', uploadPath]]) this.pending.done(`${method}:${path}:${group}`);
      return { ...version, designId: design.id };
    }
    const submitPath = `/designs/${id(design.id)}/submit?versionId=${id(version.id)}`;
    const result = await this.write('POST', submitPath, null, group, null, true);
    for (const [method, path] of [['POST', '/designs'], ['POST', uploadPath], ['POST', submitPath]]) this.pending.done(`${method}:${path}:${group}`);
    return result;
  }
}

// main의 그림 제작 화면도 같은 세션·재시도 계약을 사용한다. 소유자는 호출 시점에 명시한다.
const forPlayer = (owner, mayWrite) => {
  if (!owner?.startsWith('p') || owner.length < 2) throw new V1Error(0, 'SESSION_CHANGED', '로그인한 주민으로 다시 열어 주세요.');
  return new MarketSession(owner.slice(1), mayWrite);
};
export const marketApi = {
  templates: (owner) => forPlayer(owner).templates(),
  register: (input, owner, options, mayWrite) => forPlayer(owner, mayWrite).register(input, options),
  submit: (design, version, owner, mayWrite) => forPlayer(owner, mayWrite).submit(design, version),
  myDesigns: (owner) => forPlayer(owner).designs(),
  listings: (owner) => forPlayer(owner).all('/market/listings'),
  licenses: (owner) => forPlayer(owner).licenses(),
  sales: (owner) => forPlayer(owner).sales(),
  earnings: (owner) => forPlayer(owner).earnings(),
  list: (version, price, owner, mayWrite) => forPlayer(owner, mayWrite).list(version, price),
  cancel: (listing, version, owner, mayWrite) => forPlayer(owner, mayWrite).cancel(listing, `"${version}"`),
  buy: (listing, version, owner, mayWrite) => forPlayer(owner, mayWrite).buy(listing, `"${version}"`),
  previewUrl: (version) => `${import.meta.env?.VITE_API_BASE || ''}/api/v1/design-versions/${id(version)}/preview`,
};
