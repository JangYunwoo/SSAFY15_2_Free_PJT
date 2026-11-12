// ============================================================
//  섬 WebSocket 압축(permessage-deflate) 선택 — AGENT_WS_DEFLATE
//
//  왜: 2026-11-11 운영 CPU 프로파일(시민 100명)에서 실행기 메인 스레드의 30.5%가 섬 메시지 압축 풀기(zlib)였다.
//      Node 내장 WebSocket(undici)은 압축을 항상 요청하고, 끄는 옵션이 없다.
//  어떻게: 섬 연결 하나에만 쓰는 dispatcher(WebSocket 생성 옵션 `dispatcher`)를 넘긴다. 이 dispatcher 는
//      Node 공개 API(node:http · node:https)로 같은 upgrade 요청을 보내되 `Sec-WebSocket-Extensions` 헤더만 뺀다.
//      전역 fetch · 전역 dispatcher · 다른 연결은 그대로다. undici 내부 이름(Symbol.for(...))은 쓰지 않는다.
//  설정: AGENT_WS_DEFLATE
//      미설정 · on · true · 1 → 지금과 같음 (압축 요청)
//      off · false · 0        → 섬 연결에서 압축 요청을 뺌
//      그 밖의 값             → on 으로 둠 (실행기 시작 때 한 번 알림)
//  지원: Node 22 의 undici 6.x (운영 Node 22.23.4 · undici 6.29.1 에서 실제 연결로 확인).
//      다른 undici 판(예: Node 24 의 undici 7)이면 off 라도 기본 연결(압축)로 돌아가고 한 번 알린다.
//  되돌리기: 환경변수를 지우거나 on 으로 (실행기 재시작 필요).
// ============================================================
import http from 'node:http';
import https from 'node:https';

const EXTENSIONS = 'sec-websocket-extensions';
const ON = new Set(['', 'on', 'true', '1']);
const OFF = new Set(['off', 'false', '0']);
export const SUPPORTED_UNDICI_MAJORS = Object.freeze([6]);
// undici 기본값과 같게: 연결(TCP · TLS)까지 10초, 연결 뒤 upgrade 응답까지 300초 (headersTimeout)
const CONNECT_TIMEOUT_MS = 10_000;
const HEADERS_TIMEOUT_MS = 300_000;

/** 환경변수 값 → { mode: 'on'|'off', valid } (잘못된 값은 기본 on) */
export function parseWsDeflate(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (ON.has(value)) return { mode: 'on', valid: true };
  if (OFF.has(value)) return { mode: 'off', valid: true };
  return { mode: 'on', valid: false };
}

/** 이 Node 의 undici 가 연결별 dispatcher 를 검증한 판인가 */
export function undiciSupport(versions = process.versions) {
  const version = versions?.undici ?? null;
  const major = Number.parseInt(String(version ?? ''), 10);
  if (typeof globalThis.WebSocket !== 'function') return { ok: false, version, reason: 'WebSocket 없음' };
  if (!SUPPORTED_UNDICI_MAJORS.includes(major)) return { ok: false, version, reason: `undici ${version ?? '?'} 미검증` };
  return { ok: true, version, reason: null };
}

/** 헤더(객체 또는 [이름, 값, …] 배열)에서 압축 요청만 뺀 새 값. 입력은 바꾸지 않는다 */
export function withoutDeflateOffer(headers) {
  if (headers == null) return headers;
  if (Array.isArray(headers)) {
    const out = [];
    for (let i = 0; i < headers.length; i += 2) {
      if (String(headers[i]).toLowerCase() !== EXTENSIONS) out.push(headers[i], headers[i + 1]);
    }
    return out;
  }
  const out = {};
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() !== EXTENSIONS) out[name] = value;
  }
  return out;
}

function headerObject(headers) {
  if (!Array.isArray(headers)) return { ...(headers ?? {}) };
  const out = {};
  for (let i = 0; i < headers.length; i += 2) {
    const name = String(headers[i]);
    out[name] = name in out ? [].concat(out[name], headers[i + 1]) : headers[i + 1];
  }
  return out;
}

const defaultRequest = (url, options) => (url.protocol === 'https:' ? https : http).request(url, options);

/**
 * 섬 연결 하나에만 쓰는 dispatcher. undici fetch 가 WebSocket upgrade 를 맡기는 계약(dispatch(opts, handler) ·
 * handler.onConnect / onUpgrade / onError)만 구현한다. TLS 검증 · 쿠키 · subprotocol 등 다른 헤더는 그대로 보낸다.
 */
export function createNoDeflateDispatcher({ request = defaultRequest, connectTimeoutMs = CONNECT_TIMEOUT_MS, headersTimeoutMs = HEADERS_TIMEOUT_MS } = {}) {
  return {
    dispatch(opts, handler) {
      let settled = false;
      let req = null;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        req?.destroy();
        handler.onError(error);
      };
      if (opts?.upgrade !== 'websocket') {
        fail(new Error('섬 WebSocket 전용 dispatcher: upgrade 요청만 보냅니다'));
        return false;
      }
      handler.onConnect?.((reason) => fail(reason ?? new Error('aborted')));
      if (settled) return true;
      let url;
      try {
        url = new URL(opts.path, opts.origin);
      } catch (error) {
        fail(error);
        return true;
      }
      const headers = headerObject(withoutDeflateOffer(opts.headers));
      headers.connection = 'upgrade'; // undici 와 같은 값
      headers.upgrade = 'websocket';
      req = request(url, { method: opts.method ?? 'GET', headers, agent: false });
      let phase = 'connect';
      req.setTimeout(connectTimeoutMs);
      req.once('socket', (socket) => {
        const connected = () => {
          if (settled) return;
          phase = 'headers';
          req.setTimeout(headersTimeoutMs);
        };
        if (socket.connecting) socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', connected);
        else connected();
      });
      req.once('upgrade', (res, socket, head) => {
        if (settled) { socket.destroy(); return; }
        settled = true;
        req.setTimeout(0);
        socket.setTimeout(0);
        socket.setNoDelay(true);
        socket.setKeepAlive(true, 60_000);
        if (head?.length) socket.unshift(head);
        const raw = [];
        for (let i = 0; i < res.rawHeaders.length; i += 2) {
          raw.push(Buffer.from(res.rawHeaders[i], 'latin1'), Buffer.from(res.rawHeaders[i + 1], 'latin1'));
        }
        handler.onUpgrade(res.statusCode, raw, socket);
      });
      // upgrade 대신 보통 응답(401 · 403 · 5xx …): 기본 연결과 같이 실패로 끝낸다 (undici 도 'bad upgrade' 오류)
      req.once('response', (res) => { res.resume(); fail(new Error(`WebSocket upgrade 응답 ${res.statusCode}`)); });
      req.once('timeout', () => fail(new Error(phase === 'connect' ? 'WebSocket 연결 시간 초과' : 'WebSocket upgrade 응답 시간 초과')));
      req.on('error', (error) => fail(error));
      req.end();
      return true;
    },
    close() { return Promise.resolve(); },
    destroy() { return Promise.resolve(); },
  };
}

/**
 * 실행기 설정을 한 번 정한다. off 이고 지원되면 연결마다 새 dispatcher 를 만든다(재접속도 같은 설정).
 * notice 는 시작 때 한 번 남길 문장 (쿠키 · 계정 · 메시지 내용 없음).
 */
export function islandSocketConfig({ env = process.env, versions = process.versions, makeDispatcher = createNoDeflateDispatcher } = {}) {
  const parsed = parseWsDeflate(env.AGENT_WS_DEFLATE);
  const support = parsed.mode === 'off' ? undiciSupport(versions) : { ok: true, version: versions?.undici ?? null, reason: null };
  const applied = parsed.mode === 'off' && support.ok;
  let notice;
  if (!parsed.valid) notice = `섬 WebSocket 압축: AGENT_WS_DEFLATE 값을 알 수 없어 on (압축 요청)`;
  else if (parsed.mode === 'on') notice = '섬 WebSocket 압축: on (압축 요청, 기본)';
  else if (applied) notice = `섬 WebSocket 압축: off 적용 (압축 요청 안 함, undici ${support.version})`;
  else notice = `섬 WebSocket 압축: off 미적용 — ${support.reason} → 기본 연결(압축 요청)`;
  let mismatchNoted = false;
  return {
    requested: parsed.mode,
    valid: parsed.valid,
    applied,
    notice,
    /** new WebSocket(url, init) 의 init */
    init(cookie) {
      const init = { headers: { Cookie: cookie } };
      if (applied) init.dispatcher = makeDispatcher();
      return init;
    },
    /** 연결이 열린 뒤: off 를 적용했는데 서버가 압축을 협상했으면 한 번만 알림 문장을 돌려준다 */
    checkOpened(extensions) {
      if (!applied || mismatchNoted || !/permessage-deflate/i.test(String(extensions ?? ''))) return null;
      mismatchNoted = true;
      return '섬 WebSocket 압축: off 를 적용했지만 압축이 협상됨';
    },
  };
}
