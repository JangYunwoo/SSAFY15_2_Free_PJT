package com.ssafy.seoulisland.admin.report;

import com.ssafy.seoulisland.island.IslandChatLog;
import com.ssafy.seoulisland.island.LayaChatModerator;
import java.time.Instant;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/** 자동 판정은 사람이 제출한 신고의 한도·자기 신고 규칙과 분리한다. 제재는 관리자가 결정한다. */
@Service
public class AutomaticChatReportService {
    private final JdbcClient db;
    private final JsonMapper json;

    public AutomaticChatReportService(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    @Transactional
    public void report(UUID messageId, IslandChatLog.Line line, LayaChatModerator.Decision decision) {
        Map<String, Object> moderation = new LinkedHashMap<>();
        moderation.put("provider", "LAYA");
        moderation.put("model", decision.model());
        moderation.put("modelAvailable", decision.probability() != null);
        if (decision.probability() != null) moderation.put("probability", decision.probability());
        moderation.put("basis", decision.basis());
        moderation.put("messageId", messageId);
        Map<String, Object> evidence = Map.of(
                "capturedAt", Instant.ofEpochMilli(line.at()).toString(),
                "target", Map.of("playerId", line.playerId(), "publicId", line.publicId(),
                        "nickname", line.name(), "place", line.place()),
                "chat", List.of(Map.of("at", Instant.ofEpochMilli(line.at()).toString(),
                        "who", "TARGET", "name", line.name(), "place", line.place(), "text", line.text())),
                "context", List.of(),
                "moderation", moderation);
        db.sql("""
                INSERT INTO player_reports
                    (id, reporter_player_id, target_player_id, type, description, evidence, place, source)
                VALUES (?, NULL, ?, 'ABUSE', 'Laya 채팅 검열: 욕설 자동 신고', ?::jsonb, ?, 'LAYA')
                ON CONFLICT (id) DO NOTHING
                """).params(messageId, line.playerId(), json.writeValueAsString(evidence), line.place()).update();
    }
}
