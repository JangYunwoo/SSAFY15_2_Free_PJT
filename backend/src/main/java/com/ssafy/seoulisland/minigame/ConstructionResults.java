package com.ssafy.seoulisland.minigame;

import java.util.UUID;
import com.ssafy.seoulisland.game.xp.GameXpService;

/** 싱글 건설 완료 요약. 냥·XP는 서버가 산출하며 기존 티켓의 중복·시간 검증을 함께 사용한다. */
public final class ConstructionResults {
    private ConstructionResults() {}
    public record Details(int perfect, int good, int misses, int jobs) {}
    public static int jobs(int xp) { return xp >= 700 ? 1 : xp >= 200 ? 2 : 3; }
    public static boolean valid(Details d, int score, int xp) {
        if (d == null || d.jobs() != jobs(xp) || d.perfect() < 0 || d.good() < d.jobs()
                || d.misses() < 0 || d.misses() > 10000 || d.perfect() > d.jobs()*3+1
                || d.perfect()+d.good() != d.jobs()*4+1) return false;
        return score == coins(d);
    }
    public static int coins(Details d) {
        return 300+(int)Math.round(150.0*d.perfect()/(d.perfect()+d.good()+d.misses()));
    }
    public static GameXpService.Award award(UUID ticket, UUID player, int score, double seconds, Details d) {
        return new GameXpService.Award(GameXpService.MINIGAME,ticket.toString(),player,"construction",
                GameXpService.Outcome.COMPLETE,100+d.perfect()*5,null,score,seconds);
    }
}
