# 배틀 상단 바 제거

첨부된 별도 상단 바 전체를 `battle-play.html`에서 제거했다. 그 바에만 연결된 로그인 버튼·로그인 폼·라운드 상태 갱신 코드도 제거했다. 기존 세션 확인과 게스트 진입은 유지한다. 상단 바 존재 여부에 따라 적용되던 42px 오프셋은 더 이상 적용되지 않는다.

Chrome에서 실제 게스트 로비와 무기 화면을 열어 상단 바 부재, 오버레이 top=0, 모바일 가로 넘침 없음을 확인했다. 런타임 예외 0개. [데스크톱](../evidence/remove-battle-launcher-20261109/desktop.png), [모바일](../evidence/remove-battle-launcher-20261109/mobile.png), [검증](../evidence/remove-battle-launcher-20261109/checks.json).

`TEST_TIMEOUT_MS=180000 npm run test:related`: 선택된 516개 파일, 3,157개 통과, 실패·취소·건너뛰기 0개. 최종 프론트 빌드 통과. 기존 번들 경고는 유지된다. 로컬 서버는 유지했다. 로그인된 실제 다인 경기와 배포는 수행하지 않았다.
