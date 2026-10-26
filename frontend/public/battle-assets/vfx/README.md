# P0 VFX 사용

9개 RGBA 아틀라스는 각각 동명 JSON의 frames/columns/rows/durationMs/size를 따른다. 프레임별 UV를 선택하고 파일을 매프레임 다시 로드하지 않는다. MeshBasicMaterial transparent/depthWrite=false, depthTest=true가 기본이다. 공용 텍스처는 공유하고 인스턴스의 UV offset만 분리한다. Three.js 검토 구현은 frontend/src/review/effects.js다.

bullet_streak는 길이축 +X, 중심피벗의 얇은 카메라 지향 strip이다. 탄환 경로를 표시할 뿐 충돌하지 않는다. maxDistance는 실제 충돌보다 뒤로 넘지 않도록 제한한다. 샷건6개 궤적은 별도인스턴스다. 첫 예산은 sprite16/탄환64, 수명 만료/취소/dispose 시 즉시 제거한다.

impact_environment는 바닥/벽의 법선에 수직으로 정렬한다. 법선 방향으로 약0.01m 띄우고 환경 재질의 약한 잉크/먼지색을 쓴다. 캐릭터 명중은 서버명중 확정 이후 작은 효과로 표시한다. 밝은/어두운 의상, 사람/동물의 최종 경기 합성은 실제 통합 검수 대상이다.

획득은 총/탄약/회복/칩의 아이콘·라벨을 함께 보여준다. 색만으로 장비 종류를 구분하지 않는다. 회복 취소는 heal 태그 루프를 제거하며 완료 펄스를 재생하지 않는다. 내 피격은 서버 방향 정보가 없으면 무방향 테두리만 표시한다. 효과 약화에서는 테두리 대신 작은 정적 마커/문자 안내를 사용한다. 현재 검토 화면에는 효과 약화·흑백 비교와 수동 효과 버튼이 있다.

zone_current와 zone_next의 README/GLSL을 참고한다. 현재 원은 실선, 다음 원은 점선이라 흑백에서도 구분한다. 보급 비콘은 도색 중심(0,8)에 배치하며 실제 경기 타이머와 분리해 미리본다.
