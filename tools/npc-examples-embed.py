"""NPC 모범 대답 노트의 말(says) 벡터를 미리 만든다 (NpcExamples 가 뜻이 비슷한 노트를 고를 때 쓴다).

    py -3.11 tools/npc-examples-embed.py            (노트를 고친 뒤 꼭 다시 돌리기 — 안 맞으면 NpcExamplesTest 가 실패)

로컬 Ollama 의 bge-m3 로 resources/npc/examples/{code}.json 을 읽어 {code}.vectors.json 을 쓴다.
CPU 로 돌려(num_gpu 0) GPU 에 올라가 있는 대화 모델을 밀어내지 않는다. 표준 라이브러리만 쓴다.
"""
import json
import os
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIR = ROOT / "backend/src/main/resources/npc/examples"
OLLAMA = os.environ.get("NPC_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
MODEL = "bge-m3"  # NpcExamples.EMBED_MODEL 과 같아야 한다


def embed(texts):
    body = {"model": MODEL, "input": texts, "keep_alive": "24h", "options": {"num_gpu": 0}}
    req = urllib.request.Request(f"{OLLAMA}/api/embed", data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as res:
        return json.load(res)["embeddings"]


for notes in sorted(DIR.glob("*.json")):
    if notes.name.endswith(".vectors.json"):
        continue
    says = [n["says"] for n in json.loads(notes.read_text(encoding="utf-8"))]
    vectors = embed(says) if says else []
    out = {"model": MODEL, "says": says, "vectors": [[round(x, 5) for x in v] for v in vectors]}
    target = notes.with_name(notes.stem + ".vectors.json")
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{target.name}: {len(says)}개")
