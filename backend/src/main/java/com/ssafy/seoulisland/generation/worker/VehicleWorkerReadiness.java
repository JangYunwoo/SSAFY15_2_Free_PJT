package com.ssafy.seoulisland.generation.worker;

import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.generation.GenerationMode;
import com.ssafy.seoulisland.global.error.*;
import tools.jackson.databind.*;

/** Fail closed before a new charge. A fresh initialized generation worker is separate from a relay or correction worker. */
@Service
public class VehicleWorkerReadiness {
    public static final int PROTOCOL=3;
    public static final Duration FRESH=Duration.ofSeconds(30);
    private final JdbcClient db;
    private final ObjectMapper json;
    private final Clock clock;
    @org.springframework.beans.factory.annotation.Autowired
    public VehicleWorkerReadiness(JdbcClient db,ObjectMapper json) { this(db,json,Clock.systemUTC()); }
    VehicleWorkerReadiness(JdbcClient db,ObjectMapper json,Clock clock) { this.db=db;this.json=json;this.clock=clock; }

    public List<String> record(String worker,JsonNode body) {
        // Old worker protocol: preserve eligible LEGACY queue processing, never
        // advertise public admission or lease work requiring new mode policies.
        if(body==null || (body.isObject() && body.isEmpty())) {
            db.sql("UPDATE vehicle_worker_capabilities SET ready_modes='[]'::jsonb WHERE worker_id=?").param(worker).update();
            return List.of("LEGACY");
        }
        if(!body.isObject() || body.size()!=4 || !body.path("protocolVersion").isInt() || body.path("protocolVersion").asInt()!=PROTOCOL
            || !body.path("workerVersion").isString() || !body.path("workerVersion").asText().matches("[A-Za-z0-9._-]{1,80}")
            || !"hunyuan".equals(body.path("provider").asText()) || !body.path("readyModes").isArray() || body.path("readyModes").size()>3) throw invalid();
        List<String> modes=new ArrayList<>();
        for(JsonNode mode:body.path("readyModes")) {
            if(!mode.isString() || !Set.of("LEGACY","GAME_DESIGN","REALISTIC_PHOTO").contains(mode.asText()) || modes.contains(mode.asText())) throw invalid();
            modes.add(mode.asText());
        }
        Collections.sort(modes);
        db.sql("""
            INSERT INTO vehicle_worker_capabilities(worker_id,protocol_version,worker_version,ready_modes,last_seen_at)
            VALUES(?,?,?,?::jsonb,?) ON CONFLICT(worker_id) DO UPDATE
            SET protocol_version=EXCLUDED.protocol_version,worker_version=EXCLUDED.worker_version,
                ready_modes=EXCLUDED.ready_modes,last_seen_at=EXCLUDED.last_seen_at
            """).param(worker).param(PROTOCOL).param(body.path("workerVersion").asText()).param(json.writeValueAsString(modes))
            .param(OffsetDateTime.ofInstant(clock.instant(),ZoneOffset.UTC)).update();
        return List.copyOf(modes);
    }
    /** Only called after successful lease validation, never on a rejected heartbeat. */
    public void active(String worker) {
        db.sql("UPDATE vehicle_worker_capabilities SET last_seen_at=? WHERE worker_id=? AND protocol_version=?")
            .param(OffsetDateTime.ofInstant(clock.instant(),ZoneOffset.UTC)).param(worker).param(PROTOCOL).update();
    }
    public boolean available(GenerationMode mode) {
        try {
            return db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_worker_capabilities WHERE protocol_version=? AND last_seen_at>? AND ready_modes @> ?::jsonb)")
                .param(PROTOCOL).param(OffsetDateTime.ofInstant(clock.instant().minus(FRESH),ZoneOffset.UTC))
                .param(json.writeValueAsString(List.of(mode.name()))).query(Boolean.class).single();
        } catch(RuntimeException e) { return false; }
    }
    public Set<GenerationMode> readyModes() {
        try {
            Set<GenerationMode> out=EnumSet.noneOf(GenerationMode.class);
            for(String raw:db.sql("SELECT ready_modes::text FROM vehicle_worker_capabilities WHERE protocol_version=? AND last_seen_at>?")
                    .param(PROTOCOL).param(OffsetDateTime.ofInstant(clock.instant().minus(FRESH),ZoneOffset.UTC)).query(String.class).list())
                for(JsonNode mode:json.readTree(raw)) out.add(GenerationMode.valueOf(mode.asText()));
            return Set.copyOf(out);
        } catch(RuntimeException e) { return Set.of(); }
    }
    public void require(GenerationMode mode) {
        if(!available(mode)) throw ApiV1Exception.of(ErrorCode.GENERATION_WORKER_UNAVAILABLE,
            "이 방식의 생성 서버가 준비되지 않았습니다. 지금은 생성 비용을 받거나 작업을 접수하지 않습니다. 기존 차량과 편집은 계속 사용할 수 있습니다.");
    }
    private static ApiV1Exception invalid() { return ApiV1Exception.of(ErrorCode.INVALID_REQUEST,"지원하는 생성 worker 준비 정보를 확인하지 못했습니다."); }
}
