package com.ssafy.seoulisland.admin;

import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.IslandChatHistory;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AdminChatHistoryController {
    private final AdminGuard admins;
    private final IslandChatHistory history;

    public AdminChatHistoryController(AdminGuard admins, IslandChatHistory history) {
        this.admins = admins;
        this.history = history;
    }

    @GetMapping("/api/v1/admin/chat-history")
    public IslandChatHistory.Page search(@CurrentPlayer PlayerPrincipal me, @RequestParam Map<String, String> params) {
        admins.require(me.accountId());
        try {
            Instant from = Instant.parse(params.getOrDefault("from", ""));
            Instant to = Instant.parse(params.getOrDefault("to", ""));
            int size = Integer.parseInt(params.getOrDefault("size", "50"));
            Long before = params.containsKey("before") ? Long.parseLong(params.get("before")) : null;
            if (!from.isBefore(to) || size < 1 || size > 100 || (before != null && before <= 0)) {
                throw invalid();
            }
            return history.search(from, to, before, size);
        } catch (DateTimeParseException | NumberFormatException malformed) {
            throw invalid();
        }
    }

    private static ApiProblem invalid() {
        return new ApiProblem(400, "INVALID_PARAM", "시작·종료 시각과 조회 개수(1~100), 이전 기록 번호를 확인해 주세요.");
    }
}
