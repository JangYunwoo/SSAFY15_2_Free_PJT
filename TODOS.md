# TODOS

## 협동 건설 퀘스트: 정산 결과 DB 선기록

- **What:** 판이 끝나면 보상·완공도 정산 결과를 먼저 DB에 기록하고, 지급과 반영은 그 기록을 보고 재시도한다.
- **Why:** 지금은 PENDING 정산이 메모리에만 있어서 서버가 재시작되면 보상과 완공도가 사라진다(docs/designs/coop-build-quest.md 전제 3).
- **Pros:** 재시작해도 보상이 사라지지 않는다. 다중 인스턴스로 가는 첫걸음이다.
- **Cons:** 테이블 1개와 재시도 작업이 늘어난다. 시연에는 필요 없다.
- **Context:** 시연 범위에서는 손실을 허용하기로 했다(eng review D5, 2026-10-21). 실유저 공개 전에 한다. 시작점은 `coop/CoopService`의 정산 호출부와 `world/SiteProgressService`다.
- **Depends on / blocked by:** 협동 건설 퀘스트 1차 구현(T1~T5).
