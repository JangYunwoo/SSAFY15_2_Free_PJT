package com.ssafy.seoulisland.lottery;

import java.util.LinkedHashMap;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.island.Island;

/**
 * 추첨 시각이 지난 회차를 추첨하고, 섬에 있는 모두에게 { t:lotto } 로 알린다.
 * 서버가 꺼져 있던 동안 지난 회차도 다시 켜지면 순서대로 추첨한다.
 */
@Component
public class LotteryScheduler {
    private static final Logger log = LoggerFactory.getLogger(LotteryScheduler.class);

    private final LotteryService lottery;
    private final Island island;

    public LotteryScheduler(LotteryService lottery, Island island) { this.lottery = lottery; this.island = island; }

    @Scheduled(fixedDelayString = "${app.lottery.draw-check-ms:10000}", initialDelayString = "${app.lottery.draw-check-ms:10000}")
    public void run() {
        try {
            for (var d : lottery.drawDue()) {
                log.info("로또 {}회 추첨: {} (판매 {}냥, 은행 {}냥, 지급 {}냥, 이월 {}냥)",
                        d.roundNo(), d.numbers(), d.split().sales(), d.split().bankCut(), d.split().paid(), d.split().leftover());
                Map<String, Object> msg = new LinkedHashMap<>();
                msg.put("t", "lotto");
                msg.put("roundNo", d.roundNo());
                msg.put("numbers", d.numbers());
                msg.put("winners", d.split().tiers().stream().map(LotteryRules.Tier::winners).toList());
                island.announce(msg);
            }
        } catch (RuntimeException e) {
            log.warn("로또 추첨 실패 (다음 확인 때 다시 시도): {}", e.getMessage(), e);
        }
    }
}
