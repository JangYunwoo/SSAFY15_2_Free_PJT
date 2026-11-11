package com.ssafy.seoulisland.game.title;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.ops.role.MainJobGate;

/**
 * "동글서울 1등부자" 자동 칭호 (richest_title 한 행).
 *
 * <p>실제 유저(account_type REAL_USER · status ACTIVE) 중 보유 냥(players.coin_balance) 1등에게 붙인다.
 * 돈을 바꾸는 곳이 많아 순간마다 따라가지 않고, 주기적으로({@code app.richest-title.interval-ms}, 기본 1시간) 다시 계산한다.
 * 동점이면 지금 가진 사람이 그대로 갖는다. 1등이 바뀌었을 때만 접속자 이름표를 다시 받게 한다.
 * 이름표 우선순위는 {@code RacingRewardService.titles}: 1등부자 &gt; 관리자 칭호 &gt; 대표 칭호 &gt; 레이싱 칭호.
 */
@Service
public class RichestTitleService {

    private static final Logger log = LoggerFactory.getLogger(RichestTitleService.class);

    private final JdbcClient db;
    private final ObjectProvider<Island> island;
    private MainJobGate mainJobGate;

    public RichestTitleService(JdbcClient db, ObjectProvider<Island> island) {
        this.db = db;
        this.island = island;
    }

    @Autowired(required = false)
    void mainJobGate(MainJobGate gate) { this.mainJobGate = gate; }

    @Scheduled(fixedDelayString = "${app.richest-title.interval-ms:3600000}",
            initialDelayString = "${app.richest-title.initial-delay-ms:60000}")
    public void run() {
        MainJobGate.run(mainJobGate, "richest-title", () -> {
            try {
                refresh();
            } catch (RuntimeException e) {
                log.warn("richest_title.refresh_failed {}", e.toString());
            }
        });
    }

    /** 1등을 다시 계산해 칭호를 옮긴다. @return 칭호 주인이 바뀌었으면 true */
    @Transactional
    public boolean refresh() {
        UUID top = db.sql("""
                SELECT p.id
                  FROM players p JOIN accounts a ON a.id = p.account_id
                 WHERE a.account_type = 'REAL_USER' AND a.status = 'ACTIVE'
                 ORDER BY p.coin_balance DESC,
                          (p.id IS NOT DISTINCT FROM (SELECT player_id FROM richest_title WHERE id = 1)) DESC,
                          p.created_at, p.id
                 LIMIT 1
                """).query(UUID.class).optional().orElse(null);
        boolean changed = db.sql("""
                UPDATE richest_title SET player_id = ?, updated_at = now()
                 WHERE id = 1 AND player_id IS DISTINCT FROM ?
                """).params(top, top).update() == 1;
        if (changed) {
            log.info("richest_title.moved player={}", top);
            island.ifAvailable(i -> i.titlesChanged("racing")); // 접속한 모두의 이름표가 다시 받게
        }
        return changed;
    }

    /** 지금 1등부자 (없으면 null) */
    public UUID holder() {
        return db.sql("SELECT player_id FROM richest_title WHERE id = 1").query(UUID.class).optional().orElse(null);
    }
}
