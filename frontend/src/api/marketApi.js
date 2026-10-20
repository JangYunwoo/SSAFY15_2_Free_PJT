// ============================================================
//  MVP 4 창작 거래소 API — backend/docs/CREATION_MARKET.md
//  디자인 초안 → GLB 버전 올리기(+그림 미리보기) → 검수 제출 → (승인되면) 판매 글 → 구매 · 판매 중단
//  거래소 쓰기 요청에는 CSRF 토큰 · Idempotency-Key 가 필요하고, 구매·판매 중단은 If-Match(판매 글 버전)도 보냄
//  조회도 모두 로그인이 필요함
// ============================================================
import { call, newKey, sessionEpoch } from './v1.js';

const BASE = `${import.meta.env?.VITE_API_BASE || ''}/api/v1`;
const PAGE = 100; // 서버 최대 페이지 크기
const MAX_PAGES = 10;

// CSRF 토큰은 세션에 묶임 → 로그인 상태가 바뀌면 다시 받음
let csrf = null;
async function token(fresh = false) {
  if (fresh || !csrf || csrf.epoch !== sessionEpoch()) {
    const t = await call('GET', '/auth/csrf');
    csrf = { epoch: sessionEpoch(), header: { [t.headerName]: t.token } };
  }
  return csrf.header;
}
// 쓰기 요청: 토큰이 낡아 403 이면 한 번만 새 토큰으로 다시 보냄 (같은 요청 키라 두 번 처리되지 않음)
async function write(method, path, body, extra = {}, timeout = 5000) {
  const key = newKey();
  try { return await call(method, path, body, key, timeout, { ...(await token()), ...extra }); }
  catch (e) {
    if (e.status !== 403) throw e;
    return call(method, path, body, key, timeout, { ...(await token(true)), ...extra });
  }
}
// 커서 페이지를 끝까지 (로컬 개발 규모라 몇 쪽이면 끝남)
async function all(path) {
  const items = [];
  let cursor = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const r = await call('GET', `${path}${path.includes('?') ? '&' : '?'}size=${PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    items.push(...(r?.items || []));
    if (!r?.nextCursor) break;
    cursor = r.nextCursor;
  }
  return items;
}
const ifMatch = (listingVersion) => ({ 'If-Match': `"${listingVersion}"` });

export const marketApi = {
  // GET /design-templates → [{ id, category, slot, name, rules: { bounds: [x, y, z], … } }]
  templates: () => call('GET', '/design-templates'),
  // POST /designs { title, description } → 201 디자인
  createDesign: (title) => write('POST', '/designs', { title, description: '' }),
  // POST /designs/{id}/versions (multipart: templateId · file(GLB) · preview(PNG)) → 201 버전 { id, moderationStatus: 'DRAFT' }
  uploadVersion(designId, templateId, glb, preview) {
    const form = new FormData();
    form.append('templateId', templateId);
    form.append('file', new Blob([glb], { type: 'model/gltf-binary' }), 'design.glb');
    if (preview) form.append('preview', preview, 'preview.png');
    return write('POST', `/designs/${designId}/versions`, form, {}, 20000);
  },
  // POST /designs/{id}/submit?versionId= → 버전 { moderationStatus: 'PENDING_REVIEW' }
  submit: (designId, versionId) => write('POST', `/designs/${designId}/submit?versionId=${versionId}`),
  // GET /me/designs → 내 디자인 + 버전들 (검수 상태)
  myDesigns: () => all('/me/designs'),
  // GET /market/listings → 판매 중인 글 { id, designVersionId, sellerPlayerId, price, listingVersion, title, creatorNickname, templateId, soldCount, createdAt }
  listings: () => all('/market/listings'),
  // POST /market/listings { designVersionId, price } → 201 판매 글
  list: (designVersionId, price) => write('POST', '/market/listings', { designVersionId, price }),
  // DELETE /market/listings/{id} + If-Match → 판매 중단
  cancel: (listingId, listingVersion) => write('DELETE', `/market/listings/${listingId}`, null, ifMatch(listingVersion)),
  // POST /market/listings/{id}/purchase + If-Match → 201 { paidCoins, creatorEarnings, platformFee, coinBalance, … }
  buy: (listingId, listingVersion) => write('POST', `/market/listings/${listingId}/purchase`, null, ifMatch(listingVersion)),
  // GET /me/licenses → 내가 산 디자인 버전 (사용권)
  licenses: () => all('/me/licenses'),
  // GET /me/market/sales → 내 작품이 팔린 기록 { title, templateId, buyerNickname, price, creatorEarnings, createdAt }
  sales: () => all('/me/market/sales'),
  // GET /me/market/earnings → { saleCount, grossCoins, earnedCoins, platformFees }
  earnings: () => call('GET', '/me/market/earnings'),
  // 그림 미리보기 (판매 중이면 누구나, 아니면 제작자·사용권 보유자)
  previewUrl: (versionId) => `${BASE}/design-versions/${versionId}/preview`,
};
