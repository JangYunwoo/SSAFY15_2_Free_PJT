import { call, newKey } from './v1.js';

// This contract is intentionally separate from the vehicle-only generation API.
// Enable only after the design worker and server endpoints are available.
let provider = null;
export function setDesignProvider(next) { provider = next; }
export function designConnected() { return provider !== null; }
export function httpDesignProvider() {
  return {
    create: (input, key) => call('POST', '/design-jobs', input, key),
    get: (jobId) => call('GET', `/design-jobs/${encodeURIComponent(jobId)}`),
    apply: (jobId, key) => call('POST', `/me/designs/${encodeURIComponent(jobId)}/apply`, undefined, key),
  };
}
if (import.meta.env?.VITE_DESIGN_API_ENABLED === 'true') provider = httpDesignProvider();
function connected() {
  if (!provider) throw new Error('그림은 보관할 수 있어요. 생성 서비스 연결 후 3D 생성과 게임 적용을 사용할 수 있어요.');
  return provider;
}
export const designApi = {
  create: (input, key = newKey()) => connected().create(input, key),
  get: (jobId) => connected().get(jobId),
  apply: (jobId, key = newKey()) => connected().apply(jobId, key),
};
