package com.ssafy.seoulisland.coop;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.coop.CoopSettings.Point;
import com.ssafy.seoulisland.coop.CoopSettings.Site;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 공사 현장 완공도 (site_progress). 판 하나는 {@code site_contributions} 의 열쇠로 한 번만 반영된다.
 *
 * <p>단계 구간 (max_progress 기준): 0 빈 터 · 20% 이상 골조 · 100% 완공.
 */
@Service
public class CoopSites {

    /** 이번 반영 결과. 이미 반영된 판이면 {@code applied=false} */
    public record Applied(boolean applied, String siteId, int progress, int maxProgress, int oldStage, int stage) {
        boolean stageUp() { return stage > oldStage; }
    }

    private final JdbcClient db;
    private final CoopSettings settings;

    public CoopSites(JdbcClient db, CoopSettings settings) {
        this.db = db;
        this.settings = settings;
    }

    static int stage(int progress, int max) {
        if (progress >= max) {
            return 2;
        }
        return progress * 5 >= max ? 1 : 0;
    }

    /** 설정의 현장이 DB 에 없으면 정산이 영원히 실패하므로 서버를 띄우지 않는다 */
    @EventListener(ApplicationReadyEvent.class)
    public void verify() {
        for (Site s : settings.sites()) {
            boolean ok = db.sql("SELECT count(*) FROM site_progress WHERE site_id=?").param(s.id()).query(Long.class).single() == 1;
            if (!ok) {
                throw new IllegalStateException("app.coop.sites 의 현장 '" + s.id() + "' 가 site_progress 에 없어요. 마이그레이션에 시드 행을 추가해 주세요.");
            }
        }
    }

    /**
     * 판 하나의 조립 수를 현장에 더한다. 같은 판을 다시 불러도 한 번만 오른다.
     *
     * <p>현장 행을 먼저 잠그고 나서 기여 행을 넣는다. 반대로 하면 기여 행의 외래 키가 현장 행에 공유 잠금을 걸어서,
     * 동시에 끝난 두 판이 서로의 잠금을 기다리며 교착된다 (CoopPostgresTest 가 실제로 재현함).
     */
    @Transactional
    public Applied apply(UUID sessionId, String siteId, int delta) {
        Map<String, Object> row = db.sql("SELECT progress,max_progress,stage FROM site_progress WHERE site_id=? FOR UPDATE")
                .param(siteId).query().singleRow();
        int inserted = db.sql("INSERT INTO site_contributions(session_id,site_id,delta) VALUES(?,?,?) ON CONFLICT (session_id) DO NOTHING")
                .params(sessionId, siteId, delta).update();
        int progress = ((Number) row.get("progress")).intValue();
        int max = ((Number) row.get("max_progress")).intValue();
        int oldStage = ((Number) row.get("stage")).intValue();
        if (inserted == 0) {
            return new Applied(false, siteId, progress, max, oldStage, oldStage);
        }
        int next = (int) Math.min((long) progress + delta, max);
        int stage = stage(next, max);
        db.sql("UPDATE site_progress SET progress=?,stage=?,updated_at=now() WHERE site_id=?").params(next, stage, siteId).update();
        return new Applied(true, siteId, next, max, oldStage, stage);
    }

    /** dev 전용: 시연 준비용으로 완공도를 직접 맞춘다 (단계도 같이 다시 계산) */
    @Transactional
    public Applied set(String siteId, int progress) {
        List<Map<String, Object>> rows = db.sql("SELECT max_progress,stage FROM site_progress WHERE site_id=? FOR UPDATE")
                .param(siteId).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiProblem(404, "SITE_NOT_FOUND", "공사 현장을 찾을 수 없어요.");
        }
        int max = ((Number) rows.get(0).get("max_progress")).intValue();
        int oldStage = ((Number) rows.get(0).get("stage")).intValue();
        int next = Math.max(0, Math.min(progress, max));
        int stage = stage(next, max);
        db.sql("UPDATE site_progress SET progress=?,stage=?,updated_at=now() WHERE site_id=?").params(next, stage, siteId).update();
        return new Applied(true, siteId, next, max, oldStage, stage);
    }

    /** 모든 현장: 배치(납품함 · 조립대 · 자재 자리)와 지금 완공도. 손님도 본다 */
    public List<Map<String, Object>> list() {
        Map<String, Map<String, Object>> rows = new LinkedHashMap<>();
        for (Map<String, Object> r : db.sql("SELECT site_id,progress,max_progress,stage FROM site_progress").query().listOfRows()) {
            rows.put((String) r.get("site_id"), r);
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Site s : settings.sites()) {
            Map<String, Object> r = rows.get(s.id());
            Map<String, Object> v = new LinkedHashMap<>();
            v.put("siteId", s.id());
            v.put("name", s.name());
            v.put("x", s.x());
            v.put("z", s.z());
            v.put("zoneRadius", s.zoneRadius());
            v.put("reach", settings.reach());
            v.put("bin", point(s, s.bin()));
            v.put("slots", s.slots().stream().map(p -> point(s, p)).toList());
            v.put("progress", r == null ? 0 : ((Number) r.get("progress")).intValue());
            v.put("maxProgress", r == null ? 0 : ((Number) r.get("max_progress")).intValue());
            v.put("stage", r == null ? 0 : ((Number) r.get("stage")).intValue());
            out.add(v);
        }
        return out;
    }

    static Map<String, Object> message(Applied a) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", "coop.site");
        m.put("siteId", a.siteId());
        m.put("progress", a.progress());
        m.put("maxProgress", a.maxProgress());
        m.put("stage", a.stage());
        m.put("stageUp", a.stageUp());
        return m;
    }

    private static Map<String, Object> point(Site s, Point p) {
        return Map.of("x", s.x() + p.x(), "z", s.z() + p.z());
    }
}
