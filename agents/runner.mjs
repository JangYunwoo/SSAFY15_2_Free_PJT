#!/usr/bin/env node
// ============================================================
//  AI 에이전트 실행기 — 1단계: 상주 (설계 docs/designs/ai-agent-users.md)
//
//  화면 없는 브라우저다. 카드(cards/*.json)마다 유저와 같은 길로 접속한다.
//    로그인 (없으면 회원가입) → 외모 저장 → 섬 WebSocket 접속 → 제자리에 머묾
//  끊기면 다시 붙는다. 서버 입장에서는 보통 유저다.
//  섬 프로토콜은 부하 테스트 봇(tools/perf/realtime.mjs) · 브라우저(frontend/src/game/net.js)와 같다.
//
//  실행:  node agents/runner.mjs
//  설정 (환경변수 또는 agents/.env — git 에 안 올라감):
//    AGENT_BASE      서버 주소 (기본 http://localhost:8080)
//    AGENT_PASSWORD  에이전트 계정 비밀번호 (필수, 8자 이상)
//    AGENT_ONLY      이 loginId 들만 (쉼표로 구분, 선택)
// ============================================================
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards, lookOf } from './card.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEEPALIVE_MS = 2000; // 브라우저와 같음: 위치가 그대로면 2초마다 한 번
const STABLE_MS = 60_000; // 이만큼 붙어 있었으면 다시 붙기 대기를 처음부터

function loadEnv() {
  const file = join(HERE, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const log = (who, msg) => console.log(`${new Date().toISOString().slice(11, 19)} [${who}] ${msg}`);

/** 쿠키 상자: 응답마다 Set-Cookie 를 받아 둔다 (세션 · CSRF) */
class Jar {
  #m = new Map();
  take(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      if (i > 0) this.#m.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }
  header() { return [...this.#m].map(([k, v]) => `${k}=${v}`).join('; '); }
  clear() { this.#m.clear(); }
}

class Agent {
  constructor(card, base, password) {
    this.card = card; this.base = base; this.password = password;
    this.who = card.nickname; this.jar = new Jar(); this.csrf = null;
    this.ws = null; this.stopped = false;
  }

  async http(method, path, body) {
    const headers = { Cookie: this.jar.header() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && this.csrf) headers[this.csrf.headerName] = this.csrf.token;
    const res = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    this.jar.take(res);
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* 본문이 JSON 이 아님 */ }
    return { status: res.status, ok: res.ok, json };
  }

  async login() {
    this.jar.clear(); this.csrf = null;
    const { loginId, nickname } = this.card;
    let r = await this.http('POST', '/api/v1/auth/login', { loginId, password: this.password });
    if (!r.ok) {
      const s = await this.http('POST', '/api/v1/auth/signup', { loginId, password: this.password, nickname });
      if (!s.ok) throw new Error(`회원가입 실패 ${s.status} ${JSON.stringify(s.json)?.slice(0, 200)}`);
      log(this.who, '회원가입 완료');
      r = await this.http('POST', '/api/v1/auth/login', { loginId, password: this.password });
      if (!r.ok) throw new Error(`로그인 실패 ${r.status}`);
    }
    const c = await this.http('GET', '/api/v1/auth/csrf');
    if (c.json?.headerName && c.json?.token) this.csrf = c.json;
    // 섬은 회원 꾸미기 값(player_customization)을 쓴다 (Island.authoritativeLook).
    // 유저가 처음 캐릭터를 만들 때와 같은 API. 이미 만들었으면 서버가 그대로 둔다
    const l = lookOf(this.card);
    const p = await this.http('PUT', '/api/v1/me/customization/profile',
      { type: l.type, gender: l.gender, skin: l.skin, hair: l.hair, shirt: l.shirt, pants: l.pants });
    if (!p.ok) log(this.who, `외모 저장 실패 ${p.status} (기본 외모로 들어감)`);
    log(this.who, '로그인');
  }

  async loggedIn() {
    if (!this.jar.header()) return false;
    const r = await this.http('GET', '/api/v1/me').catch(() => null);
    return !!r?.ok;
  }

  /** 섬에 한 번 붙어 있다가 끊기면 돌아온다. 돌려주는 값: 다시 붙기 전 기다릴 시간(ms, 서버가 정해 줬으면) */
  stay() {
    return new Promise((resolve) => {
      const { x, z } = this.card.spot;
      const url = this.base.replace(/^http/, 'ws') + '/ws/island';
      let timer = 0, waitHint = null;
      const ws = new WebSocket(url, { headers: { Cookie: this.jar.header() } });
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        ws.send(JSON.stringify({ t: 'hello', name: this.card.nickname, look: lookOf(this.card), x, z }));
        const move = JSON.stringify({ t: 'move', x, y: 0, z, yaw: 0, a: 'idle', pl: 'world' });
        timer = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(move); }, KEEPALIVE_MS);
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string') return;
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'welcome') log(this.who, `섬 입장 (${x}, ${z})`);
        else if (m.t === 'reconnect') { waitHint = Number(m.in) || 1000; ws.close(); }
        else if (m.t === 'full') log(this.who, '섬이 꽉 참');
      };
      ws.onerror = () => { };
      ws.onclose = (e) => { clearInterval(timer); this.ws = null; log(this.who, `연결 끊김 (${e.code})`); resolve(waitHint); };
    });
  }

  async run() {
    let backoff = 2000;
    while (!this.stopped) {
      try {
        if (!(await this.loggedIn())) await this.login();
        const started = Date.now();
        const hint = await this.stay();
        if (this.stopped) break;
        if (Date.now() - started > STABLE_MS) backoff = 2000;
        const wait = hint ?? backoff;
        if (hint == null) backoff = Math.min(backoff * 2, 60_000);
        await sleep(wait + Math.random() * 1000);
      } catch (err) {
        log(this.who, `오류: ${err.message}`);
        await sleep(backoff);
        backoff = Math.min(backoff * 2, 60_000);
      }
    }
  }

  stop() {
    this.stopped = true;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'bye' }));
    this.ws?.close();
  }
}

async function main() {
  loadEnv();
  const base = (process.env.AGENT_BASE || 'http://localhost:8080').replace(/\/$/, '');
  const password = process.env.AGENT_PASSWORD;
  if (!password || password.length < 8) throw new Error('AGENT_PASSWORD (8자 이상) 를 환경변수나 agents/.env 에 넣어 주세요');
  const only = (process.env.AGENT_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
  const cards = loadCards(join(HERE, 'cards')).filter((c) => !only.length || only.includes(c.loginId));
  console.log(`에이전트 ${cards.length}명 → ${base}`);
  const agents = cards.map((c) => new Agent(c, base, password));
  const quit = () => { for (const a of agents) a.stop(); setTimeout(() => process.exit(0), 500); };
  process.on('SIGINT', quit); process.on('SIGTERM', quit);
  // 한꺼번에 몰리지 않게 몇 초씩 띄워서 들어간다
  await Promise.all(agents.map((a, i) => sleep(i * 3000).then(() => a.run())));
}

main().catch((err) => { console.error(err.message); process.exit(1); });
