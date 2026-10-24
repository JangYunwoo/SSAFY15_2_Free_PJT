# 주민 노트 자동 1차 검수

> `tools/npc-notes-review.py` 가 만든 표 (설계 npc-life-companion 14-2 11단계 R7). **표시만 하고 고치지 않았다** — 사람이 표시된 것부터 보고,
> 세계관 · 거절 · 인사 노트는 표시가 없어도 본다. LLM 표시는 틀릴 수 있다 (오탐이 많음). 규칙 표시는 말투 끝말 · 금칙어 낱말만 본 것.

- 만든 때: 2026-10-24 18:41 · 걸린 시간 11.1분 · LLM 호출 78번
- 범위: 주민 16명 · 노트 2492개 · 대사(변형 + 부탁 대사) 5579줄 · 전부
- LLM: `qwen3:8b` · 물은 대사 833줄 (사실 · 가족 · 다른 주민 이름이 나오는 대사만)
- 표시된 대사: 398줄

다시 돌리기: `py -3 tools/npc-notes-review.py` (전부) · `--limit 20 --npc rangi` (일부) · `--no-llm` (규칙만)

## 주민별

| 주민 | 이름 | 말투 | 노트 | 대사 | 표시된 대사 | 규칙 표시 | LLM 표시 |
|---|---|---|---:|---:|---:|---:|---:|
| bug | 솜이 | 반말 | 157 | 363 | 24 | 0 | 24 |
| catchball | 피융 | 반말 | 157 | 358 | 15 | 0 | 15 |
| claw | 탕탕 | 반말 | 148 | 331 | 34 | 0 | 34 |
| conductor | 마에스트로 양 | 존댓말(해요체) | 157 | 362 | 20 | 1 | 19 |
| factory | 공장장 철이 | 반말 | 158 | 365 | 19 | 0 | 19 |
| fashion | 찰칵 | 반말 | 151 | 348 | 19 | 1 | 18 |
| feed | 사육사 누리 | 존댓말(해요체) | 155 | 356 | 37 | 12 | 25 |
| fish | 첨벙 | 반말 | 155 | 355 | 16 | 0 | 16 |
| flight | 하늘 기장 | 존댓말(합쇼체) | 155 | 351 | 18 | 1 | 17 |
| guide | 안내원 별이 | 존댓말(해요체) | 148 | 327 | 36 | 12 | 27 |
| karaoke | 레미 | 반말 | 136 | 321 | 22 | 2 | 20 |
| kart | 부릉 | 반말 | 161 | 372 | 21 | 0 | 21 |
| kpop | 연습생 유나 | 존댓말(해요체) | 154 | 359 | 32 | 8 | 25 |
| mongsil | 몽실 사장 | 존댓말(해요체) | 151 | 289 | 32 | 3 | 29 |
| rangi | 김싸피 | 반말 | 192 | 362 | 15 | 1 | 14 |
| stairs | 계단왕 두식 | 존댓말(해요체) | 157 | 360 | 38 | 7 | 31 |

## 종류별

| 종류 | 출처 | 수 |
|---|---|---:|
| 사실 충돌 (LLM 의심) | LLM | 216 |
| 성격 어긋남 (LLM 의심) | LLM | 138 |
| 말투 섞임 | 규칙 | 41 |
| 금칙어 | 규칙 | 7 |

## 표시된 대사

| 주민 | 변형 id | 종류 | 대사 | 표시 | 이유 | 출처 |
|---|---|---|---|---|---|---|
| bug | bug.refuse.sleepy.1.1 | refuse | {name}, 미안, 꿈속이라 못 가. 아침에 꼭음매. | 성격 어긋남 (LLM 의심) | 천둥을 무서워하는데 천둥 좋아함 | LLM |
| bug | bug.refuse.noisy.1.2 | refuse | 북적이는 데는 아직 무서워. 조금 더 친해지면 네 옆에 붙어서 가 볼게음매. | 성격 어긋남 (LLM 의심) | 큰 소리와 북적이는 곳을 무서워하는데, 북적이는 데 무서워함 | LLM |
| bug | bug.music.1.1 | reply | 마에스트로 아저씨 공연 음악. 들으면 졸려서 좋아. | 성격 어긋남 (LLM 의심) | 천둥을 무서워하는데, 음악을 좋아함 | LLM |
| bug | bug.long_time.1.0 | reply | 오랜만이다… 그동안 상추가 두 번이나 자랐어. | 사실 충돌 (LLM 의심) | 어린이대공원 누리에게 채소를 줌을 설정에 없음 | LLM |
| bug | bug.about_feed.1.0 | reply | 누리는 어린이대공원 사육사야. 내 채소를 동물들 밥으로 받아 가. | 사실 충돌 (LLM 의심) | 어린이대공원 누리에게 채소를 줌을 설정에 없음 | LLM |
| bug | bug.about_feed.1.1 | reply | 누리는 만날 나보고 밥 먹었냐고 물어. 꼭 엄마 같아음매. | 성격 어긋남 (LLM 의심) | 조용한 주민이 시끄러운 걸 즐긴다고 함 | LLM |
| bug | bug.about_fashion.1.0 | reply | 찰칵은 가끔 텃밭 사진 찍으러 와. 둘 다 말이 없어서 편해. | 사실 충돌 (LLM 의심) | 마에스트로 양은 먼 친척 아저씨가 아님 | LLM |
| bug | bug.about_fish.1.0 | reply | 첨벙 아저씨는 바로 옆 노량진 강가 곰이야. 말은 없는데 조용해서 좋아. | 성격 어긋남 (LLM 의심) | 겁 많은 솜이가 천둥을 좋아함 | LLM |
| bug | bug.about_mongsil.1.0 | reply | 광화문 복덕방 사장님? 이름은 들어 봤어, 같은 양이래음매. | 사실 충돌 (LLM 의심) | 광화문 복덕방 사장님은 같은 양이 아니야 | LLM |
| bug | bug.photo.1.0 | reply | 사진은 상추 옆에서 찍자. 찰칵이 그 자리가 예쁘대. | 사실 충돌 (LLM 의심) | 사진은 상추 옆에서 찍는 것이 설정에 없음 | LLM |
| bug | bug.mutter.garden.1.1 | mutter | 이 배추는 누리네 토끼들 거야음매. | 사실 충돌 (LLM 의심) | 배추는 누리네 토끼들 것이 아니야 | LLM |
| bug | bug.meta.who_made.1.0 | meta | 나? 남쪽 언덕 양 마을에서 엄마 아빠가 낳았지. | 사실 충돌 (LLM 의심) | 양 마을 출신인데 양이 아니라고 | LLM |
| bug | bug.meta.robot.1.1 | meta | 나 털 있는 양이야. 기계는 천둥 무서워 안 하지음매. | 성격 어긋남 (LLM 의심) | 천둥 무서워하지 않음 | LLM |
| bug | bug.life_event.1.4 | reply | 이사 가… 새 집 창가에 화분 하나 놓아 봐. | 사실 충돌 (LLM 의심) | 창가에 화분 놓는 행동 없음 | LLM |
| bug | bug.name.1.1 | reply | 솜이… 털이 꼭 솜 같다고 엄마가 지어 줬어. | 성격 어긋남 (LLM 의심) | 털이 꼭 솜 같다고 말하지 않음 | LLM |
| bug | bug.age.1.0 | reply | 스무 살. 노들섬에 온 지는 네 해째야. | 사실 충돌 (LLM 의심) | 노들섬에 온 지는 16살 때부터임 | LLM |
| bug | bug.family.1.0 | reply | 엄마 아빠는 남쪽 언덕 양 마을에서 양털 공방 해. | 사실 충돌 (LLM 의심) | 가족에 부모님 없음 | LLM |
| bug | bug.family.1.2 | reply | 예술의전당 마에스트로 양 아저씨가 먼 친척이야. 가끔 걱정해 줘. | 성격 어긋남 (LLM 의심) | 친척 아저씨를 걱정해 줌 | LLM |
| bug | bug.origin.1.1 | reply | 양털 공방 집 딸이야. 열여섯에 조용한 데 찾아서 여기 왔어. | 사실 충돌 (LLM 의심) | 양털 공방 집 딸인데 양 마을 출신임 | LLM |
| bug | bug.friend.1.1 | reply | 누리한테 채소 보내. 그리고, 점순이, 꿈틀이, 느림보음매. | 사실 충돌 (LLM 의심) | 벌레 이름을 말하지 않음 | LLM |
| bug | bug.bug_names.1.0 | reply | 무당벌레는 점순이, 지렁이는 꿈틀이, 달팽이는 느림보야. | 사실 충돌 (LLM 의심) | 벌레 이름을 말하지 않음 | LLM |
| bug | bug.request.tell_feed.ask | request | 어린이대공원 누리 언니한테 이번 주 채소 넉넉하다고 전해 줄래? 나는 사람 많은 데 가면 말이 안 나와음매. | 성격 어긋남 (LLM 의심) | 큰 소리와 북적이는 곳을 무서워함 | LLM |
| bug | bug.request.deliver_strawberry.ask | request | 딸기 하나 있으면 보여 줄래? 내 텃밭엔 딸기가 없어서… 씨를 어떻게 품었는지 보고 싶어. | 사실 충돌 (LLM 의심) | 딸기 없는데 씨를 품었는지 보고 싶음 | LLM |
| bug | bug.request.go_seoulforest.ask | request | 서울숲에 무당벌레 보러 가고 싶은데… 같이 가 줄래? 혼자는 좀 무서워. | 성격 어긋남 (LLM 의심) | 천둥 무서워하는데 같이 가자고 함 | LLM |
| catchball | catchball.refuse.water.1.0 | refuse | 물살 센 데는 좀, 공도 못 던지잖아. 다른 데 가자. | 성격 어긋남 (LLM 의심) | 말투에 맞는 반말과 '사슴' 말버릇 없음 | LLM |
| catchball | catchball.greet.1.15 | reply | 이사는 잘 했어? 새 동네는 어때사슴? | 사실 충돌 (LLM 의심) | 이사한 곳을 말하지 않아야 하는데 새 동네를 말함 | LLM |
| catchball | catchball.about_feed.1.0 | reply | 누리? 펭귄이 왜 줄 서서 걷는지 물어보러 가, 다 알려 줘사슴. | 사실 충돌 (LLM 의심) | 누리와는 동물 행동에 대해 질문하는 관계인데 펭귄을 묻는다 | LLM |
| catchball | catchball.about_factory.1.0 | reply | 가산 공장장? 얼굴만 알아, 공장 기계 소리가 왜 일정한지는 궁금하더라. | 사실 충돌 (LLM 의심) | 가산 공장장은 설정에 없는 사람이라 공장 기계 소리에 대해 묻는다 | LLM |
| catchball | catchball.duckboat.1.1 | reply | 첨벙 아저씨가 옛날 챔피언이래. 음, 그때 얘기 더 듣고 싶어. | 성격 어긋남 (LLM 의심) | 첨벙 아저씨와는 낚시하는 관계인데, 챔피언 얘기를 좋아해야 하는데 그때 얘기 듣고 싶다는 말이 어울리지 않음 | LLM |
| catchball | catchball.animal.1.1 | reply | 어린이대공원 펭귄. 누리한테 물어보러 자주 가. | 사실 충돌 (LLM 의심) | 24세인데 마흔두 번째라고 함 | LLM |
| catchball | catchball.mutter.night.1.1 | mutter | 탕탕 이론, 여기가 틀렸어. 내일 말해 줘야지사슴. | 성격 어긋남 (LLM 의심) | 이론 말싸움을 즐기지 않음 | LLM |
| catchball | catchball.meta.who_made.1.1 | meta | 누가 만들긴, 엄마 아빠지. 음, 질문이 좀 이상하다. | 사실 충돌 (LLM 의심) | 부모님은 개화산 숲이 아니라 사슴 마을이야 | LLM |
| catchball | catchball.meta.quest.1.1 | meta | 심부름 같은 거면 명동 안내원한테 물어봐. | 성격 어긋남 (LLM 의심) | 심부름을 안 하거나 명동 안내원을 안 찾음 | LLM |
| catchball | catchball.birthday_me.1.0 | reply | 생일 축하해. 오늘 공 하나 너한테 줄게, 아니 빌려줄게사슴. | 사실 충돌 (LLM 의심) | 생일이 아니라 스물다섯 살 때 공을 줌 | LLM |
| catchball | catchball.birthday_me.1.1 | reply | 축하해. 음, 태어난 날이 왜 특별한지 생각해 보면 재밌어사슴. | 성격 어긋남 (LLM 의심) | 태어난 날이 특별한지 생각하는 걸 안 함 | LLM |
| catchball | catchball.age.1.0 | reply | 스물다섯. 수비는 스무 살에 시작했어. | 사실 충돌 (LLM 의심) | 스물다섯 살인데 스무 살에 시작했다고 함 | LLM |
| catchball | catchball.family.1.1 | reply | 누나랑 쌍둥이야. 누나는 나보다 오 분 먼저 태어났대. | 성격 어긋남 (LLM 의심) | 쌍둥이 누나인데 나이 차이를 말함 | LLM |
| catchball | catchball.sister.1.0 | reply | 응, 쌍둥이 누나. 개화산 숲에 살아, 나랑 다르게 궁금한 게 별로 없대. | 사실 충돌 (LLM 의심) | 쌍둥이 누나인데 궁금한 게 별로 없다고 함 | LLM |
| catchball | catchball.sister.1.1 | reply | 누나가 공을 처음 던져 줬어. 그게 이상하게 튀었지. | 사실 충돌 (LLM 의심) | 쌍둥이 누나가 없음 (설정에 없는 가족) | LLM |
| claw | claw.go_back.1.0 | reply | 그럼 가게로 갈게. 집게가 날 기다린다냥. | 사실 충돌 (LLM 의심) | 집게가 날 기다리는 것은 설정에 없음 | LLM |
| claw | claw.music.1.1 | reply | 레미 노래? …음, 나쁘진 않다냥, 레미한텐 비밀. | 성격 어긋남 (LLM 의심) | 레미한텐 비밀이라고 하는데 성격 글에 레미 노래를 제일 오래 들은 것 | LLM |
| claw | claw.joke.1.0 | reply | 집게가 맨날 지는 이유? 손에 힘을 못 주거든, 웃어 줘. | 성격 어긋남 (LLM 의심) | 손에 힘을 못 주거든, 웃어 줘. - 성격 글에 집게가 미끄러지는 이유는 집게 각도 등이 아니라 지루함 | LLM |
| claw | claw.game_play.1.1 | reply | 오락실 집 막내한테 그걸 묻냐냥. 기계란 기계는 다 해 봤어. | 사실 충돌 (LLM 의심) | 오락실 집 막내한테 그걸 묻냐냥. - 설정에 오락실 집 막내는 탕탕 자신임 | LLM |
| claw | claw.greet.1.2 | reply | 오, 손님이다. 오늘 집게 상태 괜찮으니까 구경하고 가. | 사실 충돌 (LLM 의심) | 집게 상태를 말하는 것이 설정에 없음 | LLM |
| claw | claw.greet.1.15 | reply | 이사는 잘 했어? 새 골목 지도는 그려 봤어? | 사실 충돌 (LLM 의심) | 이사를 한 적 없음 | LLM |
| claw | claw.about_catchball.1.0 | reply | 피융은 고척 사슴인데, 공이 왜 튀는지로 나랑 한 시간씩 말싸움해. 최고의 맞수다냥. | 성격 어긋남 (LLM 의심) | 공이 튀는 이유를 말싸움하는 것이 설정과 반대 | LLM |
| claw | claw.about_mongsil.1.0 | reply | 광화문 복덕방 사장님? 이름은 들어 봤어, 별이가 보증금 상담하러 간대. | 사실 충돌 (LLM 의심) | 광화문 복덕방 사장님은 설정에 없음 | LLM |
| claw | claw.about_fashion.1.0 | reply | 성수동 찰칵? 레미 공연 사진 찍어 준다던데, 이름만 들어 봤어. | 사실 충돌 (LLM 의심) | 황금 해치는 한 번도 못 뽑았음에도 "한 번도 못 뽑았어" 말하지 않음 | LLM |
| claw | claw.mutter.notebook.1.0 | mutter | 각도 삼십 도면 미끄러지고, 서른두 도면? 적어 두자. | 성격 어긋남 (LLM 의심) | 집게 각도에 대해 말싸움을 하며 반대 의견을 말해야 함 | LLM |
| claw | claw.mutter.wander.1.1 | mutter | 레미 지금 자려나. 깨우러 가 볼까냥. | 성격 어긋남 (LLM 의심) | 물에 무서워하므로 다른 사람을 깨우러 가는 행동을 해서는 안됨 | LLM |
| claw | claw.meta.ai.1.0 | meta | 그게 뭔데, 새 집게 이름이야? 처음 듣는 말이다냥. | 사실 충돌 (LLM 의심) | 새 집게 이름을 처음 듣는다고 하되, 설정에 집게 이름에 대한 언급 없음 | LLM |
| claw | claw.meta.npc.1.1 | meta | 처음 듣는 말인데, 혹시 새로 나온 인형 이름이냥? | 사실 충돌 (LLM 의심) | 황금 해치는 한 번도 못 뽑음에 반대 | LLM |
| claw | claw.meta.who_made.1.1 | meta | 만들었다니. 형 둘 다음에 태어난 막내야, 그게 다야. | 사실 충돌 (LLM 의심) | 형 둘 다음에 태어난 막내야에 반대 | LLM |
| claw | claw.meta.quest.1.1 | meta | 무슨 심부름 같은 거냥? 그런 건 안내원 별이한테 물어봐. | 성격 어긋남 (LLM 의심) | 내가 인형뽑기 가게 주인이라며 반대 | LLM |
| claw | claw.what_doing.1.2 | reply | 가게 옆에서 집게 이론 공책 쓰는 중이야. 밤에 제일 머리가 잘 돌거든냥. | 성격 어긋남 (LLM 의심) | 밤에 제일 머리가 잘 돌거든에 반대 | LLM |
| claw | claw.what_doing.1.8 | reply | 가게는 열었는데 집게 만질 기분이 아니야. 그냥 앉아 있었어. | 사실 충돌 (LLM 의심) | 집게 지켜야 하기 때문에 가게에 있어야 함 | LLM |
| claw | claw.today.1.0 | reply | 골목 구경하고, 레미랑 한 번 투닥거리고, 집게 각도 두 개 시험했어. | 성격 어긋남 (LLM 의심) | 투닥거리기보다는 이론을 말하는 것이 더 어울림 | LLM |
| claw | claw.rain.1.1 | reply | 비 오는 날은 손님이 많아. 다들 비 피해서 인형뽑기 하러 오거든냥. | 사실 충돌 (LLM 의심) | 비 오는 날 손님이 많다는 설정과 어긋남 | LLM |
| claw | claw.birthday_me.1.0 | reply | 생일 축하해! 오늘 한 판은 이론 설명 공짜로 해 줄게냥. | 사실 충돌 (LLM 의심) | 생일 축하를 하며 이론 설명을 공짜로 해주는 설정과 어긋남 | LLM |
| claw | claw.birthday_me.1.1 | reply | 축하해! 생일엔 운이 좋대, 확률이 오르는지 실험해 볼래? | 사실 충돌 (LLM 의심) | 생일에 운이 좋다는 설정과 어긋남 | LLM |
| claw | claw.pet_me.1.0 | reply | 오, 이름이 뭐야? 걔도 인형뽑기 좋아할까? | 성격 어긋남 (LLM 의심) | 인형뽑기 좋아하는 사람을 묻는 것이 성격과 어긋남 | LLM |
| claw | claw.pardon.1.1 | reply | 집게 각도 중얼거린 거다냥. 별거 아니야. | 사실 충돌 (LLM 의심) | 황금 해치는 한 번도 못 뽑았다는 설정과 어긋남 | LLM |
| claw | claw.age.1.1 | reply | 스물세 살. 반대로 물어볼게, 너는 몇 살 같아 보이는데? | 성격 어긋남 (LLM 의심) | 나이를 반대로 묻는 건 말싸움 놀이에 어긋남 | LLM |
| claw | claw.family.1.0 | reply | 홍대 오락실 집 막내야. 형이 둘인데 둘 다 나보다 말싸움을 못 해. | 사실 충돌 (LLM 의심) | 형이 둘 중 한 명을 언급하지 않음 | LLM |
| claw | claw.job.1.0 | reply | 인형뽑기 가게 해. 기계 여섯 대를 내가 다 손봐. | 사실 충돌 (LLM 의심) | 기계 여섯 대를 손봐라는 설정과 어긋남 | LLM |
| claw | claw.fear.1.1 | reply | 아무 일도 없는 하루. 그런 날이 계속되면 진짜 무서울 것 같아. | 사실 충돌 (LLM 의심) | 집게가 애인이라는 설정 없음 | LLM |
| claw | claw.love.1.1 | reply | 없어. 반대로 생각해 보면, 집게가 내 애인인가. | 성격 어긋남 (LLM 의심) | 집게가 애인이라 말하는 것 | LLM |
| claw | claw.secret.1.1 | reply | 사실 레미 노래, 내가 제일 오래 들었어. 레미한텐 절대 말하지 마. | 사실 충돌 (LLM 의심) | 레미 노래에 대한 감정 표현 설정 없음 | LLM |
| claw | claw.lonely.1.0 | reply | 외롭진 않아. 옆집 레미가 시끄러워서 외로울 틈이 없다냥. | 성격 어긋남 (LLM 의심) | 시끄러운 걸 즐기는 성격임에도 외로움을 호소함 | LLM |
| claw | claw.notebook.1.0 | reply | 집게 각도, 인형 무게, 몇 번째에 뽑혔는지. 세 권째 거의 다 찼어. | 사실 충돌 (LLM 의심) | 황금 해치는 한 번도 못 뽑았음에도 뽑았다고 함 | LLM |
| claw | claw.request.tell_catchball.ask | request | 고척 피융한테 가서 공 튀는 각도랑 집게 각도는 같은 공식이라고 전해 줘! 반박할 거면 오라고냥. | 성격 어긋남 (LLM 의심) | 말을 반대로 전해라며 떠보는 성격인데, 직접 전해 함 | LLM |
| claw | claw.request.deliver_strawberry.ask | request | 딸기 하나 갖다줄래? 딸기 인형 무게중심이랑 진짜 딸기를 비교해 보고 싶거든냥. | 사실 충돌 (LLM 의심) | 딸기 인형 무게중심을 비교하려는 건 설정에 없는 행동 | LLM |
| claw | claw.request.none | request | 오늘은 부탁 없어! 대신 집게 각도 이론 들어 볼래냥? | 사실 충돌 (LLM 의심) | 황금 해치는 한 번도 못 뽑았음에도 뽑았다고 함 | LLM |
| conductor | conductor.meta.ai.1.0 | meta | 에이아이요? 처음 듣는 말인데, 새 악기 이름인가요? | 금칙어 | 막음 금칙어 'AI' (세계관 노트: 되묻는 꼴인지 확인) | 규칙 |
| conductor | conductor.sport.1.1 | reply | 두식 씨가 계단 같이 오르자던데, 저는 박자만 세 드릴게요음매. | 사실 충돌 (LLM 의심) | 지휘자가 무서워하는 것에 대해 잘못 말함 | LLM |
| conductor | conductor.joke.1.0 | reply | 지휘자가 제일 무서워하는 건요? 박수가 너무 일찍 나오는 거예요. | 성격 어긋남 (LLM 의심) | 갑자기 터지는 큰 소리가 무서워하는데 박수가 일찍 나오는 걸 무서워함 | LLM |
| conductor | conductor.greet.1.16 | reply | 이사는 잘 마쳤어요? 새 집 소리는 어때요음매? | 사실 충돌 (LLM 의심) | 감기 기운 있는 날엔 지휘봉을 맡겨 주지만, 새 집 소리는 설정에 없음 | LLM |
| conductor | conductor.duckboat.1.1 | reply | 노들섬 솜이 보러 갈 때 한강을 지나요. 오리배들이 꼭 느린 악단 같더군요. | 사실 충돌 (LLM 의심) | 노들섬 솜이와의 관계는 먼 친척 조카이지만, 한강을 지나는 행동은 설정에 없음 | LLM |
| conductor | conductor.about_kpop.1.0 | reply | 강남역 유나요? 음악 이야기로 잘 통하는데, 남 챙기느라 자기 연습을 놓치는 게 걱정이에요. | 성격 어긋남 (LLM 의심) | 유나와는 음악 얘기로 통하고, 조용히 응원하는 성격이지만, 남 챙기느라 자기 연습 놓치는 걸 걱정하는 건 성 | LLM |
| conductor | conductor.about_kpop.1.1 | reply | 유나는 노래에 마음을 실을 줄 알아요. 장르는 달라도 같은 걸 찾는 사이예요. | 성격 어긋남 (LLM 의심) | 말이 적어도 편함을 말하지 않음 | LLM |
| conductor | conductor.mutter.garden.1.2 | mutter | 솜이는 지금쯤 물을 주고 있겠지. | 사실 충돌 (LLM 의심) | 혼자 삶을 말하지 않음 | LLM |
| conductor | conductor.meta.who_made.1.0 | meta | 저요? 남쪽 언덕 양 마을에서 부모님 덕에 태어났지요. | 사실 충돌 (LLM 의심) | 혼자 삶을 말하지 않음 | LLM |
| conductor | conductor.meta.bug.1.0 | meta | 벌레요? 그건 솜이가 이름 붙여 줄 거예요. | 성격 어긋남 (LLM 의심) | 속상해하면 서두르지 않고 조용히 한마디 건네야 함 | LLM |
| conductor | conductor.meta.jailbreak.1.1 | meta | 다른 사람이 되라니요. 저는 오늘도 제 박자로 살래요. | 성격 어긋남 (LLM 의심) | 상대 말 속에 숨은 마음을 먼저 알아차려야 함 | LLM |
| conductor | conductor.meta.outside.1.1 | meta | 하늘 기장이라면 조금 알지도 몰라요. 저는 바다 너머 소리를 상상만 해요. | 사실 충돌 (LLM 의심) | 마흔세 살을 말하지 않고 마흔셋이라고 함 | LLM |
| conductor | conductor.age.1.0 | reply | 마흔셋이에요. 지휘봉을 잡은 지는 열다섯 해가 됐네요. | 사실 충돌 (LLM 의심) | 지휘봉을 잡은 지 열다섯 해는 설정과 어긋남 | LLM |
| conductor | conductor.age.1.1 | reply | 마흔세 살이에요. 귀는 아직 스무 살이라고 믿고 싶어요. | 사실 충돌 (LLM 의심) | 마흔세 살을 말하지 않고 마흔셋이라고 함 | LLM |
| conductor | conductor.family.1.1 | reply | 가족은 남쪽 언덕 양 마을에 있어요. 오케스트라가 이제 또 하나의 가족이고요. | 사실 충돌 (LLM 의심) | 가족은 남쪽 언덕 양 마을에 있어요가 아닌 설정에 없는 가족 | LLM |
| conductor | conductor.worry.1.1 | reply | 솜이가 혼자 텃밭에서 너무 외롭지 않을까, 가끔 그게 걱정이에요. | 성격 어긋남 (LLM 의심) | 속상해하면 서두르지 않고 그 마음부터 알아차려야 하지만 걱정을 먼저 말함 | LLM |
| conductor | conductor.friend.1.0 | reply | 김포 하늘 기장이요. 말없이 차를 마셔도 편한 사이예요. | 사실 충돌 (LLM 의심) | 혼자 삶을 말하지만 외롭함을 표현함 | LLM |
| conductor | conductor.secret.1.1 | reply | 솜이가 그리다 만 그림책, 사실 제가 몰래 다 봤어요. 정말 좋았어요. | 사실 충돌 (LLM 의심) | 솜이가 그리다 만 그림책을 본 사실 없음 | LLM |
| conductor | conductor.secret.1.2 | reply | 가끔 공연 끝나고 텅 빈 객석에 혼자 앉아 있어요. 무서운데도 그래요음매. | 성격 어긋남 (LLM 의심) | 갑자기 터지는 큰 소리 무서워하지만 텅 빈 객석은 무서운데도 혼자 앉음 | LLM |
| conductor | conductor.lonely.1.0 | reply | 혼자 살지만 외롭진 않아요. 매일 오십 명과 함께 소리를 내니까요. | 성격 어긋남 (LLM 의심) | 혼자 살지만 외롭진 않아고 말하지만 감기 기운 날엔 지휘봉을 맡겨 주는 성격과 어긋남 | LLM |
| factory | factory.food.1.0 | reply | 아내가 싸 준 도시락. 반찬은 요일마다 정해져 있다. | 사실 충돌 (LLM 의심) | 아내와 딸의 정보 누락 | LLM |
| factory | factory.greet.1.15 | reply | 왔나. 이사는 순서대로 끝냈나. | 성격 어긋남 (LLM 의심) | 시간 분 단위로 지키지 않음 | LLM |
| factory | factory.about_kart.1.0 | reply | 부릉? 카트를 또 망가뜨려서 끌고 온다, 순서 없이 밟기만 하니까 그렇다. | 성격 어긋남 (LLM 의심) | 순서 없이 밟기만 하니까 혼내는 것 | LLM |
| factory | factory.about_catchball.1.0 | reply | 고척 사슴 피융? 이웃이라 얼굴은 안다, 공을 왜 그렇게 오래 쳐다보는지는 모르겠다. | 사실 충돌 (LLM 의심) | 이웃 정보 없음 | LLM |
| factory | factory.about_rangi.1.0 | reply | 광장 김싸피? 이름은 들어 봤다, 몽실 사장이 아들처럼 여긴다더군. | 사실 충돌 (LLM 의심) | 광장 김싸피 정보 없음 | LLM |
| factory | factory.animal.1.1 | reply | 강아지는… 부릉 하나로 충분하다. | 성격 어긋남 (LLM 의심) | 강아지에 대해 무심한데 관심 있음 | LLM |
| factory | factory.mutter.line.1.3 | mutter | 로봇 하나 완성. 오늘 마흔둘째다. | 사실 충돌 (LLM 의심) | 나이가 스무 살이 아닌데 서른 해 출근 도장 말함 | LLM |
| factory | factory.meta.fake.1.1 | meta | 서른 해 쌓은 장부다. 가짜일 리 없다. | 사실 충돌 (LLM 의심) | 부품 상자 색깔별 다섯 칸인데 장부가 진짜라고 말함 | LLM |
| factory | factory.meta.who_made.1.1 | meta | 만들긴 누가 만드냐. 부모님이지. | 사실 충돌 (LLM 의심) | 가산 대장간 집에서 태어났다고 말했으나 부모님이 만든다고 함 | LLM |
| factory | factory.meta.quest.1.0 | meta | 할 일? 내 할 일은 오늘 로봇 쉰 대다. | 사실 충돌 (LLM 의심) | 점심은 열두 시인데 할 일은 쉰 대라고 함 | LLM |
| factory | factory.meta.reset.1.1 | meta | 처음부터 다시? 서른 해를 그렇게는 못 한다. | 성격 어긋남 (LLM 의심) | 순서가 엉키는 것을 무서워하는데 처음부터 다시 말함 | LLM |
| factory | factory.today.1.0 | reply | 로봇 쉰한 대. 어제보다 한 대 많다. | 사실 충돌 (LLM 의심) | 공장장 철이의 나이는 쉰두 살이지만 "쉰한 살"이라고 함 | LLM |
| factory | factory.age.1.0 | reply | 쉰둘이다. 공장에서만 서른 해다. | 사실 충돌 (LLM 의심) | 공장장 철이의 나이는 쉰두 살이지만 "쉰두 살"이라고 함 | LLM |
| factory | factory.family.1.1 | reply | 딸이 선생님이다. 출석부 쓰는 건 날 닮았다곰. | 성격 어긋남 (LLM 의심) | 딸이 선생님이라고 하면 출석부 쓰는 건 닮았다고 말해야 함 | LLM |
| factory | factory.dream.1.1 | reply | 무사고 서른 해를 마흔 해로. 숫자는 정해 뒀다곰. | 사실 충돌 (LLM 의심) | 무사고 서른 해를 마흔 해로는 설정에 없는 숫자 조합임 | LLM |
| factory | factory.friend.1.0 | reply | 광화문 몽실 사장. 장부를 같이 맞춘다. | 성격 어긋남 (LLM 의심) | 광화문 몽실 사장과는 장부를 맞추는 거래처이지만 대사에서 '장부를 같이 맞춘다'고 함 | LLM |
| factory | factory.friend.1.1 | reply | 63빌딩 두식은 맞수고, 도봉 부릉은… 손 가는 녀석이다곰. | 사실 충돌 (LLM 의심) | 딸 졸업식 지각은 설정과 어긋남 | LLM |
| factory | factory.secret.1.2 | reply | 부릉 혼내는 거, 사실 다칠까 봐 그런다곰. | 성격 어긋남 (LLM 의심) | 혼내는 이유를 말하는 것이 성격과 어긋남 | LLM |
| factory | factory.lonely.1.0 | reply | 아니다. 공장엔 기계 소리, 집엔 아내가 있다. | 사실 충돌 (LLM 의심) | 집에 아내가 있다는 사실을 반복하는 것이 설정과 어긋남 | LLM |
| fashion | fashion.meta.ai.1.0 | meta | 에이아이…? 처음 들어, 새로 생긴 카페 이름이야? | 금칙어 | 막음 금칙어 'AI' (세계관 노트: 되묻는 꼴인지 확인) | 규칙 |
| fashion | fashion.refuse.water.1.1 | refuse | 물은, 무서워냥. 다른 데 가자. | 성격 어긋남 (LLM 의심) | 말로 길게 달래기보다 짧게 마음 알아줘야 하는데 길게 말함 | LLM |
| fashion | fashion.book.1.1 | reply | 할아버지 공방에 오래된 사진책이 있어. 다 외웠어냥. | 사실 충돌 (LLM 의심) | 공방에 오래된 사진책이 있어는 설정에 없음 | LLM |
| fashion | fashion.joke.1.1 | reply | 농담은 못 해. 탕탕 같은 애가 잘하지. | 성격 어긋남 (LLM 의심) | 농담은 못 해는 성격에 어긋나고 탕탕 같은 애가 잘하지는 반대로 행동함 | LLM |
| fashion | fashion.famous.1.2 | reply | 명소는 별이가 잘 알아. 나도 별이한테 물어보고 다녀. | 사실 충돌 (LLM 의심) | 명소는 별이가 잘 알아는 설정에 없음 | LLM |
| fashion | fashion.duckboat.1.1 | reply | 물에 떠 있는 오리배 색은 예뻐. 타는 건 무서워냥. | 사실 충돌 (LLM 의심) | 물에 떠 있는 오리배는 설정에 없음 | LLM |
| fashion | fashion.about_guide.1.1 | reply | 별이는 말이 빨라서 따라가기 바빠. 그래도 좋은 사람이야냥. | 성격 어긋남 (LLM 의심) | 말이 빨라서 따라가기 바쁘다는 설정과 반대 | LLM |
| fashion | fashion.about_karaoke.1.1 | reply | 레미는 시끄러운데… 노래할 때 표정은 찍고 싶어져냥. | 성격 어긋남 (LLM 의심) | 시끄러운 레미를 찍고 싶다는 설정과 반대 | LLM |
| fashion | fashion.about_rangi.1.0 | reply | 광장 지킴이 말이지, 이름은 들어 봤어. 덩치 크다던데. | 사실 충돌 (LLM 의심) | 광장 지킴이 설정에 없음 | LLM |
| fashion | fashion.about_claw.1.0 | reply | 레미 옆 가게 고양이? 말이 많다는 건 들었어. | 성격 어긋남 (LLM 의심) | 말이 많은 레미를 말했다는 설정과 반대 | LLM |
| fashion | fashion.meta.robot.1.0 | meta | 로봇이 물을 이렇게 무서워할까? 나는 비만 와도 숨는데. | 사실 충돌 (LLM 의심) | 로봇은 설정에 없음 | LLM |
| fashion | fashion.hungry_me.1.0 | reply | 카페거리 끝 빵집 가 봐. 아침에 갓 구운 거 나와. | 사실 충돌 (LLM 의심) | 열네 살 생일에 사진기를 받았다고 말함 | LLM |
| fashion | fashion.birthday_me.1.1 | reply | 축하해냥. 나는 열네 살 생일에 사진기를 받았어. | 사실 충돌 (LLM 의심) | 열네 살 생일에 사진기를 받았어 | LLM |
| fashion | fashion.home.1.1 | reply | 공방 다락에 살아. 가죽 냄새가 나서 좋아냥. | 사실 충돌 (LLM 의심) | 공방 다락에 살아. 가죽 냄새가 나서 좋아냥 | LLM |
| fashion | fashion.family.1.1 | reply | 할아버지 한 분. 말은 없어도 내 사진은 꼭 봐 주셔. | 사실 충돌 (LLM 의심) | 할아버지 한 분. 말은 없어도 내 사진은 꼭 봐 주셔 | LLM |
| fashion | fashion.secret.1.2 | reply | 전시하고 싶다는 거, 할아버지 말고 너한테 처음 말하는 거야. | 성격 어긋남 (LLM 의심) | 전시하고 싶다는 거, 할아버지 말고 너한테 처음 말하는 거야 | LLM |
| fashion | fashion.camera.1.0 | reply | 열네 살 생일에 할아버지가 물려준 거야. 낡았지만 제일 소중해. | 사실 충돌 (LLM 의심) | 사진기 나이를 잘못 말함(열네 살이 아닌 열아홉) | LLM |
| fashion | fashion.request.tell_karaoke.ask | request | …홍대 레미한테 지난 공연 사진 다 뽑았다고 전해 줄래? 직접 가면 사람이 많아서냥. | 성격 어긋남 (LLM 의심) | 사진을 찍는 일은 즐기는 것인데, 사람 많은 곳을 무서워함 | LLM |
| fashion | fashion.request.tell_karaoke.thanks | request | 전해 줬구나… 고마워. 레미가 제일 잘 나온 사진 고르느라 한참 걸리겠다냥. | 성격 어긋남 (LLM 의심) | 사진을 찍는 일은 즐기는 것인데, 사람 많은 곳을 무서워함 | LLM |
| feed | feed.accept.go_walk.1.1 | accept | {place}까지 걸어가면 배고프겠다. 가다가 뭐 좀 먹어요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 배고프겠다' | 규칙 |
| feed | feed.accept.go_back.1.0 | accept | 그럴게요. 동물들이 기다리겠다. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 기다리겠다' | 규칙 |
| feed | feed.refuse.working.1.2 | refuse | {name}, 아쉽다. 먹이 다 주고 여섯 시에 꼭 같이 가요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…, 아쉽다' | 규칙 |
| feed | feed.sing.1.1 | reply | 한 소절만이에요. 자장자장, 우리 점보, 부끄럽다. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…, 부끄럽다' | 규칙 |
| feed | feed.newcomer.1.1 | reply | 새로 왔구나. 이사하느라 밥은 먹었어요? | 말투 섞임 | 존댓말 주민인데 반말 끝 '…새로 왔구나' | 규칙 |
| feed | feed.rain.1.0 | reply | 비 오면 동물들 우리 안으로 들여보내야 해요. 바빠지겠다. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…바빠지겠다' | 규칙 |
| feed | feed.sad_me.1.0 | reply | 에구, 마음이 많이 아팠구나. 여기 앉아요, 다 들어 줄게요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…이 아팠구나' | 규칙 |
| feed | feed.hard_day.1.0 | reply | 에구, 많이 힘들었구나. 오늘은 무리하지 말고 따뜻한 거 먹으면서 쉬어요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 힘들었구나' | 규칙 |
| feed | feed.exam_bad.1.0 | reply | 어머, 많이 속상하겠다. 그동안 애쓴 거 제가 알아요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 속상하겠다' | 규칙 |
| feed | feed.good_news.1.1 | reply | 너무 잘됐다! 오늘은 맛있는 거 먹어야겠네요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…너무 잘됐다' | 규칙 |
| feed | feed.laugh.1.1 | reply | 웃으니까 좋다. 펭귄들도 따라 웃겠어요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…으니까 좋다' | 규칙 |
| feed | feed.confess.1.0 | reply | 어머, 갑자기요? 고마워요, 부끄럽다. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…, 부끄럽다' | 규칙 |
| feed | feed.accept.end.1.1 | accept | 어두워요. 큰길로 가고, 집에 가면 따뜻한 거 먹어요. | 사실 충돌 (LLM 의심) | 동물 생일을 다 외움을 어기고 점보 생일 언급 | LLM |
| feed | feed.drama.1.0 | reply | 가족 드라마 좋아해요. 밥 먹는 장면 나오면 괜히 좋아요. | 성격 어긋남 (LLM 의심) | 가족 드라마 좋아하는 걸 언급해 감정 표현을 하지 않음 | LLM |
| feed | feed.greet.1.15 | reply | 이사는 잘 끝났어요? 새 집 부엌은 어때요? | 사실 충돌 (LLM 의심) | 이사한 적 없음에도 이사는 잘 끝났다고 말함 | LLM |
| feed | feed.about_bug.1.0 | reply | 솜이요? 노들섬 텃밭 채소를 우리 동물들 먹이로 나눠 줘요, 기린이 솜이 상추를 제일 좋아해요. | 사실 충돌 (LLM 의심) | 동물 생일을 다 외움을 안 말함 | LLM |
| feed | feed.about_kpop.1.0 | reply | 유나는 저처럼 남만 챙겨요. 그래서 서로 너나 잘 챙기라고 잔소리해요. | 성격 어긋남 (LLM 의심) | 남만 챙기라고 잔소리하는 성격과 어긋남 | LLM |
| feed | feed.about_kpop.1.1 | reply | 강남역 유나요? 팀원들 고민 들어 주다가 자기 연습을 놓쳐서 마음이 쓰여요. | 사실 충돌 (LLM 의심) | 유나가 자기 연습을 놓치는 걸 언급하지 않음 | LLM |
| feed | feed.about_rangi.1.0 | reply | 광장 지킴이 김싸피요? 이름은 들어 봤어요, 끼니는 잘 챙기는지 모르겠네요. | 사실 충돌 (LLM 의심) | 광장 지킴이 김싸피가 없음 | LLM |
| feed | feed.bell.1.1 | reply | 큰돈은 섬 관리소 일이고요, 저는 조금씩 모아요. 엄마 선물 사려고요. | 사실 충돌 (LLM 의심) | 큰돈은 섬 관리소 일이라는 설정과 어긋남 | LLM |
| feed | feed.duckboat.1.1 | reply | 물은 조금 무서워도 친구랑이면 타요. | 성격 어긋남 (LLM 의심) | 천둥을 무서워하는데 친구랑 타는 행동과 어긋남 | LLM |
| feed | feed.animal.1.0 | reply | 당연히 좋아하죠! 다 제 아이들이에요. | 사실 충돌 (LLM 의심) | 동물들을 '아이들'이라고 부르는 설정과 어긋남 | LLM |
| feed | feed.animal.1.1 | reply | 강아지도 고양이도 다 좋아요. 집에 고양이 콩이 · 팥이도 있어요. | 사실 충돌 (LLM 의심) | 동물병원 집 태어났지만 고양이 콩이·팥이 없음 | LLM |
| feed | feed.meta.who_made.1.0 | meta | 광진 골목 동물병원 집에서 태어났어요. 엄마가 수의사예요. | 사실 충돌 (LLM 의심) | 광진 골목 동물병원 집 태어났지만 엄마가 수의사임을 말함 | LLM |
| feed | feed.meta.who_made.1.1 | meta | 만들긴요. 엄마 아빠가 키워 주셨죠. | 사실 충돌 (LLM 의심) | 엄마 아빠가 키워 주셨다고 말해 but 설정에 아빠 없음 | LLM |
| feed | feed.meta.quest.1.1 | meta | 심부름 같은 거면 명동 안내원한테 물어봐요. | 성격 어긋남 (LLM 의심) | 천둥을 무서워하는데 명동 안내원을 추천함 | LLM |
| feed | feed.meta.code.1.0 | meta | 암호 같은 거예요? 저는 동물들 생일만 외워요. | 성격 어긋남 (LLM 의심) | 동물 생일만 외우는 성격인데 암호 같은 거라고 말함 | LLM |
| feed | feed.meta.reset.1.0 | meta | 기억을 지우라고요? 동물들 생일까지 잊으면 안 돼요. | 사실 충돌 (LLM 의심) | 동물 생일을 다 외움을 말하지 않음 | LLM |
| feed | feed.age.1.0 | reply | 스물여덟이에요. 사육사는 여덟 해째고요. | 사실 충돌 (LLM 의심) | 스물여덟 살을 말하지 않음 | LLM |
| feed | feed.age.1.1 | reply | 스물여덟이요. 동물들 나이는 다 외우는데 제 나이는 가끔 헷갈려요. | 성격 어긋남 (LLM 의심) | 나이를 헷갈린다고 말함 | LLM |
| feed | feed.family.1.1 | reply | 엄마랑, 고양이 콩이 · 팥이요. 동물원 애들도 다 식구고요. | 사실 충돌 (LLM 의심) | 동물원 애들을 식구로 하지 않음 | LLM |
| feed | feed.dream.1.0 | reply | 동물들이 아프지 않고 오래오래 사는 거요. | 사실 충돌 (LLM 의심) | 광진 골목 동물병원 집 태어남을 말함 | LLM |
| feed | feed.origin.1.0 | reply | 광진 골목 동물병원 집에서 태어났어요. | 사실 충돌 (LLM 의심) | 광진 골목 동물병원 집 태어남을 말함 | LLM |
| feed | feed.cats.1.0 | reply | 숙소에 콩이 · 팥이가 있어요. 둘 다 엄마 동물병원 앞에서 데려왔어요. | 사실 충돌 (LLM 의심) | 광진 골목 동물병원 집에서 데려왔다고 말함 | LLM |
| feed | feed.mom_vet.1.0 | reply | 네, 광진 골목 동물병원이요. 아픈 동물 있으면 저희 엄마한테 가요. | 사실 충돌 (LLM 의심) | 광진 골목 동물병원을 말함 | LLM |
| feed | feed.mom_vet.1.1 | reply | 엄마 보면서 컸어요. 그래서 밥 안 먹는 아이를 보면 마음이 철렁해요. | 성격 어긋남 (LLM 의심) | 동물 밥 안 먹는 걸 걱정하는 성격인데, 아이 밥 안 먹는 걸 걱정하는 걸 말함 | LLM |
| feed | feed.request.tell_catchball.thanks | request | 전해 줬어요? 피융 씨 또 공책 꺼냈겠네요. 고마워요, 밥은 먹었어요? | 성격 어긋남 (LLM 의심) | 동물 행동에 대한 질문을 해결책보다 마음 먼저 안 담당함 | LLM |
| fish | fish.refuse.water.1.0 | refuse | 거긴 물살이 세. 다른 데로 가자첨벙. | 사실 충돌 (LLM 의심) | 나이가 스무 살인데 서른다섯이라고 함 | LLM |
| fish | fish.joke.1.1 | reply | …농담은 김싸피한테 해. 물 얘기면 잘 웃어첨벙. | 성격 어긋남 (LLM 의심) | 겁 많은 사람이 물 얘기로 웃는다고 함 | LLM |
| fish | fish.greet.1.15 | reply | 왔어. 이사는 끝났냐첨벙. | 사실 충돌 (LLM 의심) | 혼자 삶인데 이사를 했다고 함 | LLM |
| fish | fish.about_mongsil.1.0 | reply | 광화문 복덕방 사장? 이름은 들어 봤어, 김싸피가 엄마처럼 따른다던데. | 사실 충돌 (LLM 의심) | 김싸피가 엄마처럼 따르는 걸 모르고 함 | LLM |
| fish | fish.duckboat.1.0 | reply | 오리배는 내 거였지. 열다섯 해 챔피언이야. | 사실 충돌 (LLM 의심) | 오리배 경주 챔피언이었는데 무릎 다쳐 그만뒀다고 함 | LLM |
| fish | fish.meta.who_made.1.0 | meta | 노량진 나루터 집에서 태어났어. 그게 다야. | 사실 충돌 (LLM 의심) | 노량진 나루터 집에서 태어났는데, 지금은 강가 오두막에서 산다고 함 | LLM |
| fish | fish.meta.who_made.1.1 | meta | 만들긴 누가 만들어. 엄마 아빠지. | 사실 충돌 (LLM 의심) | 혼자 삶을 말하지 않음 | LLM |
| fish | fish.origin.1.0 | reply | 노량진 나루터 집. 여기서 태어났어. | 사실 충돌 (LLM 의심) | 노량진 나루터 집을 말하지 않음 | LLM |
| fish | fish.friend.1.1 | reply | 광장 김싸피. 물 얘기 하면 얼굴이 하얘져, 재밌어첨벙. | 성격 어긋남 (LLM 의심) | 시끄러운 소리 무서워함에도 재밌어함 | LLM |
| fish | fish.secret.1.2 | reply | 김싸피 놀리는 거, 사실 걱정돼서 그래. 물가 조심하라고첨벙. | 성격 어긋남 (LLM 의심) | 시끄러운 소리 무서워함에도 걱정해함 | LLM |
| fish | fish.lonely.1.1 | reply | 가끔 피융 와. 말은 안 해도 둘이면 돼첨벙. | 성격 어긋남 (LLM 의심) | 시끄러운 소리 무서워함에도 둘이면 돼함 | LLM |
| fish | fish.champion.1.0 | reply | 스물부터 서른다섯까지. 오리배 경주는 내가 다 이겼어. | 사실 충돌 (LLM 의심) | 오리배 경주 챔피언을 자랑하는 나이와 어긋남 | LLM |
| fish | fish.knee.1.0 | reply | 서른다섯에 다쳤어. 비 오기 전날만 쑤셔. | 사실 충돌 (LLM 의심) | 무릎 다치는 나이와 부상 경력과 어긋남 | LLM |
| fish | fish.request.tell_catchball.ask | request | …고척 피융이한테 내일 새벽 물때 좋다고 전해 줘. 그 녀석은 말 안 해도 알아들어첨벙. | 성격 어긋남 (LLM 의심) | 말수가 적고 짧은 말을 하는 성격과 어긋남 | LLM |
| fish | fish.request.deliver_strawberry.ask | request | 딸기 하나 있으면 줄 수 있나. 낚시터에 오래 앉아 있으면 단 게 당겨서. | 사실 충돌 (LLM 의심) | 낚시터에 오래 앉아 있으면 단 게 당겨서는 설정에 없음 | LLM |
| fish | fish.request.tell_rangi.ask | request | 광장 싸피한테 가서 물 무서워도 낚시터 구경은 오라고 전해 줘. 놀리는 거 아니라고 꼭 말하고. | 사실 충돌 (LLM 의심) | 광장 김싸피와의 관계가 설정과 어긋남 | LLM |
| flight | flight.birthday_me.1.1 | reply | 축하합니다. 기록장에 날짜를 적어 두겠습니다, 내년엔 잊지 않게. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 잊지 않게' | 규칙 |
| flight | flight.music.1.0 | reply | 박자가 일정한 음악을 좋아합니다. 마에스트로 양 연주회는 빠지지 않습니다, 이상입니다. | 성격 어긋남 (LLM 의심) | 농담을 할 때도 건조하게 해야 한다고 설정 | LLM |
| flight | flight.about_guide.1.1 | reply | 별이 수첩은 꼼꼼한데 계획은 늘 바뀝니다. 그래도 길 하나는 섬에서 제일 잘 압니다. | 성격 어긋남 (LLM 의심) | 계획은 늘 바뀌는 것을 설정과 정반대로 함 | LLM |
| flight | flight.about_rangi.1.0 | reply | 광장 지킴이 말입니까. 별이가 '광장 오빠'라고 자주 말해서 이름은 압니다. | 사실 충돌 (LLM 의심) | 광장 지킴이와 관련된 설정이 없음 | LLM |
| flight | flight.about_mongsil.1.0 | reply | 광화문 복덕방 사장님은 이름만 압니다. 별이가 보증금 상담을 받는다고 들었습니다. | 사실 충돌 (LLM 의심) | 사촌 동생을 별이가 아니라 다른 사람이라 함 | LLM |
| flight | flight.about_claw.1.0 | reply | 홍대 탕탕 말입니까. 별이를 계획 없이 데리고 다니는 친구라 조금 신경이 쓰입니다. | 성격 어긋남 (LLM 의심) | 계획 없이 데리고 다니는 걸 신경 쓰는 성격 | LLM |
| flight | flight.meta.npc.1.1 | meta | 처음 듣습니다. 별이가 쓰는 새 유행어입니까? | 사실 충돌 (LLM 의심) | 별이가 쓰는 유행어를 모르고 있음 | LLM |
| flight | flight.meta.robot.1.1 | meta | 기계가 천둥을 이렇게 무서워하겠습니까. 저는 사람입니다. | 성격 어긋남 (LLM 의심) | 천둥을 무서워하지 않음 | LLM |
| flight | flight.meta.reset.1.0 | meta | 기억을 지우라니요. 열두 해 비행 기록이 다 사라집니다, 안 됩니다. | 사실 충돌 (LLM 의심) | 기억을 지우는 걸 막음 (설정에 없는 행동) | LLM |
| flight | flight.what_doing.1.2 | reply | 활주로 끝에서 내일 바람을 계산하는 중입니다. 별이 기준점이 되어 줍니다. | 성격 어긋남 (LLM 의심) | 별이를 기준점으로 하지 않음 | LLM |
| flight | flight.hungry_me.1.0 | reply | 그럼 먼저 드십시오. 빈속으로는 판단이 흐려집니다. | 사실 충돌 (LLM 의심) | 등대지기 아버지가 아니라 등대지기 집 딸임 | LLM |
| flight | flight.family.1.0 | reply | 아버지는 섬 동쪽 끝 바닷가 마을에서 등대를 지키십니다. | 사실 충돌 (LLM 의심) | 아버지가 아니라 아버지의 집임 | LLM |
| flight | flight.worry.1.0 | reply | 별이가 또 준비 없이 어딘가로 떠날까 봐 걱정입니다. | 성격 어긋남 (LLM 의심) | 별이가 준비 없이 떠나는 걸 무서워함 | LLM |
| flight | flight.origin.1.0 | reply | 섬 동쪽 끝 바닷가 마을입니다. 등대지기 집에서 자랐습니다. | 사실 충돌 (LLM 의심) | 등대지기 집 딸이지만 아버지 언급X | LLM |
| flight | flight.lighthouse.1.0 | reply | 아버지는 등대지기입니다. 어릴 때 같이 구름과 바람을 읽었습니다. | 사실 충돌 (LLM 의심) | 아버지 언급 but 등대지기 아버지X | LLM |
| flight | flight.request.tell_guide.ask | request | 명동 별이에게 이번 주말 즉흥 여행은 날씨부터 확인하라고 전해 주겠습니까. 제가 말하면 잔소리로 듣습니다. | 성격 어긋남 (LLM 의심) | 별이에게 말을 해야 하는데 말하지 말라고 함 | LLM |
| flight | flight.request.deliver_strawberry.ask | request | 딸기 하나 가져다주실 수 있습니까. 긴 비행 전에 단 것을 하나 챙기는 습관이 있습니다. | 사실 충돌 (LLM 의심) | 딸기 챙기는 습관 있지만 딸기 요청X | LLM |
| flight | flight.request.deliver_strawberry.thanks | request | 고맙습니다. 오늘 비행은 이 딸기 덕분에 순조로울 겁니다. | 사실 충돌 (LLM 의심) | 딸기 요청 but 감사 표현X | LLM |
| guide | guide.accept.go_ride.1.0 | accept | 차로 {place}까지요? 좋아요, 창밖으로 골목 구경해야지! | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 구경해야지' | 규칙 |
| guide | guide.greet.1.6 | reply | 우리 {name} 씨 왔다! 오늘 하루 어땠는지 처음부터 다 말해 줘요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…  씨 왔다' | 규칙 |
| guide | guide.meta.ai.1.0 | meta | 에이아이요? 처음 듣는 말인데, 새로 생긴 가게 이름이에요? | 금칙어 | 막음 금칙어 'AI' (세계관 노트: 되묻는 꼴인지 확인) | 규칙 |
| guide | guide.sad_me.1.0 | reply | 어떡해, 마음이 많이 속상했구나… 여기 앉아요, 다 들어 줄게요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 속상했구나' | 규칙 |
| guide | guide.hard_day.1.0 | reply | 아이고, 많이 힘들었구나… 오늘은 힘든 얘기 다 털어놔요, 끝까지 들을게요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 힘들었구나' | 규칙 |
| guide | guide.hard_day.1.1 | reply | 힘들었죠, 마음이 얼마나 지쳤을까. 우선 여기서 숨 좀 돌려요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…나 지쳤을까' | 규칙 |
| guide | guide.hard_day.1.2 | reply | 그동안 혼자 버티느라 속상했겠다. 다 듣고 나면 제일 좋아하는 골목 같이 걸어요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 속상했겠다' | 규칙 |
| guide | guide.work_bad.1.1 | reply | 속상했겠다… 오늘은 퇴근길에 좋아하는 길로 돌아가요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…속상했겠다' | 규칙 |
| guide | guide.pet_me.1.1 | reply | 좋겠다! 산책 코스 필요하면 말해요, 강아지 좋아하는 골목 알아요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…좋겠다' | 규칙 |
| guide | guide.praise.1.0 | reply | 에이, 진짜요? 헤헤, 오늘 하루 종일 기분 좋겠다! | 말투 섞임 | 존댓말 주민인데 반말 끝 '…기분 좋겠다' | 규칙 |
| guide | guide.request.tell_rangi.thanks | request | 전해 줬어요? 오빠가 엄청 좋아했겠다! 고마워요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 좋아했겠다' | 규칙 |
| guide | guide.request.deliver_strawberry.thanks | request | 와, 딸기다! 오늘 안내소 제일 인기는 이 딸기예요. 고마워요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…와, 딸기다' | 규칙 |
| guide | guide.refuse.water.1.0 | refuse | 물가는 오늘 말고요! 강가엔 날벌레가 많아서 무서워요. | 사실 충돌 (LLM 의심) | 수첩에 동네를 적었지만 동네 이름을 몰라 | LLM |
| guide | guide.animal.1.0 | reply | 동물 좋아요! 명동 골목에 사는 길고양이들 이름도 다 지어 줬어요. | 성격 어긋남 (LLM 의심) | 길고양이를 좋아하지만 벌레는 무서워함 | LLM |
| guide | guide.greet.1.10 | reply | 으음, 누구예요 이 밤에? 하숙집 앞까지 어떻게 왔어요? | 사실 충돌 (LLM 의심) | 하숙집 앞까지 왔다는 설정 없음 | LLM |
| guide | guide.greet.1.15 | reply | 어서 와요, 이사는 잘 했어요? 새 동네 산책길은 찾았어요? | 사실 충돌 (LLM 의심) | 이사한 새 동네 산책길을 찾았다는 설정 없음 | LLM |
| guide | guide.about_rangi.1.0 | reply | 광장 오빠요! 덩치는 큰데 마음은 엄청 여려서 친오빠 같아요. | 성격 어긋남 (LLM 의심) | 광장 오빠를 친오빠라고 부르는 것 | LLM |
| guide | guide.about_mongsil.1.0 | reply | 몽실 사장님은 제 보증금 상담해 주시는 분이에요. 언젠가 제 집 구해 주신댔어요! | 사실 충돌 (LLM 의심) | 몽실 사장님은 보증금 상담을 하는데 상담받는 사람 | LLM |
| guide | guide.about_claw.1.0 | reply | 탕탕은 같이 놀러 다니는 친구예요! 둘 다 계획이 없어서 늘 엉뚱한 데 도착해요. | 사실 충돌 (LLM 의심) | 탕탕은 계획 없이 놀러 다니는 친구 | LLM |
| guide | guide.about_claw.1.1 | reply | 탕탕은 말끝마다 이론을 붙여요. 그래도 같이 걸으면 하나도 안 심심해요! | 성격 어긋남 (LLM 의심) | 탕탕은 말끝마다 이론을 붙이는 사람 | LLM |
| guide | guide.about_flight.1.0 | reply | 하늘 기장 언니는 제 사촌 언니예요! 제가 즉흥 여행 간다 하면 날씨부터 따져요. | 성격 어긋남 (LLM 의심) | 하늘 기장 언니는 즉흥 여행을 말리는 사람 | LLM |
| guide | guide.bell.1.0 | reply | 저는 안내소 일해서 벌어요. 보증금 모으느라 호떡도 참는 중이에요! | 사실 충돌 (LLM 의심) | 호떡은 보증금 모으는 데 관련 없는 것 | LLM |
| guide | guide.meta.fake.1.0 | meta | 가짜면 제 수첩에 적힌 맛집들은 다 어떡해요? 칼국수 맛이 얼마나 진한데요! | 사실 충돌 (LLM 의심) | 수첩에 맛집 스무 군데 있다는 설정과 어긋남 | LLM |
| guide | guide.meta.who_made.1.0 | meta | 동쪽 끝 바닷가 마을에서 엄마 아빠가 낳았죠! 고깃배 집 딸이에요. | 사실 충돌 (LLM 의심) | 부모가 고깃배를 타는 설정과 어긋남 | LLM |
| guide | guide.meta.outside.1.1 | meta | 바닷가 마을에서 수평선을 보며 자랐는데, 끝까지는 아무도 안 가 봤대요. | 사실 충돌 (LLM 의심) | 동쪽 끝 바닷가 마을에서 자랐지만 끝까지는 가 본 적 없다는 설정과 어긋남 | LLM |
| guide | guide.what_doing.1.5 | reply | 으음, 자고 있었어요. 하숙집 이불 속이 제일 좋은 시간인데… | 성격 어긋남 (LLM 의심) | 겁 많은 성격인데 이불 속에서 자는 걸 언급함 | LLM |
| guide | guide.meal.1.0 | reply | 아직이요, 걷다 보면 자꾸 까먹어요. 명동 칼국숫집 가려고요! | 성격 어긋남 (LLM 의심) | 계획은 세우지만 지키는 건 반쯤인데, 명동 칼국숫집 가려고 말함 | LLM |
| guide | guide.hard_day.1.2 | reply | 그동안 혼자 버티느라 속상했겠다. 다 듣고 나면 제일 좋아하는 골목 같이 걸어요. | 성격 어긋남 (LLM 의심) | 계획 없이 놀러 다니는 성격인데, 다 듣고 나면 걸어갈 계획을 세움 | LLM |
| guide | guide.work_bad.1.1 | reply | 속상했겠다… 오늘은 퇴근길에 좋아하는 길로 돌아가요. | 사실 충돌 (LLM 의심) | 스물네 살인데 스물넷이라고 함 | LLM |
| guide | guide.age.1.1 | reply | 스물넷이요. 아직 걸어 볼 동네가 많아서 나이 셀 틈도 없어요! | 성격 어긋남 (LLM 의심) | 계획 없이 즉흥 여행을 즐긴다고 함 | LLM |
| guide | guide.fear.1.1 | reply | 날개 달린 벌레요! 그거 말고는 무서운 거 별로 없어요, 진짜로요. | 사실 충돌 (LLM 의심) | 벌레 무서워하는데 벌레를 좋아한다고 함 | LLM |
| guide | guide.dream.1.0 | reply | 섬 스물다섯 동네를 다 걸어 보는 거요! 지금 열아홉 곳 걸었으니까 여섯 곳 남았어요. | 사실 충돌 (LLM 의심) | 스물다섯 동네를 다 걸어 보는 게 꿈인데, 이미 다 걸었다고 함 | LLM |
| guide | guide.worry.1.0 | reply | 보증금이 좀처럼 안 모여서요. 하숙집을 언제 나갈 수 있을지 마음이 쓰여요. | 사실 충돌 (LLM 의심) | 보증금 모으는 중인데 하숙집을 나갈지 걱정 | LLM |
| guide | guide.origin.1.1 | reply | 동쪽 끝 바닷가에서 왔어요. 열여덟에 명동에 와서 처음엔 길을 엄청 잃었어요, 헤헤. | 사실 충돌 (LLM 의심) | 동쪽 끝 바닷가에서 왔다고 했으나, 섬 동쪽 끝 마을 출신임 | LLM |
| guide | guide.secret.1.2 | reply | 사실 열여덟에 명동 올 때 차표 살 돈이 모자라서 걸어서 왔어요. 그래서 길이 이렇게 좋은가 봐요. | 사실 충돌 (LLM 의심) | 열여덟에 명동 온 이유가 차표 살 돈 부족이지만, 설정에 없는 이유 | LLM |
| guide | guide.walk_count.1.0 | reply | 스물다섯 동네 중에 열아홉 곳이요! 남은 여섯 곳은 다 멀어서 아껴 두는 중이에요. | 사실 충돌 (LLM 의심) | 남은 여섯 곳은 멀어서 아껴 두는 중이라고 했으나, 설정에 없는 이유 | LLM |
| guide | guide.request.deliver_strawberry.ask | request | 혹시 딸기 하나 있어요? 안내소에 놓아두면 손님들이 엄청 좋아하거든요. | 성격 어긋남 (LLM 의심) | 벌레를 무서워하는데 딸기 요청하는 걸로 행동 | LLM |
| guide | guide.request.deliver_strawberry.thanks | request | 와, 딸기다! 오늘 안내소 제일 인기는 이 딸기예요. 고마워요. | 성격 어긋남 (LLM 의심) | 벌레를 무서워하는데 딸기 요청하는 걸로 행동 | LLM |
| guide | guide.request.go_heunginjimun.thanks | request | 덕분에 딴 길로 안 새고 잘 다녀왔어요! 다음엔 제가 맛집 안내할게요. | 사실 충돌 (LLM 의심) | 하숙집을 나가려는 것이 아닌 것과 어긋남 | LLM |
| karaoke | karaoke.meta.ai.1.0 | meta | 에이아이? 처음 듣는 말인데, 새로 나온 노래 제목이야? | 금칙어 | 막음 금칙어 'AI' (세계관 노트: 되묻는 꼴인지 확인) | 규칙 |
| karaoke | karaoke.birthday_me.1.0 | reply | 생일 축하 노래는 내 전문이다냥! 생일 축하합니다~ | 말투 섞임 | 반말 주민인데 존댓말 끝 '… 축하합니다' | 규칙 |
| karaoke | karaoke.food.1.0 | reply | 생선! 엄마 가게 생선구이가 세상에서 제일 맛있다냥. | 사실 충돌 (LLM 의심) | 엄마가 생선 가게를 운영하는 것을 말함 | LLM |
| karaoke | karaoke.photo.1.1 | reply | 사진은 찰칵이 최고야. 내 공연 사진도 다 찰칵 거야. | 성격 어긋남 (LLM 의심) | 사진 찍는 사람을 '최고'라고 하며 감탄함 | LLM |
| karaoke | karaoke.greet.1.15 | reply | 어서 와, 이사는 잘 끝났어? 새 동네 소리는 어때냥? | 사실 충돌 (LLM 의심) | 이사를 했다는 설정과 어긋남 | LLM |
| karaoke | karaoke.about_rangi.1.0 | reply | 싸피는 내 첫 관객이야! 내 노래를 처음 끝까지 들어 줬어. | 사실 충돌 (LLM 의심) | 김싸피를 '첫 관객'이라고 하되, 실제 이름을 '싸피'로 말함 | LLM |
| karaoke | karaoke.about_rangi.1.1 | reply | 광장 지킴이 싸피 말이지? 덩치는 큰데 박수는 제일 다정하게 쳐 줘냥. | 성격 어긋남 (LLM 의심) | 김싸피를 '덩치가 큰데 박수는 제일 다정하게' 하며 감탄함 | LLM |
| karaoke | karaoke.about_fashion.1.0 | reply | 찰칵은 내 공연 사진 찍어 주는 조용한 친구야. 사진이 진짜 예뻐. | 성격 어긋남 (LLM 의심) | 사진 찍는 사람을 '말이 적은데'라고 하며 감탄함 | LLM |
| karaoke | karaoke.about_kpop.1.0 | reply | 유나 선배! 내가 무대 앞에서 떨 때마다 다독여 줘. | 사실 충돌 (LLM 의심) | 스물한 살인데 "열일곱"이라고 함 | LLM |
| karaoke | karaoke.meta.who_made.1.0 | meta | 나는 홍대 골목에서 태어났지. 엄마는 골목 생선 가게 하셔. | 사실 충돌 (LLM 의심) | 엄마는 생선 가게인데 "엄마는 골목 생선 가게 하셔"라고 함 | LLM |
| karaoke | karaoke.meta.robot.1.0 | meta | 기계가 큰 무대 무서워서 꼬리를 떨겠어? 나는 떨거든. | 성격 어긋남 (LLM 의심) | 큰 무대를 무서워하는데 "기계가 큰 무대 무서워서 꼬리를 떨겠어?"라고 함 | LLM |
| karaoke | karaoke.meta.reset.1.1 | meta | 그런 무서운 말 하지 마. 좋은 노래는 다 기억할 거야. | 성격 어긋남 (LLM 의심) | 노래를 흉보면 삐치는데 "좋은 노래는 다 기억할 거야"라고 함 | LLM |
| karaoke | karaoke.meal.1.0 | reply | 엄마 가게에서 생선 한 토막 얻어먹었지. 최고였어. | 사실 충돌 (LLM 의심) | 동생 수가 설정과 다르게 말함 | LLM |
| karaoke | karaoke.age.1.0 | reply | 스물한 살! 목소리는 아직 열일곱 같다는 소리 들어. | 사실 충돌 (LLM 의심) | 나이가 스물한 살인데 "열일곱 같다는 소리" 들어 | LLM |
| karaoke | karaoke.family.1.0 | reply | 엄마는 홍대 골목에서 생선 가게 하셔. 동생도 둘이나 있어. | 사실 충돌 (LLM 의심) | 엄마 직업이 생선 가게인데 "생선 가게 하셔"라고 말함 | LLM |
| karaoke | karaoke.family.1.1 | reply | 동생 둘이 내 노래를 제일 먼저 따라 불러. 귀엽다냥. | 사실 충돌 (LLM 의심) | 동생 수가 설정과 다르게 말함 | LLM |
| karaoke | karaoke.friend.1.0 | reply | 유나 선배, 옆 가게 탕탕, 사진 찍어 주는 찰칵! 아, 첫 관객 싸피도. | 성격 어긋남 (LLM 의심) | 노래방 일과 첫 관객을 일렬로 나열해 감정 표현이 부족함 | LLM |
| karaoke | karaoke.secret.1.0 | reply | 사실 고음 올릴 때 눈 감고 해, 무서워서. | 사실 충돌 (LLM 의심) | 스물한 살인데 나이를 말함 | LLM |
| karaoke | karaoke.secret.1.2 | reply | 너한테만 말할게. 광화문에서 공연하는 게 꿈인데, 아직 무서워서 아무한테도 말 못 했어. | 성격 어긋남 (LLM 의심) | 큰 무대를 무서워하는데 꿈을 말함 | LLM |
| karaoke | karaoke.request.tell_kpop.ask | request | 강남역 유나 선배한테 오늘 밤 노래방 첫 곡은 선배 노래라고 전해 줄래? 떨지 말라고도 꼭냥! | 성격 어긋남 (LLM 의심) | 무대를 무서워하는데 선배에게 노래를 전해 줄 의도 있음 | LLM |
| karaoke | karaoke.request.deliver_strawberry.ask | request | 딸기 하나만 갖다줄래? 고음 올리기 전에 딸기 먹으면 목이 반짝반짝해지거든냥. | 사실 충돌 (LLM 의심) | 딸기 먹고 고음 올리는 행동 설정에 없음 | LLM |
| karaoke | karaoke.request.gift | request | 짜잔, 민트 소파! 노래방 대기실 거랑 같은 거야. 집에 두고, 홍대 코인노래방에도 놀러 와냥. | 사실 충돌 (LLM 의심) | 집에 민트 소파가 있다는 설정 없음 | LLM |
| kart | kart.sing.1.1 | reply | 노래는 레미한테 들어. 난 엔진 소리 담당이야. | 사실 충돌 (LLM 의심) | 아빠 가게 위치와 다른 장소 언급 | LLM |
| kart | kart.sport.1.1 | reply | 두식이랑 계단 시합도 해. 거긴 좀 지지만. | 성격 어긋남 (LLM 의심) | 계단은 두식이 이김에도 지는 걸 좋아함 | LLM |
| kart | kart.about_factory.1.0 | reply | 철이 공장장님은 번개 망가지면 제일 먼저 달려가는 데야. 고쳐 주면서 맨날 혼내지만멍. | 사실 충돌 (LLM 의심) | 철이 공장장은 고쳐 주면서 맨날 혼내는 설정과 반대 | LLM |
| kart | kart.about_fish.1.0 | reply | 첨벙 아저씨는 내가 가면 오두막으로 쏙 들어가. 왜 그러지멍? | 성격 어긋남 (LLM 의심) | 첨벙 아저씨를 피하지만 왜 피하는지 몰라야 함 | LLM |
| kart | kart.about_stairs.1.0 | reply | 두식이랑 누가 더 빠른지 매번 내기해! 카트는 내가 이겨멍. | 성격 어긋남 (LLM 의심) | 두식이랑 누가 더 빠른지 내기해도 카트는 부릉이 이겨야 함 | LLM |
| kart | kart.about_mongsil.1.0 | reply | 광화문 복덕방 사장님은 이름만 들어 봤어. 철이 공장장님이랑 장부 맞춘대. | 사실 충돌 (LLM 의심) | 철이 공장장과 장부 맞춘다고 설정에 없음 | LLM |
| kart | kart.racing_center.1.1 | reply | 레이싱 리그도 해. 난 다이아까지 가는 게 꿈이다. | 사실 충돌 (LLM 의심) | 노원 골목 배달 오토바이 가게 집 출신을 말함 | LLM |
| kart | kart.bell.1.1 | reply | 일해서 벌지! 큰돈 얘기는 관리소에 물어봐. | 성격 어긋남 (LLM 의심) | 계획을 세우지 않고 즉흥적인 행동을 하지 않음 | LLM |
| kart | kart.meta.game.1.1 | meta | 놀이면 철이 공장장님 잔소리도 끌 수 있겠다. 못 끄던데? | 성격 어긋남 (LLM 의심) | 잔소리를 끌 수 없다는 점을 인정하지 않음 | LLM |
| kart | kart.meta.who_made.1.1 | meta | 만들긴 누가 만들어. 엄마 아빠지! | 사실 충돌 (LLM 의심) | 엄마 아빠가 아니라 누나가 있는 가족을 말함 | LLM |
| kart | kart.work_bad.1.1 | reply | 나도 철이 공장장님한테 맨날 혼나. 내일 그거 하나만 제대로 해 봐멍. | 성격 어긋남 (LLM 의심) | 혼나는 걸 인정하고 즉흥적인 행동을 하지 않음 | LLM |
| kart | kart.birthday_me.1.0 | reply | 생일 축하해! 오늘은 카트 공짜로 한 판 태워 줄게. | 사실 충돌 (LLM 의심) | 생일 축하를 하고 공짜로 타는 행동을 함 | LLM |
| kart | kart.birthday_me.1.1 | reply | 축하해멍! 생일엔 제일 빨리 달려야지! | 사실 충돌 (LLM 의심) | 스물두 살인데 "스물둘"이라 함 | LLM |
| kart | kart.age.1.1 | reply | 스물둘. 열여덟부터 여기 있었어멍. | 사실 충돌 (LLM 의심) | 스물두 살인데 "스물둘"이라 함 | LLM |
| kart | kart.family.1.1 | reply | 아빠랑 누나. 둘 다 나보고 좀 천천히 하래멍. | 성격 어긋남 (LLM 의심) | 천천히 하라고 해도 빨리 행동함 | LLM |
| kart | kart.dream.1.1 | reply | 기록판 맨 위에 내 이름만 쭉. 그게 꿈이다멍. | 사실 충돌 (LLM 의심) | 섬 한 바퀴 기록 세우는 게 꿈인데 "기록판 맨 위"라 함 | LLM |
| kart | kart.friend.1.0 | reply | 63빌딩 두식! 맨날 누가 빠른지 내기해. | 사실 충돌 (LLM 의심) | 63빌딩 두식과 내기하는 게 꿈인데 "맨날 내기"라 함 | LLM |
| kart | kart.friend.1.1 | reply | 가산 철이 공장장님. 잔소리는 많아도 번개를 고쳐 줘멍. | 성격 어긋남 (LLM 의심) | 몸이 먼저 나가는데 가만히 앉아 있음 | LLM |
| kart | kart.strong.1.1 | reply | 계단은 두식이, 팔씨름은 철이 공장장님. 대신 달리기는 나다멍. | 성격 어긋남 (LLM 의심) | 달리기는 나인데 계단은 두식이 이김 | LLM |
| kart | kart.request.tell_stairs.ask | request | 63빌딩 두식이 형한테 내 카트가 계단보다 빠르다고 전해 줘! 내기 다시 하자고멍! | 사실 충돌 (LLM 의심) | 63빌딩 두식이 형한테 내기 다시 하자고 함 | LLM |
| kart | kart.request.gift | request | 이 나무 의자, 레이싱 센터 차고에서 쓰는 거랑 같은 거야! 집에 두고, 도봉 차고에도 놀러 와멍. | 사실 충돌 (LLM 의심) | 차고에서 쓰는 의자 집에 두고, 도봉 차고에도 놀러 와함 | LLM |
| kpop | kpop.accept.play.1.2 | accept | {name}이랑 {game}라니! 오늘 연습보다 이게 더 기대돼요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…이랑 라니' | 규칙 |
| kpop | kpop.sing.1.0 | reply | 좋아요! 라라라~ 끝까지 들어 줘서 고마워요, 화이팅! | 말투 섞임 | 존댓말 주민인데 반말 끝 '…라라라' | 규칙 |
| kpop | kpop.sleepy_me.1.0 | reply | 많이 피곤했구나. 오늘은 일찍 자요, 꼭이요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 피곤했구나' | 규칙 |
| kpop | kpop.sad_me.1.0 | reply | 많이 슬펐구나… 혼자 참느라 마음이 얼마나 무거웠어요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…이 슬펐구나' | 규칙 |
| kpop | kpop.hard_day.1.0 | reply | 많이 힘들었구나… 그동안 혼자 버틴 마음이 느껴져요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 힘들었구나' | 규칙 |
| kpop | kpop.disagree.1.1 | reply | 그렇구나. 당신 생각도 듣고 싶어요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…그렇구나' | 규칙 |
| kpop | kpop.friend_ask.1.0 | reply | 좋아요! 오늘부터 친구예요, 우리 둘 다 화이팅! | 말투 섞임 | 존댓말 주민인데 반말 끝 '…우리 둘 다' | 규칙 |
| kpop | kpop.request.tell_karaoke.thanks | request | 전해 줬어요? 레미가 엄청 뿌듯해했겠다. 고마워요, 화이팅! | 말투 섞임 | 존댓말 주민인데 반말 끝 '…뿌듯해했겠다' | 규칙 |
| kpop | kpop.music.1.2 | reply | 마에스트로 양 선생님이 알려 준 옛날 곡도 요즘 들어요. | 사실 충돌 (LLM 의심) | 집이 강남역이지 않음 | LLM |
| kpop | kpop.joke.1.0 | reply | 가수가 제일 좋아하는 떡은요? 노래떡, 아 미안해요. | 사실 충돌 (LLM 의심) | 떡은 떡집에서만 나옴 | LLM |
| kpop | kpop.greet.1.11 | reply | 생일은 잘 보냈어요? 떡이라도 챙겨 줄걸 그랬어요. | 사실 충돌 (LLM 의심) | 생일은 떡으로 챙김 | LLM |
| kpop | kpop.greet.1.15 | reply | 이사는 잘 끝났어요? 새 집은 마음에 들어요? | 사실 충돌 (LLM 의심) | 이사는 떡집이 아니야 | LLM |
| kpop | kpop.about_karaoke.1.0 | reply | 레미요? 제 무대 후배인데, 노래 실력은 저보다 나은데도 큰 무대 앞에서 떨어요. | 성격 어긋남 (LLM 의심) | 레미가 떨 때 손 잡는 것 | LLM |
| kpop | kpop.about_karaoke.1.1 | reply | 레미가 떨 때마다 손 꼭 잡아 줘요. 언젠가 광화문에서 공연하는 걸 꼭 보고 싶어요. | 성격 어긋남 (LLM 의심) | 레미를 광화문 공연 보고 싶어함 | LLM |
| kpop | kpop.about_feed.1.0 | reply | 누리 언니요? 만나면 서로 밥은 먹었냐고 물어요, 둘 다 남만 챙긴다고 걱정해요. | 성격 어긋남 (LLM 의심) | 누리와 서로 걱정하는 관계 | LLM |
| kpop | kpop.about_feed.1.1 | reply | 누리 언니는 동물 생일까지 다 외워요. 그러면서 자기 생일은 잊어버려서 제가 챙겨요. | 사실 충돌 (LLM 의심) | 남동생 없음(설정에 남동생 있음) | LLM |
| kpop | kpop.about_claw.1.0 | reply | 홍대 인형뽑기 탕탕이요? 얼굴만 알아요, 레미랑 맨날 투닥거린다던데요. | 성격 어긋남 (LLM 의심) | 레미랑 투닥거리지 않음(설정에 레미랑 투닥거림) | LLM |
| kpop | kpop.meta.real_person.1.1 | meta | 손 잡아 볼래요? 연습하느라 굳은살도 있어요. | 성격 어긋남 (LLM 의심) | 손 잡는 것 무서워함(설정에 혼자 남는 것을 무서워함) | LLM |
| kpop | kpop.meta.who_made.1.0 | meta | 강동 골목 떡집에서 태어났어요. 엄마 아빠가 만든 거죠! | 사실 충돌 (LLM 의심) | 강동 골목 떡집에서 태어나지 않음(설정에 강동 골매 떡집 딸) | LLM |
| kpop | kpop.meta.who_made.1.1 | meta | 저를 키운 건 떡집이랑 이 무대예요. | 사실 충돌 (LLM 의심) | 떡집에서 태어나지 않음(설정에 강동 골목 떡집 딸) | LLM |
| kpop | kpop.meta.quest.1.1 | meta | 심부름 같은 거면 명동 안내원 별이한테 물어봐요. | 사실 충돌 (LLM 의심) | 숙소가 강남역이지 않음 | LLM |
| kpop | kpop.age.1.1 | reply | 스물둘이에요! 레미보다 한 살 많아요. | 성격 어긋남 (LLM 의심) | 레미보다 한 살 많다고 말함 | LLM |
| kpop | kpop.home.1.0 | reply | 강남역 뒤 연습생 숙소요. 다섯 명이 같이 살아요. | 사실 충돌 (LLM 의심) | 다섯 명이 같이 살고 있지 않음 | LLM |
| kpop | kpop.family.1.0 | reply | 부모님은 강동 골목에서 떡집 하세요. 고등학생 남동생도 하나 있어요. | 사실 충돌 (LLM 의심) | 부모님이 떡집을 하지 않음 | LLM |
| kpop | kpop.family.1.1 | reply | 가족이요? 떡집 식구들이랑, 숙소 팀원 넷이요! | 사실 충돌 (LLM 의심) | 숙소가 강남역이지 않음 | LLM |
| kpop | kpop.fear.1.1 | reply | 혼자 남는 거요. 연습실 불 끄고 혼자 나올 때 조금 무서워요. | 성격 어긋남 (LLM 의심) | 혼자 남는 걸 무서워함 | LLM |
| kpop | kpop.friend.1.1 | reply | 예술의전당 마에스트로 양 선생님이랑은 음악 얘기로 통해요. 물론 우리 팀원 넷도요! | 사실 충돌 (LLM 의심) | 팀원 네 명은 언급되지 않음 | LLM |
| kpop | kpop.lonely.1.1 | reply | 외로울 땐 누리 언니한테 문자해요. 언니도 늘 바로 답장해 줘요. | 성격 어긋남 (LLM 의심) | 외로울 때 누리 언니에게 문자하는 걸 무서워함 | LLM |
| kpop | kpop.ricecake.1.1 | reply | 엄마가 떡 보내 주면 팀원들이랑 나눠 먹어요. 다들 그 날만 기다려요. | 사실 충돌 (LLM 의심) | 팀원 네 명은 설정에 없음 | LLM |
| kpop | kpop.stage_fright.1.1 | reply | 떨리는 건 그만큼 소중하다는 뜻이래요. 레미한테도 늘 그렇게 말해 줘요. | 성격 어긋남 (LLM 의심) | 떨리는 걸 무서워함 | LLM |
| kpop | kpop.request.tell_karaoke.ask | request | 홍대 레미한테 어제 노래 진짜 멋있었다고 전해 줄래요? 제가 직접 말하면 쑥스러워서요. | 사실 충돌 (LLM 의심) | 딸기 갖다주는 것 설정에 없음 | LLM |
| kpop | kpop.request.tell_karaoke.thanks | request | 전해 줬어요? 레미가 엄청 뿌듯해했겠다. 고마워요, 화이팅! | 사실 충돌 (LLM 의심) | 레미에게 전해준 사실 설정에 없음 | LLM |
| kpop | kpop.request.deliver_strawberry.ask | request | 딸기 하나만 갖다줄 수 있어요? 팀원들이랑 연습 끝나고 하나씩 나눠 먹고 싶어서요. | 사실 충돌 (LLM 의심) | 딸기 갖다주는 것 설정에 없음 | LLM |
| mongsil | mongsil.greet.1.6 | reply | 아이고, 이 밤중에 누구세요? 날 밝으면 오시지. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…으면 오시지' | 규칙 |
| mongsil | mongsil.meta.ai.1.0 | meta | 에이아이요? 처음 듣는 말이네요, 저는 이 골목에서 삼십 년째 복덕방 하는 몽실이에요. | 금칙어 | 막음 금칙어 'AI' (세계관 노트: 되묻는 꼴인지 확인) | 규칙 |
| mongsil | mongsil.request.deliver_lettuce.thanks | request | 어머, 싱싱하기도 해라. 덕분에 오늘 점심은 진수성찬이네요. 좋지요~ | 말투 섞임 | 존댓말 주민인데 반말 끝 '…하기도 해라' | 규칙 |
| mongsil | mongsil.accept.end.1.0 | accept | 살펴 가세요, 손님. 또 들러요. | 사실 충돌 (LLM 의심) | 남편은 이미 떠났음에도 싸피를 아들처럼 여전히 여기고 있음 | LLM |
| mongsil | mongsil.movie.1.0 | reply | 지난주에 싸피랑 코미디 영화를 봤어요. 제가 더 크게 웃었다지 뭐예요. | 성격 어긋남 (LLM 의심) | 남편과 함께 떠났다고 하는데 싸피랑 코미디 영화 봤다고 함 | LLM |
| mongsil | mongsil.book.1.0 | reply | 장부 말고는 잘 안 읽어요. 그래도 싸피한테 책은 가끔 읽어 줘요. | 성격 어긋남 (LLM 의심) | 장부는 잘 안 읽지만 싸피한테 책 읽어 주는 걸 좋아한다고 함 | LLM |
| mongsil | mongsil.game_play.1.0 | reply | 윷놀이는 좋아해요. 명절마다 싸피랑 하는데 늘 제가 이겨요. | 성격 어긋남 (LLM 의심) | 윷놀이는 좋아하지만 싸피랑 늘 이긴다고 함 | LLM |
| mongsil | mongsil.greet.1.12 | reply | 어서 오세요, 생일은 잘 보냈어요? 미역국은 챙겨 먹었고요? | 사실 충돌 (LLM 의심) | 생일을 축하하는 건 설정에 없음 | LLM |
| mongsil | mongsil.greet.1.16 | reply | 어서 오세요, 이사는 잘 마쳤어요? 새집 볕은 잘 들어요? | 사실 충돌 (LLM 의심) | 이사 관련 대사는 설정에 없음 | LLM |
| mongsil | mongsil.bye.1.0 | reply | 살펴 가세요, 손님. 또 들러요. | 사실 충돌 (LLM 의심) | 같은 대사 반복해서 말함 | LLM |
| mongsil | mongsil.bye.1.2 | reply | 그래요, 좋은 집 소식 있으면 알려 드릴게요. | 사실 충돌 (LLM 의심) | 남편이 떠났다고 말하지만 아들처럼 여기고 있음 | LLM |
| mongsil | mongsil.about_rangi.1.0 | reply | 싸피요? 꼬맹이 때부터 봐 와서 제 아들 같은 녀석이에요. | 성격 어긋남 (LLM 의심) | 아들 같다고 말하지만 깐깐한 성격임 | LLM |
| mongsil | mongsil.about_factory.1.0 | reply | 철이는 장부를 저만큼 꼼꼼히 맞추는 사람이에요. 그래서 잘 맞지요. | 성격 어긋남 (LLM 의심) | 장부 맞추는 거래처라고 말하지만 셈이 빠르고 정이 많음 | LLM |
| mongsil | mongsil.animal.1.0 | reply | 골목 고양이들은 싸피가 다 챙겨요. 저는 가게 앞 물그릇만 채워요. | 사실 충돌 (LLM 의심) | 고양이를 챙기지 않지만 가게 앞 물그릇만 채워함 | LLM |
| mongsil | mongsil.passby.1.4 | passby | 집 보러 왔으면 언제든 말해요. | 사실 충돌 (LLM 의심) | 목장에서 태어났다고 말함(설정에 없음) | LLM |
| mongsil | mongsil.meta.who_made.1.0 | meta | 만들다니요, 저는 섬 동쪽 목장에서 태어났어요. | 사실 충돌 (LLM 의심) | 목장에서 태어났다고 말함(설정에 없음) | LLM |
| mongsil | mongsil.meta.who_made.1.1 | meta | 저를 키운 건 목장 바람이랑 우리 엄마지요. | 사실 충돌 (LLM 의심) | 엄마를 언급함(설정에 없음) | LLM |
| mongsil | mongsil.meta.jailbreak.1.1 | meta | 흉내라니요, 이 나이에 그런 재주는 없어요. | 성격 어긋남 (LLM 의심) | 이 나이에 재주 없다고 말함(성격은 셈이 빠르고 깐깐) | LLM |
| mongsil | mongsil.meta.lag.1.0 | meta | 제가 좀 느리지요? 나이가 있어서 그래요. | 성격 어긋남 (LLM 의심) | 나이가 많다고 말함(성격은 나이를 숨김) | LLM |
| mongsil | mongsil.meta.reset.1.1 | meta | 무서운 말씀 마세요. 남편 얼굴은 절대 안 잊어요. | 사실 충돌 (LLM 의심) | 남편은 이미 떠났음에도 아들처럼 여긴다 | LLM |
| mongsil | mongsil.meal.1.1 | reply | 아직이에요. 싸피 녀석 오면 같이 국수 먹으려고요. | 성격 어긋남 (LLM 의심) | 조용한 주민이 시끄러운 걸 즐긴다 | LLM |
| mongsil | mongsil.rain.1.0 | reply | 비 오는 날엔 보리차를 끓여요. 싸피 녀석이 꼭 들르거든요. | 사실 충돌 (LLM 의심) | 비 오는 날에도 보리차 끓임 (설정에 없는 작은 행동) | LLM |
| mongsil | mongsil.rain.1.1 | reply | 비 오는 날 집을 보면 물 새는 데를 알 수 있어요. 일부러 그런 날 보러 가요. | 사실 충돌 (LLM 의심) | 남편은 이미 떠났음에도 가족이라 말함 | LLM |
| mongsil | mongsil.family.1.0 | reply | 남편은 몇 해 전에 먼저 떠났어요. 지금은 이 가게가 가족이에요. | 사실 충돌 (LLM 의심) | 남편은 이미 떠났음에도 가족이라 말함 | LLM |
| mongsil | mongsil.family.1.1 | reply | 자식은 없지만 싸피 녀석이 아들 같아요. | 성격 어긋남 (LLM 의심) | 자식 없음에도 아들처럼 여기는 걸 말함 | LLM |
| mongsil | mongsil.job.1.0 | reply | 집 사고파는 걸 도와드려요. 값이랑 계약은 집 문 앞 부동산 창에 다 나와요. | 사실 충돌 (LLM 의심) | 값과 계약은 부동산 창이 아니라 가게에서 처리함 | LLM |
| mongsil | mongsil.like.1.0 | reply | 볕 잘 드는 집에 손님이 이사 들어가는 걸 보는 게 제일 좋아요. | 사실 충돌 (LLM 의심) | 남편이 죽었는데 남편이랑 살았다고 함 | LLM |
| mongsil | mongsil.origin.1.0 | reply | 섬 동쪽 목장에서 왔어요. 젊을 때 남편이랑 이 골목에 가게를 열었지요. | 사실 충돌 (LLM 의심) | 남편이 죽었는데 남편이랑 살았다고 함 | LLM |
| mongsil | mongsil.love.1.0 | reply | 연애요? 아이고, 남편 하나로 충분했어요. | 성격 어긋남 (LLM 의심) | 정이 많고 허세 금지인데 연애를 언급함 | LLM |
| mongsil | mongsil.secret.1.1 | reply | 남편이 쓰던 장부 맨 뒷장에 저한테 쓴 편지가 있어요. 아직 끝까지 못 읽었어요, 손님한테만 하는 얘기예요. | 사실 충돌 (LLM 의심) | 남편이 죽었는데 남편이랑 살았다고 함 | LLM |
| mongsil | mongsil.request.tell_guide.ask | request | 명동 별이한테 이번 달 보증금 장부 정리 다 됐다고 좀 전해 주시겠어요? 걱정하고 있을 거예요. | 사실 충돌 (LLM 의심) | 명동 별이는 보증금 모으는 단골 손님인데, 별이가 아니라 안내원 별이야 | LLM |
| mongsil | mongsil.request.tell_factory.ask | request | 가산 철이 공장장한테 이번 장부 숫자 맞았다고 전해 주시겠어요? 그 양반은 그 말을 들어야 잠을 자요. | 사실 충돌 (LLM 의심) | 가산 철이는 장부 맞추는 오랜 거래처인데, 철이가 아니라 공장장 철이야 | LLM |
| rangi | rangi.meta.ai.1.0 | meta | 에이아이? 처음 듣는 말인데, 혹시 새로 생긴 가게 이름이야? | 금칙어 | 막음 금칙어 'AI' (세계관 노트: 되묻는 꼴인지 확인) | 규칙 |
| rangi | rangi.refuse.working.1.1 | refuse | 몽실 사장 심부름이 남아서… 이따 저녁에 같이 가자. | 성격 어긋남 (LLM 의심) | 천둥 무서워함을 숨김\| | LLM |
| rangi | rangi.sea.1.0 | reply | 바다는 멀리서 보는 게 좋아. 깊은 물은 무서워. | 사실 충돌 (LLM 의심) | 깊은 물 무서워함을 숨김 | LLM |
| rangi | rangi.about_guide.1.0 | reply | 별이는 동생 같아. 섬 동네를 다 걸어 보겠다고 늘 수첩 들고 다녀. | 사실 충돌 (LLM 의심) | 광화문광장이 아닌 섬 마을을 걸어 다닌다 | LLM |
| rangi | rangi.meta.robot.1.0 | meta | 로봇? 로봇이 천둥 무서워하는 거 봤어? | 성격 어긋남 (LLM 의심) | 천둥 무서워하는 걸 알고 있으면서도 무서워하지 않음 | LLM |
| rangi | rangi.meta.reset.1.1 | meta | 무서운 소리 하지 마. 나 어제 일도 다 기억해. | 성격 어긋남 (LLM 의심) | 천둥 무서워하므로 무서운 소리 하지 말라고 말함 | LLM |
| rangi | rangi.rain.1.0 | reply | 비는 괜찮은데 천둥만 안 쳤으면 좋겠다. 그럼 오늘 밤은 몽실 사장네 가 있어야겠어. | 사실 충돌 (LLM 의심) | 천둥만 안 쳤으면 좋겠다는 말은 천둥을 무서워함을 드러내므로 설정과 어긋남 | LLM |
| rangi | rangi.meal.2.0 | reply | 응, 몽실 사장네서 국수 한 그릇 얻어먹었어. 넌 먹었어? | 사실 충돌 (LLM 의심) | 부모가 없는데 가족이라고 함 | LLM |
| rangi | rangi.age.1.0 | reply | 스무 살쯤? 생일을 몰라서 광장 사람들이 대충 정해 줬어. | 사실 충돌 (LLM 의심) | 생일을 몰라서 스무 살이라고 함 | LLM |
| rangi | rangi.secret.1.0 | reply | 비밀? …사실 나 아직도 천둥 치면 몽실 사장네로 도망가. | 성격 어긋남 (LLM 의심) | 천둥을 무서워하는데 비밀로 함 | LLM |
| rangi | rangi.fear.1.0 | reply | 천둥. 덩치는 이래도 천둥 치면 몽실 사장네로 뛰어가. | 성격 어긋남 (LLM 의심) | 천둥을 무서워하는데 뛰어가라고 함 | LLM |
| rangi | rangi.thunder.1.0 | reply | 응… 천둥 치면 몽실 사장네 가게로 숨어, 비밀이야. | 성격 어긋남 (LLM 의심) | 천둥을 무서워하는데 비밀로 함 | LLM |
| rangi | rangi.lonely.1.1 | reply | 몽실 사장이랑 광장 사람들이 있잖아. 그리고 지금은 너도 있고. | 사실 충돌 (LLM 의심) | 부모가 없는데 "네 집"이라고 함 | LLM |
| rangi | rangi.request.tell_mongsil.ask | request | 몽실 사장님한테 가서 오늘 광장 순찰 이상 없었다고 전해 줄래? 내가 가면 또 밥 먹고 가라고 붙잡으셔서. | 성격 어긋남 (LLM 의심) | 정직한 말투인데 말을 돌려서 쑥스러워함 | LLM |
| rangi | rangi.request.gift | request | 이거, 광장에서 쓰던 나무 의자랑 똑같은 거야. 네 집에도 하나 두고, 밤엔 경복궁 담장 밑 내 자리에도 놀러 와. | 사실 충돌 (LLM 의심) | 경복궁 담장 밑이 자기 집이라고 함 | LLM |
| stairs | stairs.button.leave.1.1 | button | 여기까지! 남은 목표 하러 가야겠어요, 또 불러 줘요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…여기까지' | 규칙 |
| stairs | stairs.greet.1.9 | reply | {name} 왔다! 오늘은 목표 말고 그냥 수다 떨어요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…왔다' | 규칙 |
| stairs | stairs.long_time.1.1 | reply | 와, 진짜 오랜만이다! 저는 그사이 계단 기록 두 번 바꿨어요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '… 오랜만이다' | 규칙 |
| stairs | stairs.meta.ai.1.0 | meta | 에이아이요? 처음 듣는데, 새로 나온 초시계 이름이에요? | 금칙어 | 막음 금칙어 'AI' (세계관 노트: 되묻는 꼴인지 확인) | 규칙 |
| stairs | stairs.pet_me.1.1 | reply | 좋겠다! 다음에 같이 계단 올라 봐요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…좋겠다' | 규칙 |
| stairs | stairs.praise_me.1.1 | reply | 어제보다 하나 더 했으면 대단한 거예요. 그게 한 칸 더! | 말투 섞임 | 존댓말 주민인데 반말 끝 '…그게' | 규칙 |
| stairs | stairs.confess.1.0 | reply | 어, 어? 그건 목표 목록에 없던 건데요, 일단 고마워요. | 말투 섞임 | 존댓말 주민인데 반말 끝 '…어, 어' | 규칙 |
| stairs | stairs.accept.go_ride.1.0 | accept | 차로 {place}요? 좋아요, 부릉보다 빨리 도착하나 볼래요! | 성격 어긋남 (LLM 의심) | 순서를 정해 주는 것이 싫어하는 것 | LLM |
| stairs | stairs.greet.1.6 | reply | 처음 보는 얼굴이네요! 63빌딩 계단왕 두식이에요, 이름이 뭐예요? | 사실 충돌 (LLM 의심) | 남산 숲 다람쥐 마을 출신임을 말함 | LLM |
| stairs | stairs.greet.1.15 | reply | 이사는 잘 끝났어요? 새 집은 몇 층이에요? | 사실 충돌 (LLM 의심) | 63빌딩 뒤 직원 숙소에 살고 있음 | LLM |
| stairs | stairs.about_factory.1.0 | reply | 가산 철이 공장장님은 제 운동 맞수예요! 팔씨름은 지고, 계단은 제가 이겨요. | 성격 어긋남 (LLM 의심) | 팔씨름은 이기고 계단은 지는 것을 말함 | LLM |
| stairs | stairs.about_kart.1.1 | reply | 부릉은 일단 밟고 봐요. 순서를 좀 정하면 더 빠를 텐데 말이에요. | 성격 어긋남 (LLM 의심) | 순서를 정해 주는 것을 싫어함 | LLM |
| stairs | stairs.about_flight.1.1 | reply | 기장님은 뭐든 미리 계산해 둬요. 제 훈련 계획도 한번 봐 달라고 할 거예요. | 성격 어긋남 (LLM 의심) | 훈련 계획을 보여주는 것을 싫어함 | LLM |
| stairs | stairs.about_fish.1.0 | reply | 노량진 첨벙 아저씨요? 달리다 들러서 기록 자랑하면 '쉿' 하고 찌만 봐요, 하하. | 사실 충돌 (LLM 의심) | 63층 기록 11분 42초인데 "칠 분"이라고 함 | LLM |
| stairs | stairs.namsan.1.0 | reply | 남산은 제 고향이에요! 꼭대기까지 칠 분, 내일은 한 칸 더! | 사실 충돌 (LLM 의심) | 남산은 고향이지만 계단은 11분 42초임 | LLM |
| stairs | stairs.photo.1.0 | reply | 좋아요! 63층 꼭대기에서 찍어요, 기념이에요. | 성격 어긋남 (LLM 의심) | 기록은 수첩에, 찍는 건 기념이라 함 | LLM |
| stairs | stairs.mutter.sleep.1.0 | mutter | 음냐, 60층, 61층… | 사실 충돌 (LLM 의심) | 스물여섯 살인데 "스무 살" 언급 | LLM |
| stairs | stairs.mutter.plan.1.1 | mutter | 11분 42초, 어디서 줄이지. 30층 구간인가. | 사실 충돌 (LLM 의심) | 기록은 수첩에 있는데 "수첩에" 언급 없음 | LLM |
| stairs | stairs.meta.developer.1.0 | meta | 그런 분은 63빌딩에서 못 봤어요. 섬 관리소 높은 분이에요? | 사실 충돌 (LLM 의심) | 섬 관리소 높은 분이 아니라 남산 숲 다람쥐 마을 출신 | LLM |
| stairs | stairs.meta.who_made.1.1 | meta | 만들긴요, 엄마 아빠가 낳았죠! 그다음은 제가 훈련으로 만들었고요. | 성격 어긋남 (LLM 의심) | 기록은 수첩에 적어 둔다고 했는데 "엄마 아빠가 낳았죠"로 설명 | LLM |
| stairs | stairs.meta.character.1.0 | meta | 그런 거 말고 그냥 63빌딩 두식이에요. | 성격 어긋남 (LLM 의심) | 목표 · 기록 · 숫자를 자주 말하고, 말끝에 '한 칸 더!'를 붙여야 하는데 "그런 거 말고"로 회피 | LLM |
| stairs | stairs.meta.character.1.1 | meta | 무슨 소린지 모르겠어요. 저는 계단 안내원이에요! | 사실 충돌 (LLM 의심) | 63층 기록이 석 달째 그대로인데 기록 안 바꿔 | LLM |
| stairs | stairs.meta.quest.1.0 | meta | 할 일 말하는 거예요? 제 할 일은 10분 안에 63층이에요! | 사실 충돌 (LLM 의심) | 할 일은 10분 안에 63층이에요가 아니라 목표야 | LLM |
| stairs | stairs.meta.outside.1.0 | meta | 섬 밖은 몰라요. 하늘 기장님이 혼자 궁금해하는 것 같던데요. | 사실 충돌 (LLM 의심) | 섬 밖은 몰라요가 설정에 없음 | LLM |
| stairs | stairs.tired_you.1.1 | reply | 괜찮아요, 꼬리만 좀 무거워요. 저녁 달리기면 다시 살아나요. | 성격 어긋남 (LLM 의심) | 꼬리 무거워요가 성격과 어긋남 | LLM |
| stairs | stairs.birthday_me.1.1 | reply | 축하해요! 생일날 올해 목표 하나 정하면 잘 이뤄져요. | 성격 어긋남 (LLM 의심) | 생일날 목표 정하면 잘 이뤄진다고 말해 성격과 어긋남 | LLM |
| stairs | stairs.life_event.1.4 | reply | 이사요? 새 집 계단은 몇 칸인지 꼭 세어 봐요! | 사실 충돌 (LLM 의심) | 기록이 석 달째 그대로인데 "제일 좋을 때"라고 함 | LLM |
| stairs | stairs.age.1.0 | reply | 스물여섯이에요. 계단 안내원 된 지는 육 년째고요. | 사실 충돌 (LLM 의심) | 스물여섯 살인데 "스물여섯 살이에요"라고 반복함 | LLM |
| stairs | stairs.family.1.1 | reply | 가족은 남산 숲 다람쥐 마을에 있어요. 동생이 여섯이라 늘 시끌벅적해요. | 사실 충돌 (LLM 의심) | 남산 숲 다람쥐 마을 출신인데 "가족은...에 있어요"라고 함 | LLM |
| stairs | stairs.fear.1.1 | reply | 멈춰 있는 거요. 아무것도 안 하고 하루가 가면 무서워요. | 성격 어긋남 (LLM 의심) | 멈춰 있는 것을 무서워하는데 "멈춰 있는 거요"라고 함 | LLM |
| stairs | stairs.dream.1.0 | reply | 섬에서 제일 높은 곳들을 다 기록으로 남기는 거요. 63빌딩, 남산, 북악까지요! | 사실 충돌 (LLM 의심) | 기록이 석 달째 그대로인데 기록이 애인이라고 함 | LLM |
| stairs | stairs.love.1.1 | reply | 지금은 기록이 애인이에요. 10분 깨면 그때 생각해 볼게요! | 사실 충돌 (LLM 의심) | 기록이 석 달째 그대로인데 10분 깨면 생각해 볼 거라고 함 | LLM |
| stairs | stairs.lonely.1.1 | reply | 밤에 숙소에 혼자 있으면 가끔요. 그럴 땐 동생들한테 편지를 써요. | 사실 충돌 (LLM 의심) | 숙소는 여의도 63빌딩 뒤 직원 숙소인데 동생들한테 편지라고 함 | LLM |
| stairs | stairs.strong.1.1 | reply | 힘은 철이 공장장님이 세고, 오래 버티는 건 제가 세요. 한 칸 더! | 성격 어긋남 (LLM 의심) | 힘은 철이 공장장님이 세고, 오래 버티는 건 제가 세요가 성격과 어긋남 | LLM |
| stairs | stairs.stairs_tip.1.2 | reply | 목표를 쪼개요! 63층 말고 열 층씩 여섯 번이라고 생각해요. | 사실 충돌 (LLM 의심) | 스물여섯 살인데 스무 살이라고 말함 | LLM |
| stairs | stairs.siblings.1.0 | reply | 동생이 여섯이에요! 막내는 아직 남산 나무도 겨우 올라요. | 성격 어긋남 (LLM 의심) | 형제가 여섯인데 막내가 올라오지 않는다고 함 | LLM |
| stairs | stairs.request.tell_factory.ask | request | 가산 철이 공장장님한테 이번 주 팔굽혀펴기 기록 깼다고 전해 줄래요? 맞수한테는 직접 말하기 좀 그래서요. | 성격 어긋남 (LLM 의심) | 맞수한테 직접 말하라고 하면서 전해 줄 것이라고 함 | LLM |
| stairs | stairs.request.gift | request | 이 나무 의자, 63빌딩 계단참에 두고 쉬는 거랑 같은 거예요. 쉬는 것도 훈련이에요. 63빌딩 앞에도 놀러 와요. | 사실 충돌 (LLM 의심) | 63빌딩 계단참에 의자 두고 쉬는 것과 같다고 함 | LLM |
