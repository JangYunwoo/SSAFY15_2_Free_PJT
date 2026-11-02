package com.ssafy.seoulisland.casino;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.QuestService;

/**
 * 카지노 안전 장치 (13번 6장).
 *
 * <p><b>하루 순손실 한도</b> ({@code CASINO_DAILY_LOSS_CAP}, 기본 켜짐 · 3,000냥): 오늘(한국시간 오전 5시 기준,
 * {@link QuestService#periodStart}) 카지노로 들어간 냥에서 돌아온 냥을 뺀 값. 칩을 살 때 냥이 들어가고(CASINO_CHIP_BUY)
 * 되팔 때 돌아온다(CASINO_CHIP_SELL). 옛 냥 판(CASINO_BET · CASINO_PRIZE)도 같이 센다.
 * 칩은 산 순간 이미 손실로 세므로 칩으로 하는 판은 막지 않고, 새로 냥을 거는 곳(칩 사기 · 옛 냥 판)만 막는다.
 * 되팔기는 언제나 허용한다.
 *
 * <p><b>칩 현금화 한도</b> ({@code CASINO_CASHOUT_GUARD}, 기본 켜짐): 라운지는 무료 칩(첫 입장 · 하루 지원)을 주고
 * 칩 1개 = 100냥으로 되팔 수 있어서, 막지 않으면 무료 칩을 그대로 냥으로 바꿀 수 있다. 그래서 되팔 수 있는 칩은
 * 지금까지 냥으로 산 칩 − 되판 칩까지다. 카지노는 냥을 새로 만들지 않는다 ({@code IncomeSource.CASINO countsAsIncome=false}).
 *
 * <p>호출자는 같은 트랜잭션에서 그 플레이어의 players 행을 먼저 잠근다 (FOR UPDATE). 그래야 동시 요청이 한 줄로 서서
 * 한도를 함께 넘지 못한다.
 */
@Component
public class CasinoDailyLossCap {
    static final String NYANG_REASONS = "('CASINO_CHIP_BUY','CASINO_CHIP_SELL','CASINO_BET','CASINO_PRIZE')";

    private final JdbcClient db;
    private final boolean enabled;
    private final long cap;
    private final boolean cashoutGuard;

    public CasinoDailyLossCap(JdbcClient db,
            @Value("${app.casino.daily-loss-cap.enabled:true}") boolean enabled,
            @Value("${app.casino.daily-loss-cap.amount:3000}") long cap,
            @Value("${app.casino.cashout-guard:true}") boolean cashoutGuard) {
        if (cap < 0) throw new IllegalArgumentException("casino daily loss cap");
        this.db = db;
        this.enabled = enabled;
        this.cap = cap;
        this.cashoutGuard = cashoutGuard;
    }

    /** 오늘(오전 5시 기준) 카지노 순손실 냥. 땄으면 음수. */
    public long netLossToday(UUID player, Instant now) {
        return -db.sql("SELECT coalesce(sum(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type IN "
                        + NYANG_REASONS + " AND created_at >= ?")
                .params(player, Timestamp.from(QuestService.periodStart(now))).query(Long.class).single();
    }

    /** 새로 stake 냥을 걸어도 오늘 순손실이 한도를 넘지 않는지. 넘으면 422 CASINO_DAILY_LOSS_CAP. */
    public void requireRoom(UUID player, long stake, Instant now) {
        if (!enabled || stake <= 0) return;
        long loss = netLossToday(player, now);
        if (loss > cap - stake) {
            long remaining = Math.max(0, cap - loss);
            throw new ApiProblem(422, "CASINO_DAILY_LOSS_CAP",
                    remaining == 0 ? "오늘은 여기까지! 카지노 하루 손실 한도(" + String.format("%,d", cap) + "냥)에 닿았어요. 내일 오전 5시에 다시 열려요."
                            : "오늘 카지노에 더 쓸 수 있는 냥은 " + String.format("%,d", remaining) + "냥이에요.",
                    Map.of("cap", cap, "netLossToday", Math.max(0, loss), "remaining", remaining));
        }
    }

    /** 지금까지 냥으로 산 칩 − 되판 칩 (되팔 수 있는 최대). */
    public long cashableChips(UUID player) {
        long netNyang = -db.sql("SELECT coalesce(sum(amount),0) FROM coin_transactions WHERE player_id=? AND reason_type IN ('CASINO_CHIP_BUY','CASINO_CHIP_SELL')")
                .param(player).query(Long.class).single();
        return Math.max(0, netNyang / CasinoChipService.NYANG_PER_CHIP);
    }

    /** quantity 칩을 되팔 수 있는지. 무료 칩 · 그 칩으로 딴 몫은 냥으로 못 바꾼다. */
    public void requireCashable(UUID player, long quantity) {
        if (!cashoutGuard) return;
        long cashable = cashableChips(player);
        if (quantity > cashable)
            throw new ApiProblem(422, "CASINO_CASHOUT_LIMIT",
                    "냥으로 바꿀 수 있는 칩은 " + String.format("%,d", cashable) + "개예요. 무료로 받은 칩과 그 칩으로 딴 칩은 카지노 안에서만 쓸 수 있어요.",
                    Map.of("cashableChips", cashable));
    }

    /** 화면 표시용: 오늘 순손익 · 한도 · 남은 냥 · 되팔 수 있는 칩. */
    public Map<String, Object> view(UUID player, Instant now) {
        long loss = netLossToday(player, now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", enabled);
        out.put("cap", cap);
        out.put("netLossToday", loss);
        out.put("remaining", enabled ? Math.max(0, cap - loss) : null);
        out.put("reached", enabled && loss >= cap);
        out.put("expectedReturnPer100", 92);
        out.put("cashoutGuard", cashoutGuard);
        out.put("cashableChips", cashoutGuard ? cashableChips(player) : null);
        return out;
    }
}
