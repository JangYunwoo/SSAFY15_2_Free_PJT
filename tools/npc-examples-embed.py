"""NPC 대답 노트의 첫 받는 말(says[0]) 벡터를 미리 만든다 (대화 모드에서 NpcExamples 가 LLM 예시로 쓸 비슷한 노트를 고를 때).

    py -3.11 tools/npc-examples-embed.py            (노트를 고친 뒤 다시 돌리기 — 옛 말 벡터가 남으면 NpcExamplesTest 가 실패)

로컬 Ollama 의 bge-m3 로 resources/npc/notes/{code}/*.json (노트 v2) 을 읽어 notes/{code}.vectors.json 을 쓴다.
대상: kind 가 reply · meta · example 이고 받는 말(says)이 있는 노트 (세계관 노트는 notes/_shared/meta.json 뼈대의 says 를 물려받음).
CPU 로 돌려(num_gpu 0) GPU 에 올라가 있는 대화 모델을 밀어내지 않는다. 표준 라이브러리만 쓴다.
"""
import json
import os
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIR = ROOT / "backend/src/main/resources/npc/notes"
OLLAMA = os.environ.get("NPC_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
MODEL = "bge-m3"  # NpcExamples.EMBED_MODEL 과 같아야 한다
KINDS = {"reply", "meta", "example"}  # NpcExamples.KINDS


def embed(texts):
    body = {"model": MODEL, "input": texts, "keep_alive": "24h", "options": {"num_gpu": 0}}
    req = urllib.request.Request(f"{OLLAMA}/api/embed", data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as res:
        return json.load(res)["embeddings"]


skeleton = {s["topic"]: s for s in json.loads((DIR / "_shared/meta.json").read_text(encoding="utf-8"))}
for folder in sorted(p for p in DIR.iterdir() if p.is_dir() and not p.name.startswith("_")):
    says = []
    for f in sorted(folder.glob("*.json")):
        for n in json.loads(f.read_text(encoding="utf-8")):
            first = (n.get("says") or skeleton.get(n["topic"], {}).get("says") or [None])[0]
            if n["kind"] in KINDS and first and first not in says:
                says.append(first)
    vectors = embed(says) if says else []
    out = {"model": MODEL, "says": says, "vectors": [[round(x, 5) for x in v] for v in vectors]}
    target = DIR / f"{folder.name}.vectors.json"
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{target.name}: {len(says)}개")
