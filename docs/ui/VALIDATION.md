# UI 검증 기록

2026-10-19 · Chrome 실제 브라우저 · 서버 미연결 상태의 로컬 게임

## 통과한 확인

| 항목 | 관찰 결과 |
|---|---|
| 프로덕션 빌드 | `frontend`의 `npm run build` 성공 |
| 변경 파일 형식 | `git diff --check` 오류 없음 |
| 주민 생성 | 이름을 주민증에 즉시 반영하고 종류·털색·옷 색 변경 확인 |
| 사람/동물 분기 | 사람의 피부·머리에서 다람쥐의 털색으로 선택 항목 변경 |
| 3D 미리보기 | 전용 무대에서 실제 선택한 주민 표시, 월드 나무에 가려지지 않음 |
| 빈 이름 | 출발하지 않고 이름 입력 안내 표시 |
| 입장 | `?slot=ui-review`의 별도 브라우저 저장 칸으로 게임 입장 |
| 산책 | WASD 입력 시 첫 산책 안내 숨김 |
| 지도 | 하단 지도 버튼으로 `mapWrap big` 전환과 복귀, `aria-pressed` 변경 |
| 조작법 | 열기·닫기와 `aria-expanded` 변경 |
| 택시 | 검색 입력 초점, 결과 없음 표시, Esc 닫기 |
| 랭킹 | 게임 선택과 서버 연결 불가 안내 표시 |
| 공통 창 키보드 | 마지막 버튼에서 Tab을 누르면 첫 선택 상자로 순환, Esc 후 랭킹 버튼으로 초점 복귀 |
| 화면 너비 | CSS viewport 약 2133px / 433px / 320px 확인, 320px에서 문서 가로 넘침 없음 |
| 콘솔 | 최종 HUD 확인 시 수집된 error 로그 없음 |

브라우저의 기존 확대율 때문에 viewport override 요청값과 CSS px가 달랐다. 위 너비는 페이지에서 관찰한 `innerWidth` 기준이다. 임시 viewport override는 검증 후 해제했다.

## 산출물

후속 콘셉트 반영 검증: CSS viewport 1440×900에서 주민 종류·털색·펼친 옷 색을 선택하고, 선택 상태와 3D 변경을 확인했다. 방향키로 다람쥐에서 양으로 이동 시 `aria-pressed` 변경을 확인했다. 320px 너비에서 종류·털색 선택, 가로 넘침 없음, 출발 버튼이 화면 안에 표시됨, 게임 입장을 확인했다. 선택 영역은 별도 div에서 스크롤하고 출발 버튼과 겹치지 않게 분리했다.

최신 화면은 `scrapbook-resident-desktop.jpg`, `scrapbook-resident-mobile.jpg`, `scrapbook-hud-desktop.jpg`, `scrapbook-hud-mobile.jpg`이다. 아래 파일은 최초 구현 시점의 기록이다.

- `assets/resident-desktop.jpg`: 실제 주민 생성
- `assets/resident-mobile.jpg`: 작은 화면의 신청서
- `assets/resident-320.jpg`: 320px CSS viewport에서 스크롤 가능한 신청서 상단
- `assets/hud-desktop.jpg`, `assets/hud-mobile.jpg`: 실제 HUD
- `assets/ranking-mobile.jpg`: 공통 창과 초점 표시
- `assets/seoul-island-concept.png`: 이미지 생성 도구의 아트 디렉션 보드

## 이번에 검증하지 않은 범위

백엔드를 실행하지 않았으므로 온라인 주민 수·채팅·멀티플레이·서버 저장·실제 랭킹은 검증하지 않았다. 상점 구매·미용실 변경·지하철 탑승·모든 미니게임 23종의 전체 플레이도 이번 검증에 포함하지 않았다. 이들 창은 같은 PanelFrame/CSS를 사용하며 빌드는 통과했으나 각각의 실제 플레이 확인이 추가로 필요하다.

실제 휴대폰의 터치 패드·가상 키보드·안전 영역, 스크린리더 전체 탐색, 모든 노을 시간대는 추가 확인 대상이다. CSS의 동작 축소 설정을 추가했지만 접근성 표준 전체 준수를 인증하는 결과는 아니다.
