# GPU PC에서 OmniVoice 실행하기

일반 이용자는 게임 웹페이지에서 음성을 재생한다. 이용자 PC에는 Python, CUDA, VoiceStudio, TTS 모델을 설치하지 않는다. 이용자 GPU로 TTS를 실행하지 않으며, 게임 자체의 그래픽 요구사항은 그대로 적용된다.

운영자 GPU PC에만 아래 환경이 필요하다. 운영 서버에는 모델을 올리지 않는다. 기존 서버의 인증된 작업 큐와 NPC 릴레이가 대사와 WAV를 전달한다. 브라우저가 운영자 PC의 localhost에 접속하는 구조가 아니다.

## 실행 조건

- Python 3.11과 NVIDIA CUDA 호환 드라이버.
- 해당 GPU를 TTS에 전용으로 사용하는 시간대 또는 별도 GPU PC.
- `k2-fsa/OmniVoice`의 완전한 로컬 모델 폴더. 본체, 텍스트 토크나이저와 `audio_tokenizer` 하위 폴더가 모두 필요하다.
- 기존 운영 서버의 릴레이 설정과 worker 자격 증명. 자격 증명은 기존 로컬 `.env`에 보관하고 Git에 올리지 않는다.

Hunyuan, Ollama와 같은 GPU에서 동시에 실행하는 구성은 이 변경으로 보장하지 않는다. `NPC_OMNI_EXCLUSIVE_GPU=1`은 운영자가 GPU 분리 실행 조건을 확인했다는 표시다. 프로그램이 다른 GPU 작업을 종료하거나 정지시키지는 않는다. 기존 3D busy 표시는 신규 작업을 피하는 보조 장치이며 상호 배제 잠금이 아니다. TTS 모델은 프로세스 종료 전까지 메모리에 남는다.

## 운영자 환경 설치

프로젝트 루트의 PowerShell에서 실행한다. VoiceStudio를 설치할 필요는 없다.

```powershell
py -3.11 -m venv npc-voice/.venv-omni
$omniPython = './npc-voice/.venv-omni/Scripts/python.exe'
& $omniPython -m pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu128
& $omniPython -m pip install -r npc-voice/requirements-omnivoice.txt
& $omniPython -m pip install --no-deps omnivoice==0.2.1
```

`omnivoice`는 공식 k2-fsa 패키지를 사용한다. VoiceStudio의 동일한 이름을 쓰는 배포 환경과 섞지 않는다. `--no-deps`로 UI와 학습용 의존성을 가져오지 않는다. WAV 참조만 지원하는 이 구성은 Gradio, ASR, 영상 편집 도구를 설치하지 않는다. 위 버전 조합은 Windows CUDA 환경에서 검증한 구성이다. 다른 플랫폼의 호환성과 최소 드라이버는 PyTorch 공식 설치 안내를 따른다.

모델은 [공식 모델 저장소](https://huggingface.co/k2-fsa/OmniVoice/tree/main)에서 별도로 준비한다. 기존에 완전히 받은 모델 폴더를 그대로 지정해도 된다. 서버 시작 중에는 모델을 자동 다운로드하지 않는다. 모델 가중치의 이용 조건은 [공식 모델 카드](https://huggingface.co/k2-fsa/OmniVoice)를 확인한다.

## 서비스와 릴레이 시작

```powershell
$env:NPC_OMNI_EXCLUSIVE_GPU = '1'
$env:NPC_OMNI_MODEL = 'D:/models/OmniVoice'
& $omniPython npc-voice/omnivoice_server.py
```

위 모델 경로를 실제 폴더로 바꾼다. 다른 터미널에서 준비 상태를 확인한다.

```powershell
Invoke-RestMethod http://127.0.0.1:8794/health
```

`tts: true`가 될 때까지 기다린다. 모델 로딩과 준비 합성이 끝나야 true를 반환한다. 실패하면 `ttsState: failed`가 되고 서버 음성을 제공하지 않는다. 준비되지 않은 상태로 운영 작업을 받지 않는다.

릴레이 터미널에는 다음 설정을 적용한다. 기존 `NPC_RELAY_SERVER`와 `WORKER_CREDENTIALS`를 유지한다.

```powershell
$env:NPC_RELAY_TTS = 'http://127.0.0.1:8794'
$env:NPC_RELAY_CHAT_WORKERS = '0'
$env:NPC_RELAY_EMBED_WORKERS = '0'
$env:NPC_RELAY_VOICE_WORKERS = '1'
& $omniPython npc-relay/relay.py
```

이 예시는 TTS 전용 GPU PC 설정이다. AI 글 대답은 다른 Ollama 릴레이 PC가 담당해야 한다. 같은 GPU에 Ollama까지 올리는 구성은 별도 VRAM·동시 실행 검증이 필요하다. 운영 서버는 기존 `NPC_MODE=relay` 설정과 worker 인증이 준비돼 있어야 한다. 운영 적용 시에는 대사의 `npcCode`를 전달하는 이번 백엔드 변경을 먼저 반영한 뒤 릴레이의 TTS 주소를 전환한다. 이전 서버의 작업에는 NPC 코드가 없어 새 서비스가 요청을 거절할 수 있다.

`NPC_RELAY_VOICE`는 기존 CPU STT 주소로 남긴다. 별도 STT 서비스가 없어도 TTS만 받을 수 있다. `NPC_RELAY_TTS`를 지정하지 않으면 기존 MeloTTS 경로를 그대로 사용한다. OmniVoice만 사용할 때 STT나 MeloTTS를 함께 설치할 필요는 없다.

## 캐릭터별 음성

설정하지 않은 AI 주민 16명의 음성 특성은 `omnivoice_server.py`의 `DEFAULT_DESIGNS`와 `SEEDS`가 정한다. 김싸피(`rangi`)는 번들 기준 음성을 사용한다. 모델은 하나를 공유한다. 서버에 저장된 대사의 `npcCode`가 전달되며, 브라우저가 임의의 음성 파일 경로나 모델을 지정할 수 없다.

기본값은 자동 디자인이다. 지원되는 성별·나이·음높이·발성 태그와 NPC별 seed·속도로 주민의 성격을 근사한다. 관리자가 값을 바꾸면 해당 제어값을 덮어쓴다. 강한 화자 정체성이나 감정 연기는 기준 음성이 필요하다. 동일한 설정이 모든 문장에서 같은 화자를 보장하는 것은 아니다. MeloTTS의 `pitch` 값은 입력 범위만 검증하고 음성 변조에는 사용하지 않는다.

기준 음성을 재사용하려면 `npc-voice/reference-voices/`에 WAV와 JSON을 둔다.

```json
{
  "seohyun": {
    "audio": "seohyun.wav",
    "ref_text": "기준 음성에 실제로 녹음된 문장입니다."
  }
}
```

```powershell
$env:NPC_OMNI_REFERENCES = 'C:/project/npc-voice/reference-voices/voices.json'
```

번들 `reference-voices/voices.json`은 실행기가 자동으로 읽는다. 다른 등록 파일을 쓰려면 `-ReferencesPath`로 덮어쓴다. 참조 경로는 JSON 폴더 안의 상대 경로만 허용한다. 참조에 적힌 텍스트는 WAV의 실제 내용과 일치해야 한다. 참조가 등록된 NPC는 시작할 때 음성을 한 번 인코딩해 재사용한다. 등록하지 않은 NPC는 디자인 모드로 합성한다. 누락되거나 잘못된 참조는 시작 실패로 표시한다.

## 관리자에서 목소리 변경

관리자 페이지의 NPC 탭에서 **주민 목소리 설정**을 연다. 주민의 **음성 후보 3개 생성**을 누른다. 후보를 같은 한국어 문장으로 듣고 하나를 선택한다. 변경 사유를 2~500자로 입력하고 **선택한 후보 저장**을 누른다. 후보는 생성한 관리자만 저장할 수 있다. 후보가 만료되거나 서버가 재시작하면 다시 생성한다.

**현재 참조 음성 듣기**로 저장한 목소리를 다른 대사에 적용해 확인한다. 직접 디자인할 때는 성별, 나이대, 음높이, 발성, 속도를 선택하고 **직접 설정 미리 듣기**를 누른다. 직접 설정을 저장하면 선택한 기준 음성을 교체한다.

PostgreSQL은 선택한 WAV 원본과 대본을 함께 저장한다. 릴레이는 새 대사를 합성할 때 기준 음성을 워커에 전달한다. 워커는 인코딩한 기준 음성을 재사용한다. 기존 대사는 생성 당시 목소리를 유지한다. 감사 기록에는 변경 전후 설정과 사유가 남는다. 다른 관리자가 먼저 저장하면 **서버 설정 다시 불러오기**로 최신 설정을 확인한다.

이 기능은 OmniVoice 합성에 적용한다. MeloTTS와 브라우저 대체 음성에는 적용하지 않는다. 쉬는 모드는 GPU 합성을 요청하지 않으므로, 사용자 설정이 있는 주민은 이전 목소리로 만든 사전 생성 파일을 건너뛰고 브라우저 대체 음성을 사용한다.

배포할 때 새 Flyway 마이그레이션, 백엔드, 릴레이, OmniVoice 서비스, 관리자 프런트엔드를 함께 갱신한다. 기준 음성 적용 여부는 워커의 `X-NPC-Voice-Reference-Applied: true` 응답과 릴레이의 `voiceReferenceApplied: true` 결과로 확인한다. 적용 확인이 없으면 미리 듣기는 503을 반환하고 게임에서는 브라우저 음성을 사용한다.

## 장애와 검증 범위

서비스는 `127.0.0.1:8794`에만 바인딩한다. 릴레이의 단일 실행 확인 포트 `8792`와 분리돼 있다. 외부 포트 개방이나 브라우저 CORS 허용은 필요하지 않다. 동시에 두 합성을 실행하지 않으며, 추가 요청은 503을 반환한다. GPU busy, 준비 실패, 릴레이 연결 실패와 재생 실패는 기존 브라우저 음성 대체 경로로 이어진다. 브라우저에 한국어 음성이 없으면 음성이 나오지 않을 수 있지만 대화 텍스트는 표시한다.

기존 서버의 음성 처리 시간 제한과 느린 worker 판단은 그대로 적용된다. 긴 대기열을 만들기보다 사용자가 텍스트와 대체 음성을 받는 쪽을 유지한다. 실제 서비스의 동시 사용자 수와 Ollama 공존 성능은 별도 부하 검증 대상이다.

서비스를 종료한 뒤 테스트를 실행한다. 기본 포트가 릴레이와 함께 열릴 수 있는지도 검사한다.

```powershell
& $omniPython -m unittest discover -s npc-voice -p 'test_omnivoice_server.py'
& $omniPython -m unittest discover -s npc-relay
node --test frontend/tests/npcVoice.test.js
```

위 테스트는 서비스 계약과 장애 동작을 검증한다. 모델 자체의 한국어 발음·목소리 일관성 평가는 별도 청취가 필요하다. 운영 배포는 이 문서의 설치만으로 수행되지 않는다.


## 혼합 릴레이 운영

관리자 음성 디자인은 `seohyun`, `yujin`, `dohyun`, `woojoo`, `seoa`, `jinuk` 여섯 주민을 지원한다. 전체 NPC 카탈로그의 다른 주민은 기존 일반 TTS 경로를 유지한다. 지원 주민의 기본·저장 음성은 `tts-omnivoice` 작업으로, 다른 주민은 기존 `tts` 작업으로 보낸다. 기존 릴레이가 종류를 생략해도 OmniVoice 작업을 받지 않는다.

OmniVoice 서비스의 상태가 준비되면 새 릴레이는 `tts-omnivoice`만 광고한다. 일반 TTS 릴레이와 함께 운영할 수 있다. 음성 수용량과 지연 기준은 요청한 작업 종류에 맞춰 판단하며, 관리자 화면의 전체 합계는 그대로 표시한다.

Windows에서는 아래 실행기가 기존 운영자 릴레이 설정을 읽어 모델 준비 후 음성 전용 릴레이를 시작한다. `HomeEnvFile`에는 기존 `NPC_RELAY_SERVER`와 `WORKER_CREDENTIALS`가 있어야 한다. 비밀값은 출력하거나 새 파일로 복사하지 않는다. Python과 모델 경로는 운영자 환경의 실제 경로를 지정한다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File npc-voice/start-omnivoice.ps1 `
  -PythonPath $omniPython `
  -ModelPath 'D:/models/OmniVoice' `
  -HomeEnvFile "$env:USERPROFILE/.seoulisland-relay.env" `
  -ExclusiveGpu
```

`-CheckOnly`를 더하면 서비스를 시작하지 않고 경로·필수 설정·로컬 포트 점유를 확인한다. 참조 음성이 필요하면 `-ReferencesPath`로 등록 파일을 지정한다. 실행기는 Ollama를 시작하지 않고 chat·embed 작업을 받지 않는다. 기존 다른 PC의 일반 TTS와 대화 릴레이는 종료하지 않는다. 중복 포트가 있으면 시작을 거절한다.

로그와 프로세스 ID는 실행 결과에 표시한다. 이 실행기는 Windows 로그인 작업이나 시스템 서비스를 등록하지 않는다. PC 재시작 후에는 다시 실행해야 하며, GPU가 다른 작업에 필요하면 표시된 두 프로세스를 정상 종료해 GPU를 반환한다.
