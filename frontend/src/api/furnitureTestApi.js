async function request(path, input, signal) {
  let response;
  try {
    response = await fetch(`/furniture-test${path}`, {
      method: input ? 'POST' : 'GET',
      headers: input ? { 'Content-Type': 'application/json' } : undefined,
      body: input ? JSON.stringify(input) : undefined,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    if (error.name === 'TimeoutError') throw new Error('가구 테스트 서버 응답이 늦어요. 연결을 확인하고 다시 시도해 주세요.');
    throw new Error('가구 테스트 서버에 연결할 수 없어요. 테스트 서버를 먼저 실행해 주세요.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.message || '가구 테스트 서버를 실행해 주세요.');
  return result;
}
export const furnitureTestApi = {
  create: (input, signal) => request('/jobs', input, signal),
  get: (id, signal) => request(`/jobs/${encodeURIComponent(id)}`, null, signal),
};
