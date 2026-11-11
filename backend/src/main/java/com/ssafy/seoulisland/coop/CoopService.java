package com.ssafy.seoulisland.coop;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.coop.CoopSession.Left;
import com.ssafy.seoulisland.coop.CoopSession.Out;
import com.ssafy.seoulisland.coop.CoopSettings.Site;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandListener;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;

/**
 * 협동 건설 퀘스트: 현장마다 활성 판 하나, 서버 틱 · 정리 · 정산.
 *
 * <p>판은 메모리에만 있다. 서버가 재시작되면 진행 중인 판과 아직 못 끝낸 정산은 사라진다 (시연 범위에서 허용, TODOS.md).
 *
 * <p>잠금 순서 (교착 방지):
 * <ul>
 *   <li>Island 잠금 → 판 잠금 방향만 있다. 섬 소켓 메시지는 Island 를 잠근 채 여기로 온다.</li>
 *   <li>판을 잠근 채로는 Island 를 부르지 않는다. 메시지는 {@link CoopSession#drain} 으로 꺼내 잠금 밖에서 보낸다.</li>
 *   <li>참가(REST)는 Island 위치를 먼저 읽고(Island 잠금을 놓은 뒤) 이 서비스 → 판 순서로 잠근다.</li>
 * </ul>
 */
@Service
@EnableConfigurationProperties(CoopSettings.class)
public class CoopService implements IslandListener {
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("coop", 100, true);
    }


    private static final Logger log = LoggerFactory.getLogger(CoopService.class);

    private final List<CoopSession> sessions = new CopyOnWriteArrayList<>();
    private final Map<String, Long> recruitedAt = new ConcurrentHashMap<>();
    private final CoopSettings settings;
    private final Island island;
    private final CoopRewards rewards;
    private final CoopSites sites;
    /** 공통 숙련 경험치 (없으면 건너뜀) */
    private CoopXp xp;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void coopXp(CoopXp xp) {
        this.xp = xp;
    }

    /** 끝난 판 정산(DB)을 tick 밖으로 (없으면 = 테스트에서 직접 만듦: 바로 실행) */
    private com.ssafy.seoulisland.ops.OffTickWriter settleWrites = com.ssafy.seoulisland.ops.OffTickWriter.inline();
    /** tick 이 넘긴 정산과 5초 정리의 정산이 겹치지 않게 */
    private final Object settleLock = new Object();

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void offTickWrites(com.ssafy.seoulisland.ops.OffTickWriter writes) {
        this.settleWrites = writes;
    }

    public CoopService(CoopSettings settings, Island island, CoopRewards rewards, CoopSites sites) {
        this.settings = settings;
        this.island = island;
        this.rewards = rewards;
        this.sites = sites;
    }

    static long now() {
        return System.currentTimeMillis();
    }

    // ---------- REST ----------

    public Map<String, Object> join(UUID playerId, String nickname, String siteId) {
        return join(playerId,nickname,siteId,0);
    }

    public Map<String,Object> join(UUID playerId,String nickname,String siteId,int minutes){
        return join(playerId,nickname,siteId,minutes,false);
    }

    public Map<String,Object> joinTeam(UUID playerId,String nickname,String siteId){
        return join(playerId,nickname,siteId,0,true);
    }

    public Map<String,Object> joinTeam(UUID playerId,String nickname,String siteId,boolean lab){
        return join(playerId,nickname,siteId,0,true,lab);
    }
    private Map<String,Object> join(UUID playerId,String nickname,String siteId,int minutes,boolean team){
        return join(playerId,nickname,siteId,minutes,team,false);
    }
    private Map<String,Object> join(UUID playerId,String nickname,String siteId,int minutes,boolean team,boolean lab){
        if(minutes!=0)CoopShifts.validate(minutes);
        Site site = settings.site(siteId);
        if (site == null) {
            throw new ApiProblem(404, "SITE_NOT_FOUND", "공사 현장을 찾을 수 없어요.");
        }
        double[] at = island.positionOf(playerId); // Island 잠금은 여기서 끝남
        if (at == null || Math.hypot(at[0] - site.x(), at[1] - site.z()) > site.zoneRadius()) {
            throw new ApiProblem(409, "NOT_AT_SITE", "공사 현장 가까이 가서 참여해 주세요.");
        }
        long now = now();
        CoopSession session;
        boolean created = false;
        synchronized (this) {
            for (CoopSession s : sessions) {
                if (s.holds(playerId) && !s.site.id().equals(siteId)) {
                    throw new ApiProblem(409, "ALREADY_IN_SESSION", "다른 공사에 참여 중이에요.");
                }
            }
            session = active(siteId);
            if (session == null) {
                session = new CoopSession(site, settings, now,team,lab);
                sessions.add(session);
                created = true;
            }
            if(session.team()!=team||session.labGame()!=(team&&lab))throw new ApiProblem(409,"SESSION_MODE_MISMATCH","다른 방식의 공사가 대기 중이에요. 해당 공사가 끝난 뒤 참여해 주세요.");
            session.join(playerId, nickname, true, at[0], at[1], now);
            if(created&&minutes!=0)session.selectShift(playerId,minutes,now);
        }
        if (created) {
            log.info("공사 시작 대기: {} {} ({})", site.id(), session.id, nickname);
            recruit(site, nickname, now);
        }
        flush(session, now);
        return session.view(now);
    }

    public Map<String, Object> leave(UUID playerId) {
        CoopSession s = mine(playerId);
        if (s == null) {
            throw new ApiProblem(404, "NOT_IN_SESSION", "참여 중인 공사가 없어요.");
        }
        long now = now();
        boolean finished = s.status() == CoopSession.Status.PLAYING;
        s.leave(playerId, Left.VOLUNTARY, now);
        finished = finished && s.status() == CoopSession.Status.FINISHED;
        flush(s, now);
        if (finished || !s.unpaid().isEmpty()) {
            settle(s);
        }
        return s.view(now);
    }

    public Map<String, Object> ready(UUID playerId, boolean ready) {
        CoopSession s = mine(playerId);
        if (s == null) {
            throw new ApiProblem(404, "NOT_IN_SESSION", "참여 중인 공사가 없어요.");
        }
        long now = now();
        s.setReady(playerId, ready, now);
        flush(s, now);
        return s.view(now);
    }

    public Map<String,Object> shift(UUID playerId,int minutes){
        CoopSession s=mine(playerId);
        if(s==null)throw new ApiProblem(404,"NOT_IN_SESSION","참여 중인 공사가 없어요.");
        long now=now();s.selectShift(playerId,minutes,now);flush(s,now);return s.view(now);
    }

    /** 내가 참여 중인 판 (새로고침 뒤 복귀용). 없으면 null */
    public Map<String, Object> me(UUID playerId) {
        CoopSession s = mine(playerId);
        return s == null ? null : s.view(now());
    }

    /** 현장 목록 + 지금 그 현장의 판 상태 (E 프롬프트 문구용) */
    public List<Map<String, Object>> sites() {
        long now = now();
        List<Map<String, Object>> out = sites.list();
        for (Map<String, Object> v : out) {
            v.put("construction", construction((String) v.get("siteId"), now));
            CoopSession s = active((String) v.get("siteId"));
            if (s != null) {
                Map<String, Object> view = s.view(now);
                v.put("session", Map.of("status", view.get("status"),
                        "players", ((List<?>) view.get("players")).size(),
                        "maxPlayers", settings.maxPlayers(),
                        "endsAt", view.getOrDefault("endsAt", 0L),
                        "serverNow", now));
            }
        }
        return out;
    }

    public Map<String, Object> devSetProgress(String siteId, int progress) {
        CoopSites.Applied a = sites.set(siteId, progress);
        Map<String, Object> msg = CoopSites.message(a);
        island.announce(msg);
        return msg;
    }

    // ---------- 섬 소켓 (Island 를 잠근 채로 불림) ----------

    @Override
    public void memberJoined(UUID playerId) {
        CoopSession s = mine(playerId);
        if (s != null) {
            long now = now();
            s.online(playerId, true, now);
            flush(s, now);
        }
    }

    @Override
    public void memberLeft(UUID playerId) {
        CoopSession s = mine(playerId);
        if (s != null) {
            long now = now();
            s.online(playerId, false, now);
            flush(s, now);
        }
    }

    @Override
    public void memberMoved(UUID playerId, double x, double z) {
        // 섬 입구의 위치와 별도 작업장 안의 위치는 서로 덮어쓰지 않는다.
    }

    @Override
    public void memberMessage(UUID playerId, double x, double z, String type, JsonNode m) {
        CoopSession s = mine(playerId);
        if (s == null) {
            return;
        }
        long now = now();
        if (!s.id.toString().equals(m.path("sessionId").asText())) return;
        switch (type) {
            case "coop.labInput" -> s.labInput(playerId,m,now);
            case "coop.move" -> {
                Map<String,Object> pose=s.workshopMove(playerId,m.path("x").asDouble(Double.NaN),
                        m.path("z").asDouble(Double.NaN),m.path("yaw").asDouble(0),now);
                if(pose!=null) for(UUID to:s.audience()) island.tell(to,pose);
            }
            case "coop.pick" -> s.pick(playerId, m.path("id").asInt(0), now);
            case "coop.deliver" -> s.deliver(playerId,m.path("slot").asInt(-1),m.path("task").asInt(-1));
            case "coop.assemble" -> s.assembleStart(playerId, m.path("slot").asInt(-1), m.path("task").asInt(-1), now);
            case "coop.assembleCancel" -> s.assembleCancel(playerId);
            case "coop.hit" -> s.assembleHit(playerId,m.path("slot").asInt(-1),m.path("task").asInt(-1),now);
            case "coop.boost" -> s.boost(playerId,now);
            default -> { }
        }
        flush(s, now);
    }

    // ---------- 서버 틱 · 정리 ----------

    @Scheduled(fixedRate = 100, scheduler = com.ssafy.seoulisland.ops.TickSchedulers.GAME_TICKS)
    public void tick() {
        long started = tickMeter.begin();
        try {
            tickNow();
        } finally {
            tickMeter.end(started);
        }
    }

    private void tickNow() {
        tick(now());
    }

    void tick(long now) {
        for (CoopSession s : sessions) {
            boolean finished = s.tick(now);
            flush(s, now);
            if (finished) {
                settleWrites.run(() -> settle(s)); // tick 스레드에서 DB 를 빌리지 않는다 (TickDbGuard)
            }
        }
    }

    @Scheduled(fixedRate = 5_000)
    public void sweep() {
        sweep(now());
    }

    void sweep(long now) {
        for (CoopSession s : sessions) {
            CoopSession.Sweep r = s.sweep(now);
            flush(s, now);
            settle(s); // 끝난 판 · 지난번에 DB 오류로 못 한 지급 · 반영 다시 시도
            if (r == CoopSession.Sweep.REMOVE) {
                sessions.remove(s);
                log.info("공사 판 정리: {} {} ({})", s.site.id(), s.id, s.status());
            }
        }
    }

    /** 판 잠금 밖에서 DB 지급 · 완공도 반영. 실패하면 PENDING 으로 남아 다음 정리 때 같은 키로 다시 시도 */
    void settle(CoopSession s) {
        synchronized (settleLock) {
            settleNow(s);
        }
    }

    private void settleNow(CoopSession s) {
        List<CoopSession.Result> ledger = s.ledgerPending();
        if (!ledger.isEmpty()) {
            try {
                rewards.record(s.id, s.site.id(), s.outcome().name(), ledger, s::playedSeconds);
                s.ledgerDone();
            } catch (RuntimeException e) {
                log.warn("협동 기여 원장 실패 (다시 시도함): session={} {}", s.id, e.getMessage());
            }
        }
        if (xp != null) {
            for (CoopSession.Result r : s.xpPending()) {
                try {
                    xp.grant(CoopXp.award(s.id, r.playerId(), s.outcome(), r.left(), r.score(), s.playedSeconds(r.playerId())));
                    s.xpDone(r.playerId());
                } catch (RuntimeException e) {
                    log.warn("협동 경험치 실패 (다시 시도함): session={} player={} {}", s.id, r.playerId(), e.getMessage());
                }
            }
        }
        for (CoopSession.Result r : s.unpaid()) {
            try {
                CoopRewards.Paid paid = rewards.pay(s.id, r.playerId(), r.amount());
                s.paid(r.playerId(), paid.granted(), paid.coinBalance());
            } catch (RuntimeException e) {
                log.warn("협동 보상 지급 실패 (다시 시도함): session={} player={} {}", s.id, r.playerId(), e.getMessage());
            }
        }
        if (s.siteApply() == CoopSession.SiteApply.PENDING) {
            try {
                sites.apply(s.id, s.site.id(), s.delta());
                s.siteApplied();
                // 누적 기여는 원장에만 저장한다. 건설 외형은 한 판 진행률을 사용한다.
            } catch (RuntimeException e) {
                log.warn("완공도 반영 실패 (다시 시도함): session={} site={} {}", s.id, s.site.id(), e.getMessage());
            }
        }
        flush(s, now());
    }

    int size() {
        return sessions.size();
    }

    // ---------- 도우미 ----------

    private CoopSession active(String siteId) {
        for (CoopSession s : sessions) {
            if (s.site.id().equals(siteId) && s.status().active()) {
                return s;
            }
        }
        return null;
    }

    private CoopSession mine(UUID playerId) {
        for (CoopSession s : sessions) {
            if (s.holds(playerId)) {
                return s;
            }
        }
        return null;
    }

    /** 잠금 밖에서 보낸다 (판 잠금은 drain 이 끝나면 풀림) */
    private void flush(CoopSession s, long now) {
        List<Out> out = s.drain(now);
        if (out.isEmpty()) {
            return;
        }
        List<UUID> audience = s.audience();
        for (Out o : out) {
            if (o.to() != null) {
                island.tell(o.to(), o.msg());
            } else {
                for (UUID id : audience) {
                    island.tell(id, o.msg());
                }
            }
        }
        // 참가하지 않은 주민도 동일한 공사 단계·작업 모션을 본다.
        island.announce(Map.of("t", "coop.build", "siteId", s.site.id(),
                "construction", construction(s.site.id(), now)));
    }

    private Map<String, Object> construction(String siteId, long now) {
        CoopSession current = active(siteId);
        if (current == null) {
            // 오래된 판 정산이 새 판의 모습을 덮어쓰지 않게 가장 최근 판만 선택한다.
            for (CoopSession s : sessions) if (s.site.id().equals(siteId)) current = s;
        }
        return current == null ? Map.of("serverNow", now, "status", "IDLE", "assembled", 0,
                "goal", 0, "resetAt", 0L, "slots", List.of()) : current.construction(now);
    }

    private void recruit(Site site, String nickname, long now) {
        Long last = recruitedAt.get(site.id());
        if (last != null && now - last < settings.recruitGapMs()) {
            return;
        }
        recruitedAt.put(site.id(), now);
        island.announce(Map.of("t", "coop.recruit", "siteId", site.id(), "name", site.name(), "by", nickname));
    }
}
