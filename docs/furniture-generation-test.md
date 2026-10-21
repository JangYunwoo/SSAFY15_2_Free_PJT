# 가구 그림 → 3D 생성 테스트

개발 모드의 가구점 → 직접 그려서 만들기 → 그림과 이름 입력 → 그림 보관 → 가구 종류 선택 → **보관한 그림으로 가구 생성 테스트**.

Hunyuan3D-2mv를 기존 차량 작업자의 provider로 실행한다. 단일 FRONT 그림으로 생성하므로 단순 선화보다 색칠된 사선 시점 그림이 적합하다. 처음 생성할 때 모델을 다운로드하고 GPU에 올리므로 시간이 걸린다.

테스트 경로는 fp16 safetensors와 설정만 내려받고 같은 모델의 CKPT 중복 다운로드를 생략한다.

결과는 회전 미리보기와 GLB 다운로드로 확인한다. 가구 종류별 가장 긴 수평 변을 의자 0.8m, 탁자 1.4m, 소파 2.2m, 수납장/기타 1.2m로 맞추며 비율은 유지한다. Y-up, 바닥 Y=0, X/Z 중심을 검증한다.

이번 테스트에는 회원 인벤토리 등록·집 배치·재접속 복원이 포함되지 않는다. 테스트 서버 재시작 시 작업 목록이 초기화되므로 원하는 결과를 다운로드한다. 실제 AI 오류는 FAILED로 표시하며 샘플 모델을 생성 결과로 대신 반환하지 않는다.

## 실행

Python 3.11, CUDA 지원 GPU 필요. 프로젝트 루트 PowerShell 기준:

```powershell
python -m venv ai-worker/.venv
./ai-worker/.venv/Scripts/python.exe -X utf8 -m pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cu124
./ai-worker/.venv/Scripts/python.exe -X utf8 -m pip install -r ai-worker/requirements-gpu.txt
git clone --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2.git ai-worker/.thirdparty/Hunyuan3D-2
./ai-worker/start-furniture-test.ps1
```

별도 창에서 기존 프런트 개발 서버를 실행한다. Vite 프록시 변경을 반영하려면 이미 실행 중인 프런트 서버를 재시작한다. `/furniture-test` 요청은 127.0.0.1:8091로 전달한다. AI 서버도 127.0.0.1에만 바인딩한다. 운영 배포에는 인증된 작업 API와 영구 저장소를 별도로 연결해야 한다.

참고: [Hunyuan3D-2 소스와 라이선스](https://github.com/Tencent-Hunyuan/Hunyuan3D-2). 8GB GPU에서는 저메모리 모드를 사용하며 실제 생성 성공 여부와 시간은 로컬 실행으로 확인한다.

실제 GPU 스모크 테스트는 서버 실행 후 `./ai-worker/.venv/Scripts/python.exe -X utf8 ai-worker/smoke-furniture-test.py`로 실행한다. 샘플 의자 그림을 보내며 성공하면 GLB를 다시 읽어 면과 바닥 위치를 검사한다. `--image 그림.png`로 직접 그린 PNG를 시험할 수 있다.

## 로컬 검증 결과

- RTX 4070 Laptop 8GB, PyTorch 2.6.0+cu124에서 실제 Hunyuan 생성 성공.
- 샘플 의자 PNG → GLB 생성 후 다시 읽어 삼각형과 바닥 Y=0 검사 통과.
- 최초 결과 크기: 가로 약 0.618m · 높이 약 0.800m · 깊이 0.800m.
- 생성 모델은 고밀도일 수 있다. 이번 샘플은 590,544면이며, 여러 가구를 실제 게임에 배치하기 전에는 경량화와 배치 영역 검증을 추가해야 한다.
- 첫 실행에는 모델 다운로드·초기화가 포함된다. 준비된 파이프라인의 샘플 형상 생성 로그는 약 10.4초였으며 전체 응답 시간에는 배경 제거·색상 전사·파일 저장도 포함된다.
- 브라우저에서도 별도 그림을 실제 생성하여 완료 표시, 회전 미리보기, 크기 표시, GLB 다운로드 링크 노출을 확인했다.
