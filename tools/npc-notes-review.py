"""주민 노트 자동 1차 검수 (설계 npc-life-companion 14-2 11단계 R7). 표시만 하고 고치지 않는다.

    py -3 tools/npc-notes-review.py                       (16명 노트 전부 · 규칙 + 로컬 LLM → docs/qa/npc-notes-review.md)
    py -3 tools/npc-notes-review.py --limit 20 --npc rangi (주민마다 앞 20개 노트만 — 빨리 시험)
    py -3 tools/npc-notes-review.py --no-llm              (규칙 검사만, 몇 초)
    py -3 tools/npc-notes-review.py --model hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M  (다른 로컬 모델)

검사 (노트 변형 하나하나 + 부탁 대사 npc/requests.json):
  - 규칙 (모든 변형, LLM 없이): 금칙어 (world.json forbidden — 막음 · 기록만) · 말투 섞임 (people 의 style 이 반말인데 '-요/-니다' 로 끝남 ·
    존댓말인데 반말로 끝남, 말버릇은 빼고 봄) · 유형 이름 · 밈 말 (ENFP 같은 MBTI 네 글자) · 한자 · 영어 낱말
  - 로컬 LLM (Ollama, 기본 qwen3:8b · --model 로 kanana): 성격 맞음 (people 성격 글과 정반대) · 사실 충돌 (world.json facts · relations 와 다름) —
    주민 한 명 노트를 몇 개씩 묶어 한 번에 묻고, 문제 있는 줄만 "번호|종류|이유" 로 받는다. 말투 · 금칙어는 8B 모델이 거의 다 틀리게 표시해서
    (시험: kanana 가 해요체 대사 13줄 모두 '말투 어긋남') 규칙 검사에만 맡긴다
    (Ollama 0.40 에서 kanana 가 JSON 형식 출력에 실패해서 형식 강제를 쓰지 않는다, 설계 14-2 R8)
결과는 표시일 뿐이다 — 사람이 표시된 것부터 + 세계관 · 거절 · 인사 노트를 본다. LLM 표시는 틀릴 수 있다 (오탐 많음).
같은 질문은 임시 폴더 캐시를 다시 쓴다 (도중에 끊겨도 다시 돌리면 이어서). 로컬 모델은 바꾸지 않는다. 표준 라이브러리만 쓴다.
"""
import argparse
import hashlib
import json
import os
import pathlib
import re
import sys
import tempfile
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
NPC = ROOT / "backend/src/main/resources/npc"
OUT = ROOT / "docs/qa/npc-notes-review.md"
OLLAMA = os.environ.get("NPC_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
# 기본은 qwen3:8b — kart 노트 40개 시험에서 kanana 는 표시 10 (대부분 오탐) · qwen3 는 표시 5 에 더 빨랐다 (2026-10-24)
DEFAULT_MODEL = "qwen3:8b"
KANANA = "hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M"
CACHE = pathlib.Path(tempfile.gettempdir()) / "npc-notes-review-cache.json"

KINDS_LABEL = {"금칙어": "금칙어", "기록말": "기록만 금칙어", "말투": "말투 섞임", "유형": "유형 이름 · 밈", "외국어": "한자 · 영어",
               "성격": "성격 어긋남 (LLM 의심)", "사실": "사실 충돌 (LLM 의심)", "세계관": "세계관 밖 말"}
MBTI = re.compile(r"\b[EI][NS][TF][JP]\b")
FOREIGN = re.compile(r"[\u4E00-\u9FFF\u3040-\u30FF]|\b[a-z]{2,}\b")  # NpcChatService.FOREIGN 과 같음
PLACEHOLDER = re.compile(r"\{(name|place|game|until)\}")
SENT = re.compile(r"(?<=[.?!…~])\s+")
# 존댓말 끝 (해요체 · 합쇼체): 요 · 죠 · 시오 · ㅂ니다 · ㅂ니까 · ㅂ시다 (아니다 · 오니까 같은 반말은 빼려고 앞 글자 받침 ㅂ 을 본다)
POLITE_END = re.compile(r"(요|죠|시오)$")


def polite(end):
    if POLITE_END.search(end):
        return True
    if (end.endswith("니다") or end.endswith("니까") or end.endswith("시다")) and len(end) >= 3:
        c = ord(end[-3]) - 0xAC00
        return 0 <= c < 11172 and c % 28 == 17  # 받침 ㅂ (합 · 입 · 습 · 됩 …)
    return False
# 반말로 보이는 끝 (해요체 주민에게 섞이면 표시): 어 · 아 · 야 · 지 · 네 · 자 · 해 · 래 · 냐 · 니 · 다(니다 빼고) · 걸 · 게 · 군 · 나
PLAIN_END = re.compile(r"(?<![니])(어|아|야|지|네|자|해|래|냐|니|다|걸|게|군|나|라|까)$")


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def people():
    out = {}
    for f in sorted((NPC / "people").glob("*.json")):
        p = load_json(f)
        out[p["code"]] = p
    return out


def skeleton():
    """공통 뼈대 (NpcNotes.skeletons 와 같게) — 노트에 kind 가 없으면 물려받음"""
    sk = {}
    for name in ("meta", "common", "act"):
        for s in load_json(NPC / f"notes/_shared/{name}.json"):
            sk[s["topic"]] = s.get("kind") or ("meta" if name == "meta" else None)
    return sk


def items(code, sk, req_people):
    """검수할 대사: (id, kind, topic, text). 노트 변형 전부 + 부탁 대사"""
    out = []
    for f in sorted((NPC / f"notes/{code}").glob("*.json")):
        for n in load_json(f):
            kind = n.get("kind") or sk.get(n["topic"]) or ("reply" if n["topic"].startswith("about_") else "reply")
            for i, r in enumerate(n["replies"]):
                out.append({"id": f"{n['id']}.{i}", "kind": kind, "topic": n["topic"], "text": r["text"], "note": n["id"]})
    p = req_people.get(code)
    if p:
        for r in p["requests"]:
            out.append({"id": f"{code}.request.{r['id']}.ask", "kind": "request", "topic": "request", "text": r["ask"], "note": f"{code}.request.{r['id']}"})
            out.append({"id": f"{code}.request.{r['id']}.thanks", "kind": "request", "topic": "request", "text": r["thanks"], "note": f"{code}.request.{r['id']}"})
        for k in ("later", "none"):
            out.append({"id": f"{code}.request.{k}", "kind": "request", "topic": "request", "text": p[k], "note": f"{code}.request.{k}"})
        out.append({"id": f"{code}.request.gift", "kind": "request", "topic": "request", "text": p["gift"]["line"], "note": f"{code}.request.gift"})
    return out


def tic_words(person):
    tic = (person.get("tic") or {}).get("word", "")
    words = {tic, tic.rstrip("!~"), "냥", "멍", "음매", "곰", "첨벙", "사슴", "어흥"}
    return sorted((w for w in words if w), key=len, reverse=True)


def endings(text, person):
    """문장마다 끝말 (말버릇 · 자리표시 · 문장부호 · 웃음은 뗌)"""
    t = PLACEHOLDER.sub("", text)
    out = []
    for s in SENT.split(t):
        s = re.sub(r"[\s.?!…~,'\")(]+$", "", s.strip())
        for w in tic_words(person):
            if s.endswith(w):
                s = s[: -len(w)].rstrip(" ,~!")
        s = re.sub(r"(ㅎ|ㅋ|하하|허허|헤헤)+$", "", s).rstrip(" ,")
        if len(s) >= 2:
            out.append(s)
    return out


def rule_flags(it, person, forbidden):
    """규칙 검사: [(종류, 이유)]"""
    text = it["text"]
    flags = []
    for group, words in forbidden["block"].items():
        if any(re.search(r"(?<![A-Za-z])" + re.escape(w) + r"(?![A-Za-z])", text) for w in words):
            # 세계관 노트는 상대 말을 되묻는 꼴("에이아이? 그게 뭐야")이 허용 목록 — 사람이 보게 '확인'으로만
            flags.append(("금칙어", f"막음 금칙어 '{group}'" + (" (세계관 노트: 되묻는 꼴인지 확인)" if it["kind"] == "meta" else "")))
    for group, words in forbidden["record"].items():
        if any(w in text for w in words):
            flags.append(("기록말", f"기록만 금칙어 '{group}' (섬 문화 안에서 자연스러운지)"))
    if MBTI.search(text):
        flags.append(("유형", f"유형 이름 '{MBTI.search(text).group(0)}'"))
    if FOREIGN.search(PLACEHOLDER.sub("", text)):
        flags.append(("외국어", f"'{FOREIGN.search(PLACEHOLDER.sub('', text)).group(0)}'"))
    style = person.get("style", "")
    for end in endings(text, person) if it["kind"] != "mutter" else []:  # 혼잣말은 존댓말 주민도 반말이 자연스러움
        if style.startswith("반말") and polite(end):
            flags.append(("말투", f"반말 주민인데 존댓말 끝 '…{end[-6:]}'"))
            break
        if style.startswith("존댓말") and not polite(end) and PLAIN_END.search(end):
            flags.append(("말투", f"존댓말 주민인데 반말 끝 '…{end[-6:]}'"))
            break
    return flags


def card(code, person, world):
    facts = world["facts"].get(code, {})
    rel = world["relations"].get(code, [])
    names = {c: p for c, p in PEOPLE.items()}
    rel_text = " / ".join(f"{names[r['with']]['name']}: {r['how']}" for r in rel if r["with"] in names)
    persona = " ".join(person.get("persona", [])[:12])
    return (f"[주민] {person['name']} (말투: {person.get('style')}, 말버릇: {(person.get('tic') or {}).get('word', '')})\n"
            f"[성격 글] {persona}\n[사실 표] {json.dumps(facts, ensure_ascii=False)}\n[사이] {rel_text}")


PROMPT = """너는 섬 마을 이야기의 대사 검수자야. 아래 주민 설정과 대사 목록을 보고, 설정과 분명히 어긋나는 대사만 골라.
고르는 기준은 둘뿐이야:
- 사실: 사실 표 · 사이와 다른 것을 말함 (예: 사실 표 나이가 스무 살인데 "나 서른이야", 없는 가족 · 다른 집 · 다른 직업, 사이가 나쁜데 단짝이라 함)
- 성격: 성격 글과 정반대로 행동함 (예: 겁 많은 주민이 천둥을 좋아한다고 함, 조용한 주민이 시끄러운 걸 즐긴다고 함)
대부분의 대사는 문제가 없어. 보통 열 줄 중 하나도 없거나 하나 정도야.
문제가 아닌 예: "앞장서! 근데 너무 느리면 내가 앞지른다." (설정에 없는 작은 행동) · "오늘은 엔진이 안 돌아. 다음에 하자." (말장난)
말투 · 맞춤법 · 존댓말/반말은 보지 마 (다른 검사가 봄). {{name}} {{place}} {{game}} {{until}} 은 나중에 채워지는 자리라 문제가 아니야.
설정에 없는 작은 일상 이야기 · 감탄 · 농담 · 다른 주민 이야기는 문제가 아니야. 애매하면 고르지 마.
답은 고른 대사마다 한 줄, 정확히 이 모양으로만: 번호|사실 또는 성격|이유(설정의 무엇과 어긋나는지 20자 안쪽)
고를 게 없으면 딱 한 줄: 없음

{card}

[대사]
{lines}"""


def ask(model, prompt, cache):
    key = hashlib.sha1((model + "\n" + prompt).encode("utf-8")).hexdigest()
    if key in cache:
        return cache[key]
    body = {"model": model, "stream": False, "keep_alive": "10m", "messages": [{"role": "user", "content": prompt}],
            "options": {"temperature": 0, "num_predict": 400, "num_ctx": 4096}}
    if model.startswith("qwen3"):
        body["think"] = False
    req = urllib.request.Request(f"{OLLAMA}/api/chat", data=json.dumps(body).encode("utf-8"), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as res:
        text = json.load(res)["message"]["content"]
    cache[key] = text
    return text


LINE = re.compile(r"^\s*\[?(\d+)\]?\s*[|｜]\s*(성격|사실)\s*[|｜]\s*(.+?)\s*$")


FAMILY = re.compile(r"엄마|아빠|어머니|아버지|부모|누나|언니|오빠|형|동생|아내|남편|딸|아들|할아버지|할머니|가족|친척|쌍둥이")
FACTISH = re.compile(r"\d|살|나이|고향|태어|자랐|살아|사는|집|일해|직업|좋아하|싫어하|무서|꿈|생일|열[일이세네다여]|스물|서른|마흔|쉰|예순")


def candidate(it, aliases):
    """LLM 에 물을 대사: 사실 · 성격이 드러날 만한 것 (자기 사실 낱말 · 가족 · 다른 주민 이름). 버튼 · 혼잣말 짧은 말은 뺀다"""
    t = it["text"]
    return bool(FAMILY.search(t) or FACTISH.search(t) or any(a in t for a in aliases))


def llm_flags(model, code, person, world, batch, cache):
    """[(item, 종류, 이유)]"""
    prompt = PROMPT.format(card=card(code, person, world), lines="\n".join(f"{i + 1}. {it['text']}" for i, it in enumerate(batch)))
    out = []
    for line in ask(model, prompt, cache).splitlines():
        m = LINE.match(line)
        if m and 1 <= int(m.group(1)) <= len(batch):
            out.append((batch[int(m.group(1)) - 1], m.group(2), m.group(3)[:60]))
    return out


def cell(s):
    return str(s).replace("|", "\\|").replace("\n", " ")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--limit", type=int, default=0, help="주민마다 앞 N개 노트만 (0 = 전부)")
    ap.add_argument("--npc", default="", help="이 주민들만 (쉼표)")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--batch", type=int, default=12, help="LLM 한 번에 묻는 대사 수")
    ap.add_argument("--no-llm", action="store_true", help="규칙 검사만")
    ap.add_argument("--llm-all", action="store_true", help="모든 대사를 LLM 에 물음 (기본: 사실 · 가족 · 다른 주민 이름이 나오는 대사만)")
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()

    world = load_json(NPC / "world.json")
    forbidden = world["forbidden"]
    sk = skeleton()
    req_people = load_json(NPC / "requests.json")["people"]
    codes = [c for c in PEOPLE if not args.npc or c in args.npc.split(",")]
    cache = load_json(CACHE) if CACHE.exists() else {}
    started = time.time()
    rows, summary = [], []
    llm_ok = not args.no_llm
    calls = 0
    asked_total = 0
    for code in codes:
        person = PEOPLE[code]
        all_items = items(code, sk, req_people)
        if args.limit:
            keep = []
            for it in all_items:
                if it["note"] not in keep:
                    keep.append(it["note"])
            keep = set(keep[: args.limit])
            all_items = [it for it in all_items if it["note"] in keep]
        flags = []
        for it in all_items:
            for kind, why in rule_flags(it, person, forbidden):
                flags.append((it, kind, why, "규칙"))
        aliases = [a for c, p in PEOPLE.items() if c != code for a in [p["name"], *p.get("aliases", [])] if len(a) >= 2]
        asked = all_items if args.llm_all else [it for it in all_items if candidate(it, aliases)]
        asked_total += len(asked) if llm_ok else 0
        if llm_ok:
            for i in range(0, len(asked), args.batch):
                batch = asked[i : i + args.batch]
                try:
                    for it, kind, why in llm_flags(args.model, code, person, world, batch, cache):
                        flags.append((it, kind, why, "LLM"))
                    calls += 1
                except Exception as e:  # Ollama 가 꺼짐 · 모델 없음 → 규칙 검사만 이어감
                    print(f"LLM 실패 ({e}) → 규칙 검사만", file=sys.stderr)
                    llm_ok = False
                    break
                if calls % 10 == 0:
                    CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
                    print(f"  {code} {i + len(batch)}/{len(asked)} · {time.time() - started:.0f}초", flush=True)
        notes = len({it["note"] for it in all_items})
        flagged = {it["id"] for it, *_ in flags}
        summary.append((code, person["name"], person.get("style", ""), notes, len(all_items), len(flagged),
                        sum(1 for f in flags if f[3] == "규칙"), sum(1 for f in flags if f[3] == "LLM")))
        for it, kind, why, src in flags:
            rows.append((code, it["id"], it["kind"], it["text"], KINDS_LABEL.get(kind, kind), why, src))
        print(f"{code}: 노트 {notes} · 대사 {len(all_items)} · 표시 {len(flagged)}", flush=True)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    elapsed = time.time() - started

    total_notes = sum(s[3] for s in summary)
    total_lines = sum(s[4] for s in summary)
    total_flagged = sum(s[5] for s in summary)
    by_kind = {}
    for r in rows:
        by_kind[(r[4], r[6])] = by_kind.get((r[4], r[6]), 0) + 1
    md = ["# 주민 노트 자동 1차 검수", "",
          "> `tools/npc-notes-review.py` 가 만든 표 (설계 npc-life-companion 14-2 11단계 R7). **표시만 하고 고치지 않았다** — 사람이 표시된 것부터 보고,",
          "> 세계관 · 거절 · 인사 노트는 표시가 없어도 본다. LLM 표시는 틀릴 수 있다 (오탐이 많음). 규칙 표시는 말투 끝말 · 금칙어 낱말만 본 것.", "",
          f"- 만든 때: {time.strftime('%Y-%m-%d %H:%M')} · 걸린 시간 {elapsed / 60:.1f}분 · LLM 호출 {calls}번",
          f"- 범위: 주민 {len(summary)}명 · 노트 {total_notes}개 · 대사(변형 + 부탁 대사) {total_lines}줄" + (f" · 주민마다 앞 {args.limit}개 노트만" if args.limit else " · 전부"),
          f"- LLM: {'없음 (규칙 검사만)' if args.no_llm else ('`' + args.model + '`' + ('' if llm_ok else ' — 도중에 실패해 일부만'))}"
          + ("" if args.no_llm else f" · 물은 대사 {asked_total}줄 ({'전부' if args.llm_all else '사실 · 가족 · 다른 주민 이름이 나오는 대사만'})"),
          f"- 표시된 대사: {total_flagged}줄", "",
          "다시 돌리기: `py -3 tools/npc-notes-review.py` (전부) · `--limit 20 --npc rangi` (일부) · `--no-llm` (규칙만)", "",
          "## 주민별", "", "| 주민 | 이름 | 말투 | 노트 | 대사 | 표시된 대사 | 규칙 표시 | LLM 표시 |", "|---|---|---|---:|---:|---:|---:|---:|"]
    for s in summary:
        md.append("| " + " | ".join(cell(x) for x in s) + " |")
    md += ["", "## 종류별", "", "| 종류 | 출처 | 수 |", "|---|---|---:|"]
    for (kind, src), n in sorted(by_kind.items(), key=lambda x: -x[1]):
        md.append(f"| {kind} | {src} | {n} |")
    md += ["", "## 표시된 대사", "", "| 주민 | 변형 id | 종류 | 대사 | 표시 | 이유 | 출처 |", "|---|---|---|---|---|---|---|"]
    for r in rows:
        md.append("| " + " | ".join(cell(x) for x in r) + " |")
    pathlib.Path(args.out).write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"→ {args.out} · 노트 {total_notes} · 대사 {total_lines} · 표시 {total_flagged} · {elapsed / 60:.1f}분")


PEOPLE = people()

if __name__ == "__main__":
    main()
