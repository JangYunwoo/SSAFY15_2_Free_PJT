"""NPC 부하 테스트: GPU PC 한 대가 동시에 대화하는 사람을 몇 명까지 감당하나 (자리 수 정하기).

    NPC_DUMP=true ./gradlew test --tests '*NpcPromptDumpTest'      (backend/, 실제 프롬프트 만들기)
    py -3.11 tools/npc-load-test.py --levels 1,2,3,5,8,10 --seconds 120 --out docs/ops/npc-capacity-desk.md

릴레이와 똑같이 줄을 세운다: 말 벡터(embed) 줄 · 대답(chat) 줄 · 목소리(tts) 줄 (각 일꾼 수는 --embed/--chat/--voice).
가짜 플레이어 N명이 각자: 말 벡터 → 대답 → 첫 문장 목소리 → 나머지 문장 목소리 → 10~15초 생각 → 다시.
재는 것: 대답 시간 · 첫 목소리까지 · 실패(시간 초과) · GPU 메모리 · 사용률. 통과: 느린 10%도 대답 ≤ 3초 · 첫 목소리 ≤ 3초 · 실패 0.
이 PC 의 Ollama · npc-voice 를 직접 부르므로 실행 중엔 배포 릴레이를 꺼 두기 (섞이면 측정이 틀림). 표준 라이브러리만 쓴다.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import queue
import random
import re
import statistics
import subprocess
import threading
import time
import sys
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
OPTIONS = {"temperature": 0.7, "top_p": 0.8, "top_k": 20, "num_predict": 200, "num_ctx": 4096}  # OllamaNpcLlm.OPTIONS
CHAT_TIMEOUT, VOICE_TIMEOUT = 30, 20  # 서버 app.npc.timeout · app.npc-voice.timeout
MIN_SENTENCE = 8


def post(url, body, timeout):
    data = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def sentences(text):  # NpcVoiceService.sentences 와 같은 규칙
    out, cur = [], ""
    for piece in re.split(r"(?<=[.?!…~])\s+", text.strip()):
        if not piece.strip():
            continue
        cur += (" " if cur else "") + piece.strip()
        if len(cur) >= MIN_SENTENCE:
            out.append(cur)
            cur = ""
    if cur:
        if out:
            out[-1] += " " + cur
        else:
            out.append(cur)
    return out


class Lane:
    """릴레이의 줄 하나: 일꾼 n 명이 차례로 일감을 처리. submit 은 (결과, 기다린+처리 초) 를 돌려줌"""

    def __init__(self, n, work):
        self.q = queue.Queue()
        for _ in range(n):
            threading.Thread(target=self.run, args=(work,), daemon=True).start()

    def run(self, work):
        while True:
            job, done = self.q.get()
            try:
                done["result"] = work(job)
            except Exception as e:  # noqa: BLE001
                done["error"] = type(e).__name__
            done["event"].set()

    def submit(self, job, timeout):
        done = {"event": threading.Event()}
        t = time.time()
        self.q.put((job, done))
        if not done["event"].wait(timeout):
            return None, time.time() - t, "timeout"
        return done.get("result"), time.time() - t, done.get("error")


def gpu_sampler(stop, samples):
    while not stop.is_set():
        try:
            out = subprocess.run(["nvidia-smi", "--query-gpu=memory.used,memory.total,utilization.gpu",
                                  "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=5).stdout
            used, total, util = (float(x) for x in out.strip().splitlines()[0].split(","))
            samples.append((used, total, util))
        except Exception:  # noqa: BLE001
            pass
        stop.wait(1)


def pct(xs, p):
    if not xs:
        return float("nan")
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(round(p / 100 * (len(xs) - 1))))]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompts", default=str(ROOT / "backend/build/npc-load/prompts.json"))
    ap.add_argument("--levels", default="1,2,3,5,8,10")
    ap.add_argument("--seconds", type=int, default=120)
    ap.add_argument("--chat", type=int, default=1, help="대답 줄 일꾼 수 (릴레이 NPC_RELAY_CHAT_WORKERS)")
    ap.add_argument("--voice", type=int, default=1)
    ap.add_argument("--embed", type=int, default=1)
    ap.add_argument("--think", default="10,15", help="플레이어가 다음 말까지 생각하는 초 (최소,최대)")
    ap.add_argument("--ollama", default="http://127.0.0.1:11434")
    ap.add_argument("--npc-voice", default="http://127.0.0.1:8790")
    ap.add_argument("--label", default="")
    ap.add_argument("--out", default="")
    ap.add_argument("--model", default="", help="프롬프트 파일의 모델 대신 이 판으로 (양자화 비교, docs/ops/npc-quant-*.md)")
    ap.add_argument("--num-ctx", type=int, default=0, help="num_ctx 를 바꿔서 재기 (0 이면 서버와 같은 4096)")
    ap.add_argument("--no-voice", action="store_true", help="목소리는 안 재고 글 대답만 (npc-voice 없이)")
    a = ap.parse_args()

    data = json.loads(pathlib.Path(a.prompts).read_text(encoding="utf-8"))
    model, prompts = a.model or data["model"], data["prompts"]
    options = {**OPTIONS, "num_ctx": a.num_ctx} if a.num_ctx else OPTIONS
    prompt_tokens = []
    structured = "kanana" not in model.lower()
    think_lo, think_hi = (float(x) for x in a.think.split(","))

    def chat(p):
        body = {"model": model, "stream": False, "think": False, "keep_alive": "24h", "options": options, "messages": p["messages"]}
        if structured:
            raise SystemExit("schema 강제 모델은 아직 지원 안 함")
        res = json.loads(post(f"{a.ollama}/api/chat", body, CHAT_TIMEOUT))
        if res.get("prompt_eval_count"):
            prompt_tokens.append(res["prompt_eval_count"])
        raw = res["message"]["content"]
        i, j = raw.find("{"), raw.rfind("}")
        return json.loads(raw[i:j + 1]).get("speech", "") if i >= 0 < j else ""

    def tts(text):
        if a.no_voice:
            return b""
        return post(f"{a.npc_voice}/tts", {"text": text, "speed": 1.05, "pitch": 0.95}, VOICE_TIMEOUT)

    def embed(text):
        return post(f"{a.ollama}/api/embed", {"model": "bge-m3", "input": text, "keep_alive": "24h", "options": {"num_gpu": 0}}, 10)

    chat_lane, voice_lane, embed_lane = Lane(a.chat, chat), Lane(a.voice, tts), Lane(a.embed, embed)
    # 데우기: 모델 올리기 (재지 않음)
    chat_lane.submit(prompts[0], 180)
    voice_lane.submit("준비됐어.", 60)
    embed_lane.submit("안녕", 60)

    rows = []
    for n in [int(x) for x in a.levels.split(",")]:
        stats = {"chat": [], "first_voice": [], "fails": 0, "turns": 0}
        lock = threading.Lock()
        end = time.time() + a.seconds

        def player(k):
            rnd = random.Random(k * 7919 + n)
            time.sleep(rnd.uniform(0, min(10, a.seconds / 4)))  # 들어오는 시각을 흩뜨림
            while time.time() < end:
                p = rnd.choice(prompts)
                user = p["messages"][-1]["content"]
                embed_lane.submit(user, 10)
                speech, secs, err = chat_lane.submit(p, CHAT_TIMEOUT)
                with lock:
                    stats["turns"] += 1
                    if err or not speech:
                        stats["fails"] += 1
                    else:
                        stats["chat"].append(secs)
                if speech:
                    parts = sentences(speech)
                    t0 = time.time()
                    _, vs, verr = voice_lane.submit(parts[0], VOICE_TIMEOUT)
                    with lock:
                        if verr:
                            stats["fails"] += 1
                        else:
                            stats["first_voice"].append(secs + vs)  # 대답을 기다린 시간 + 첫 목소리
                    for s in parts[1:]:
                        voice_lane.submit(s, VOICE_TIMEOUT)
                    time.sleep(max(0, rnd.uniform(think_lo, think_hi) - (time.time() - t0)))
                else:
                    time.sleep(rnd.uniform(think_lo, think_hi))

        stop, samples = threading.Event(), []
        sampler = threading.Thread(target=gpu_sampler, args=(stop, samples), daemon=True)
        sampler.start()
        threads = [threading.Thread(target=player, args=(k,)) for k in range(n)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        stop.set()
        row = {
            "players": n, "turns": stats["turns"], "fails": stats["fails"],
            "chat_p50": pct(stats["chat"], 50), "chat_p90": pct(stats["chat"], 90),
            "voice_p50": pct(stats["first_voice"], 50), "voice_p90": pct(stats["first_voice"], 90),
            "vram_max": max((s[0] for s in samples), default=float("nan")), "vram_total": samples[0][1] if samples else float("nan"),
            "gpu_util": statistics.mean(s[2] for s in samples) if samples else float("nan"),
        }
        row["pass_text"] = row["fails"] == 0 and row["chat_p90"] <= 3      # 글 대답만
        row["pass"] = row["pass_text"] and row["voice_p90"] <= 3               # 목소리까지
        rows.append(row)
        print(json.dumps(row, ensure_ascii=False), flush=True)
        time.sleep(5)  # 줄 비우기

    best = max([r["players"] for r in rows if r["pass"]], default=0)
    best_text = max([r["players"] for r in rows if r["pass_text"]], default=0)
    slots = max(1, int(best * 0.8)) if best else 0
    slots_text = max(1, int(best_text * 0.8)) if best_text else 0
    md = [f"# NPC 부하 테스트 {a.label}".rstrip(), "",
          f"- 모델 `{model}` · 일꾼 대답 {a.chat} · 목소리 {a.voice} · 말 벡터 {a.embed} · 단계마다 {a.seconds}초 · 생각 {a.think}초",
          f"- 통과 기준: 느린 10%도 대답 ≤ 3초 · 실패 0 (글) / 거기에 첫 목소리 ≤ 3초 (목소리까지)"
          + (" · 목소리 안 잼(--no-voice)" if a.no_voice else "") + (f" · num_ctx {a.num_ctx}" if a.num_ctx else "")
          + (f" · 프롬프트 토큰 최대 {max(prompt_tokens)}" if prompt_tokens else ""),
          "", "| 동시 대화 | 말 수 | 실패 | 대답 중간/느린10% | 첫 목소리 중간/느린10% | GPU 메모리 최대 | GPU 사용률 | 글 | 목소리까지 |",
          "|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        md.append(f"| {r['players']} | {r['turns']} | {r['fails']} | {r['chat_p50']:.1f} / {r['chat_p90']:.1f}초 | "
                  f"{r['voice_p50']:.1f} / {r['voice_p90']:.1f}초 | {r['vram_max']:.0f}/{r['vram_total']:.0f}MB | {r['gpu_util']:.0f}% | "
                  f"{'통과' if r['pass_text'] else '초과'} | {'통과' if r['pass'] else '초과'} |")
    md += ["", f"**글 대화: 최대 {best_text}명 → 자리 {slots_text}개 · 목소리까지: 최대 {best}명 → 자리 {slots}개 (각 80%)**", ""]
    print("\n".join(md))
    if a.out:
        out = pathlib.Path(a.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text("\n".join(md), encoding="utf-8")


if __name__ == "__main__":
    main()
