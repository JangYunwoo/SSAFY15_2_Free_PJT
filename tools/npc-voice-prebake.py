"""쉬는 모드 노트 대답의 목소리를 미리 만든다 (설계 docs/designs/npc-life-companion.md 6-5).

    docker compose --profile npc up -d npc-voice           # 목소리 서비스 (MeloTTS) 를 먼저 켠다
    py -3.11 tools/npc-voice-prebake.py                    # 빠진 것만 만든다 → npc-voice/prebaked/{code}/*.ogg
    py -3.11 tools/npc-voice-prebake.py --npc rangi --dry  # 무엇을 만들지 세기만
    py -3.11 tools/npc-voice-prebake.py --clean            # 노트에 없는(고쳐서 이름이 바뀐) 옛 파일 지우기

- 노트 v2 (backend/src/main/resources/npc/notes/{code}/*.json) 의 대답 변형(replies[].text)마다 한 파일.
- 파일 이름: {변형 id}-{문장 SHA-1 앞 10자}.ogg — 변형 id = {노트 id}.{몇 번째}. 백엔드 NpcNotes.voiceKey 와 같은 규칙이라
  문장을 고치면 이름이 바뀌고 그 문장만 다시 만든다. 자리표시({name} 등)가 든 문장은 미리 못 만들어 건너뛴다 (그때는 브라우저 목소리).
- 목소리 서비스 POST /tts {npcCode, text, speed, pitch} → wav. ffmpeg 가 있으면 opus(.ogg, 약 10KB/초)로 줄이고, 없으면 wav 그대로 둔다.
- speed · pitch 는 주민 데이터 people/{code}.json 의 voice 를 그대로 쓴다 (백엔드와 같은 값). 바꾸면 --force 로 다시 만든다.
- 만든 파일은 저장소에 올리지 않는다 (.gitignore). 운영은 이 폴더를 서버의 NPC_VOICE_PREBAKED_DIR 로 복사해 백엔드 컨테이너에 붙인다
  (백엔드가 GET /api/v1/npcs/{code}/voice/{파일} 로 내준다). 확인: NPC_VOICE_PREBAKED_DIR=npc-voice/prebaked ./gradlew test --tests '*NpcNotesTest'

표준 라이브러리만 쓴다.
"""
import argparse
import hashlib
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
NOTES = ROOT / "backend/src/main/resources/npc/notes"
OUT = ROOT / "npc-voice/prebaked"
VOICE_URL = os.environ.get("NPC_VOICE_URL", "http://127.0.0.1:8790").rstrip("/")
PEOPLE = ROOT / "backend/src/main/resources/npc/people"


def voice_of(code):
    """people/{code}.json 의 voice (speed 들리는 빠르기 · pitch 높이)"""
    v = json.loads((PEOPLE / f"{code}.json").read_text(encoding="utf-8")).get("voice") or {}
    return v.get("speed", 1.2), v.get("pitch", 1.0)


def voice_key(variant, text):
    """NpcNotes.voiceKey 와 같은 규칙"""
    if "{" in text:
        return None
    return f"{variant}-{hashlib.sha1(text.encode('utf-8')).hexdigest()[:10]}"


def variants(code):
    for f in sorted((NOTES / code).glob("*.json")):
        for n in json.loads(f.read_text(encoding="utf-8")):
            for i, r in enumerate(n["replies"]):
                yield f"{n['id']}.{i}", r["text"]


def tts(code, text, speed, pitch):
    body = json.dumps({"npcCode": code, "text": text, "speed": speed, "pitch": pitch}).encode("utf-8")
    req = urllib.request.Request(f"{VOICE_URL}/tts", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as res:
        return res.read()


def to_ogg(wav, target):
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as t:
        t.write(wav)
    try:
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", t.name, "-c:a", "libopus", "-b:a", "32k", str(target)], check=True)
    finally:
        os.unlink(t.name)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--npc", action="append", help="이 주민만 (여러 번 줄 수 있음)")
    ap.add_argument("--out", default=str(OUT), help="만들 폴더 (기본 npc-voice/prebaked)")
    ap.add_argument("--dry", action="store_true", help="만들지 않고 세기만")
    ap.add_argument("--force", action="store_true", help="있어도 다시 만듦 (speed · pitch 를 바꿨을 때)")
    ap.add_argument("--clean", action="store_true", help="노트에 없는 옛 파일 지우기")
    args = ap.parse_args()
    out = pathlib.Path(args.out)
    ogg = shutil.which("ffmpeg") is not None
    codes = args.npc or sorted(p.name for p in NOTES.iterdir() if p.is_dir() and not p.name.startswith("_"))
    if not args.dry:
        try:
            with urllib.request.urlopen(f"{VOICE_URL}/health", timeout=5) as res:
                if not json.load(res).get("tts"):
                    sys.exit(f"목소리 서비스에 TTS 가 없음 ({VOICE_URL}/health) — npc-voice/README.md")
        except (urllib.error.URLError, OSError) as e:
            sys.exit(f"목소리 서비스에 못 붙음 ({VOICE_URL}): {e} — docker compose --profile npc up -d npc-voice")
    for code in codes:
        speed, pitch = voice_of(code)
        folder = out / code
        if not args.dry:
            folder.mkdir(parents=True, exist_ok=True)
        keep, made, skipped, placeholder = set(), 0, 0, 0
        for variant, text in variants(code):
            key = voice_key(variant, text)
            if key is None:
                placeholder += 1
                continue
            have = [folder / f"{key}.ogg", folder / f"{key}.wav"]
            keep.update(p.name for p in have)
            if not args.force and any(p.exists() for p in have):
                skipped += 1
                continue
            made += 1
            if args.dry:
                continue
            try:
                wav = tts(code, text, speed, pitch)
            except urllib.error.HTTPError as e:  # MeloTTS 가 못 읽는 글자 (ㅋㅋ 같은 낱자모) → 그 문장만 브라우저 목소리
                print(f"  건너뜀 ({e.code}): {variant} {text}")
                made -= 1
                continue
            if ogg:
                to_ogg(wav, have[0])
            else:
                have[1].write_bytes(wav)
        removed = 0
        if args.clean and not args.dry and folder.exists():
            for p in folder.iterdir():
                if p.is_file() and p.name not in keep:
                    p.unlink()
                    removed += 1
        print(f"{code}: 새로 {made} · 이미 있음 {skipped} · 자리표시라 건너뜀 {placeholder} · 지움 {removed}"
              f"{' (세기만)' if args.dry else ''} → {folder}{'' if ogg else ' (ffmpeg 없음 → wav)'}")


if __name__ == "__main__":
    main()
