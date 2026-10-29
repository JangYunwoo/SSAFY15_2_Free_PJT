package com.ssafy.seoulisland.tutorial;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 신규 가입자 첫 튜토리얼 진행 (player_tutorial).
 *
 * <p>단계: ARRIVAL(서울섬역 도착 컷신) → TALK(김싸피에게 걸어가 말 걸기) → TOUR(섬 생활 소개 컷신) → DONE.
 * 새로고침 · 끊김이면 화면이 저장된 단계의 처음부터 다시 보여 준다. 단계는 앞으로만 간다.
 * 행이 없으면 마이그레이션 뒤에 가입한 신규라서 ACTIVE 로 만든다 (기존 플레이어는 마이그레이션이 COMPLETED 로 넣어 둠).
 */
@Service
public class TutorialService {
    public static final List<String> STEPS = List.of("ARRIVAL", "TALK", "TOUR", "DONE");

    public record Snapshot(String status, String step, boolean active, Instant completedAt) {}

    private final JdbcClient db;

    public TutorialService(JdbcClient db) { this.db = db; }

    @Transactional
    public Snapshot get(UUID playerId) {
        ensure(playerId);
        return row(playerId, false);
    }

    /** 진행 단계 저장. 끝난 튜토리얼이나 뒤로 가는 단계는 그대로 둔다 (다시 보기는 서버를 바꾸지 않음). */
    @Transactional
    public Snapshot advance(UUID playerId, String step) {
        if (!STEPS.contains(step) || "DONE".equals(step)) throw new ApiProblem(400, "INVALID_STEP", "알 수 없는 튜토리얼 단계예요.");
        ensure(playerId);
        Snapshot now = row(playerId, true);
        if (now.active() && STEPS.indexOf(step) > STEPS.indexOf(now.step()))
            db.sql("UPDATE player_tutorial SET step=?, updated_at=now() WHERE player_id=?").params(step, playerId).update();
        return row(playerId, false);
    }

    /** 끝까지 봤거나(skipped=false) 건너뜀(skipped=true). 이미 끝났으면 그대로. */
    @Transactional
    public Snapshot finish(UUID playerId, boolean skipped) {
        ensure(playerId);
        row(playerId, true);
        db.sql("UPDATE player_tutorial SET status=?, step='DONE', completed_at=now(), updated_at=now() WHERE player_id=? AND status='ACTIVE'")
                .params(skipped ? "SKIPPED" : "COMPLETED", playerId).update();
        return row(playerId, false);
    }

    /** 개발용 (local · test 프로필의 TutorialDevController 만 부름): 신규 가입자처럼 처음부터. */
    @Transactional
    public Snapshot reset(UUID playerId) {
        ensure(playerId);
        db.sql("UPDATE player_tutorial SET status='ACTIVE', step='ARRIVAL', started_at=now(), completed_at=NULL, updated_at=now() WHERE player_id=?")
                .param(playerId).update();
        return row(playerId, false);
    }

    private void ensure(UUID playerId) {
        db.sql("INSERT INTO player_tutorial(player_id, status, step) VALUES (?, 'ACTIVE', 'ARRIVAL') ON CONFLICT (player_id) DO NOTHING")
                .param(playerId).update();
    }

    private Snapshot row(UUID playerId, boolean lock) {
        return db.sql("SELECT status, step, completed_at FROM player_tutorial WHERE player_id=?" + (lock ? " FOR UPDATE" : ""))
                .param(playerId).query((rs, i) -> {
                    var done = rs.getTimestamp("completed_at");
                    String status = rs.getString("status");
                    return new Snapshot(status, rs.getString("step"), "ACTIVE".equals(status), done == null ? null : done.toInstant());
                }).single();
    }
}
