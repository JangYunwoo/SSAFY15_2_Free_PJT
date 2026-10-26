# P0 효과음

## 현재 게임 연결 (2026-10-26)

총성은 사용자 제공 MP3로 교체했다. 권총은 `user/pistol.mp3`, 샷건은 `user/shotgun.mp3`, 라이플은 `user/shot_rifle.mp3`로 시작한다. 라이플을 1초 이상 누르면 `user/burst_rifle.mp3`를 한 번 재생하고, 2초 이상 누르면 `user/auto_rifle.mp3`를 반복한다. 모든 총의 재장전은 `user/reload.mp3`다. 정확한 경로·gain·시작점·반복 범위는 manifest.json을 사용한다. 기본 모델과 그림 총에 동일하게 적용한다.

원본 MP3는 수정하지 않았다. 파일별 SHA-256과 확인된 출처 정보는 `user/sources.json`에 기록했다. 사용자 첨부 파일이며 개별 원문 URL·라이선스 증명은 아직 제공되지 않았다. 브라우저 디코딩을 확인했으며 실제 기기에서의 청취 승인은 별도다.

발사·탄약·재장전 시간은 게임 규칙을 따른다. 재장전 녹음은 1.056초이며 전체 장전 애니메이션 길이와는 다르다. 기존 장전 stem은 게임에서 예약하지 않는다. `stop('reload')` 및 반복 태그 취소는 디코딩 대기까지 무효화한다. 사용자 제스처 이후 소리를 활성화한다.

## 기존 합성 음원 보관 내역

아래는 교체 전 합성 WAV의 제작 기록이다. 현재 총성 MP3의 길이·peak 또는 게임의 재장전 연결을 설명하는 값이 아니다. 나머지 발소리·명중·획득·경기 안내음은 기존 합성 녹음을 사용한다.

| ID | 길이s | PCM peak |
|---|---:|---:|
| fire_pistol_01 | 0.160 | 0.620 |
| fire_pistol_02 | 0.160 | 0.620 |
| fire_pistol_03 | 0.160 | 0.620 |
| fire_rifle_01 | 0.110 | 0.620 |
| fire_rifle_02 | 0.110 | 0.620 |
| fire_rifle_03 | 0.110 | 0.620 |
| fire_shotgun_01 | 0.260 | 0.620 |
| fire_shotgun_02 | 0.260 | 0.620 |
| fire_shotgun_03 | 0.260 | 0.620 |
| stems/reload_pistol_handling | 0.150 | 0.620 |
| stems/reload_pistol_mechanism | 0.110 | 0.620 |
| stems/reload_pistol_close | 0.140 | 0.620 |
| reload_pistol | 1.400 | 0.620 |
| stems/reload_rifle_handling | 0.150 | 0.620 |
| stems/reload_rifle_mechanism | 0.110 | 0.620 |
| stems/reload_rifle_close | 0.140 | 0.620 |
| reload_rifle | 2.100 | 0.620 |
| stems/reload_shotgun_handling | 0.150 | 0.620 |
| stems/reload_shotgun_mechanism | 0.110 | 0.620 |
| stems/reload_shotgun_close | 0.140 | 0.620 |
| reload_shotgun | 2.400 | 0.620 |
| empty_click | 0.070 | 0.620 |
| pickup_gun | 0.150 | 0.620 |
| pickup_ammo | 0.150 | 0.620 |
| pickup_heal | 0.180 | 0.620 |
| pickup_upgrade | 0.170 | 0.620 |
| weapon_swap | 0.210 | 0.620 |
| hit_confirm | 0.090 | 0.620 |
| player_hurt | 0.140 | 0.620 |
| eliminate | 0.460 | 0.620 |
| count_tick | 0.100 | 0.620 |
| match_start | 0.350 | 0.620 |
| zone_warning | 0.360 | 0.620 |
| supply_warning | 0.320 | 0.620 |
| supply_spawn | 0.380 | 0.620 |
| result_win | 1.000 | 0.620 |
| result_lose | 1.000 | 0.620 |
| footstep_yard_01 | 0.130 | 0.620 |
| footstep_yard_02 | 0.138 | 0.620 |
| footstep_yard_03 | 0.146 | 0.620 |
| footstep_yard_04 | 0.154 | 0.620 |
| previews/eight_player_mix | 5.000 | 0.236 |
