package com.ssafy.seoulisland.game.room;

import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.admin.report.AutomaticChatReportService;
import com.ssafy.seoulisland.island.IslandChatGate;
import com.ssafy.seoulisland.island.IslandChatLog;
import com.ssafy.seoulisland.island.TextFilter;

/**
 * 게임방 채팅 거르기 (섬 채팅과 같은 기준): 채팅 제한(정지 · 뮤트)이면 거절, 금칙어는 가리고 자동 신고, 걸러진 줄은 채팅 기록(관리자 열람)에 남긴다.
 * 배틀로얄 · 축구 방이 같이 쓴다. place 는 {@code <게임>:<방 번호>}.
 */
@Component
public class RoomChatModeration {
    /** text = 보낼 글 (거절이면 null) · refusal = 보낸 사람에게만 보일 거절 이유 */
    public record Result(String text, String refusal) {
    }

    private final ObjectProvider<IslandChatGate> gates;
    private final IslandChatLog log;
    private final AutomaticChatReportService reports;

    @Autowired
    public RoomChatModeration(ObjectProvider<IslandChatGate> gates, IslandChatLog log, AutomaticChatReportService reports) {
        this.gates = gates;
        this.log = log;
        this.reports = reports;
    }

    /** 테스트 · 스프링 없이 만든 서비스: 금칙어만 가림 */
    public RoomChatModeration() {
        this(null, null, null);
    }

    public Result moderate(UUID playerId, String publicId, String name, String place, String text, long now) {
        if (gates != null) {
            for (IslandChatGate gate : gates.orderedStream().toList()) {
                String refusal = gate.chatRefusal(playerId);
                if (refusal != null) {
                    return new Result(null, refusal);
                }
            }
        }
        String censored = TextFilter.censor(text);
        var original = new IslandChatLog.Line(playerId, publicId, name, place, text, now);
        if (reports != null && !censored.equals(text)) {
            try {
                reports.report(UUID.randomUUID(), original, censored);
            } catch (RuntimeException failure) {
                return new Result(null, "채팅을 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.");
            }
        }
        if (log != null) {
            log.record(new IslandChatLog.Line(playerId, publicId, name, place, censored, now));
        }
        return new Result(censored, null);
    }
}
