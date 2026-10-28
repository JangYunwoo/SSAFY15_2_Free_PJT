package com.ssafy.seoulisland.game;

/**
 * 콘텐츠 등급 (메인스토리.MD "콘텐츠 등급과 메인 스토리 해금 설계").
 * 난이도가 아니라 한 판의 규모와 동글스울 핵심 경험에 가까운 정도다. 각 등급은 메인 차수 하나를 끝내면 자유 이용이 열린다.
 */
public enum ContentTier {
    /** 짧은 체험형 미니게임 — 1차 메인(1~2단계) 완료 후 */
    C(1),
    /** 한 판 규모가 크거나 경제 · 멀티플레이와 이어진 중형 콘텐츠 — 2차 메인(3~4단계) 완료 후 */
    B(2),
    /** 그림 → AI 3D → 월드 사용 핵심 루프 콘텐츠 — 3차 메인(5~6단계) 완료 후 */
    A(3);

    private final int act;

    ContentTier(int act) {
        this.act = act;
    }

    /** 이 등급을 여는 메인 차수 (1~3) */
    public int act() {
        return act;
    }

    /** 예: "1차 메인" */
    public String unlockAfter() {
        return act + "차 메인";
    }

    /** 잠긴 입구에서 보여 줄 정확한 조건. 예: "1차 메인 완료 후 C급 해금" */
    public String lockMessage() {
        return unlockAfter() + " 완료 후 " + name() + "급 해금";
    }
}
