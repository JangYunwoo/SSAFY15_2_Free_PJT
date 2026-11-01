package com.ssafy.seoulisland.game.room;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.LongSupplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 배포해도 판이 안 끊기게 (서버 다듬기 S8, 설계 D-2).
 *
 * <ul>
 *   <li>인스턴스 색 {@code app.instance-color} (환경 변수 {@code APP_INSTANCE_COLOR} = blue | green). 비어 있으면 예전 그대로.
 *       색이 있으면 방 입장 응답의 소켓 주소가 {@code /ws/<색>/<게임>/{방}} — nginx 가 그 색 컨테이너로 고정해 보낸다</li>
 *   <li>drain: 새 방 거절 · 돌고 있는 방은 끝까지. {@code app.rooms.drain-max}(10분)가 지나면 남은 방을
 *       "점검으로 판이 끝났어요" 로 닫고 참가 보상(멱등 키 {@code drain:{game}:{room}:{player}})</li>
 *   <li>시작: 내부 API {@code POST /api/internal/v1/drain} (배포 스크립트) 또는 종료 신호.
 *       종료 신호 때는 {@code app.rooms.shutdown-wait} 만큼 방이 끝나기를 기다린 뒤 남은 방을 닫는다 (기본 0 = 바로)</li>
 * </ul>
 */
@Component
public class RoomDrain {

    private static final Logger log = LoggerFactory.getLogger(RoomDrain.class);

    public static final String ENDED = "점검으로 판이 끝났어요";
    public static final String REFUSED = "서버 점검 준비 중이에요. 잠시 뒤 다시 시도해 주세요";

    /** drain 에 참여하는 것: 방 허브 · 포커 테이블 */
    public interface Part {
        String game();

        /** 아직 남은 방 (테이블) 수 */
        int activeRooms();

        /** 남은 방을 모두 닫는다. 참가자마다 rewarder 를 한 번 부른다 (보상이 없는 게임은 부르지 않음) */
        void endAll(String reason, Rewarder rewarder);

        /** 이 프로세스가 소유한 방 번호 (운영 화면 "방 소유 상태"). 모르면 빈 목록 */
        default List<UUID> roomIds() {
            return List.of();
        }
    }

    /** 점검으로 끝난 판의 참가 보상 (멱등) */
    public interface Rewarder {
        Rewarder NONE = (game, room, player) -> {
        };

        void pay(String game, UUID room, UUID player);
    }

    private final String color;
    private final Duration drainMax;
    private final Duration shutdownWait;
    private final List<Part> parts = new CopyOnWriteArrayList<>();
    /** drain 시작 때 한 번 부를 것 (섬 소유권 넘기기, 14번 T5) */
    private final List<Runnable> beginListeners = new CopyOnWriteArrayList<>();
    /** 상태에 함께 싣는 값 (예: islandOwner) */
    private final Map<String, java.util.function.Supplier<Object>> facts = new java.util.concurrent.ConcurrentHashMap<>();
    private Rewarder rewarder = Rewarder.NONE;
    private com.ssafy.seoulisland.ops.role.AppRoles roles;
    private LongSupplier clock = System::currentTimeMillis;
    private volatile long since;
    private volatile boolean ended;

    @Autowired
    public RoomDrain(@Value("${app.instance-color:}") String color,
            @Value("${app.rooms.drain-max:10m}") Duration drainMax,
            @Value("${app.rooms.shutdown-wait:0s}") Duration shutdownWait) {
        this.color = clean(color);
        this.drainMax = drainMax;
        this.shutdownWait = shutdownWait;
    }

    /** blue · green 만 받는다 (주소에 들어가므로). 그 밖은 색 없음 */
    static String clean(String color) {
        String c = color == null ? "" : color.strip().toLowerCase();
        if (!c.isEmpty() && !c.equals("blue") && !c.equals("green")) {
            log.warn("APP_INSTANCE_COLOR={} 는 blue · green 이 아니라 무시해요", color);
            return "";
        }
        return c;
    }

    @Autowired(required = false)
    void roles(com.ssafy.seoulisland.ops.role.AppRoles roles) {
        this.roles = roles;
    }

    /** 운영 화면에 서버 합계 사용량 / 한도를 함께 싣는다 (없으면 생략) */
    private ServerCapacity capacity;

    @Autowired(required = false)
    void capacity(ServerCapacity capacity) {
        this.capacity = capacity;
    }

    @Autowired(required = false)
    void rewarder(Rewarder rewarder) {
        this.rewarder = rewarder;
    }

    /** 테스트: 시계 */
    void clock(LongSupplier clock) {
        this.clock = clock;
    }

    public void register(Part part) {
        if (!parts.contains(part)) {
            parts.add(part);
        }
    }

    /** drain 시작(처음 한 번)에 부른다. 오래 걸리는 일은 부르는 쪽이 따로 스레드로 (begin 은 배포 스크립트의 HTTP 요청) */
    public void onBegin(Runnable listener) {
        beginListeners.add(listener);
    }

    /** 상태(운영 화면 · 내부 drain/status)에 key 로 함께 싣는다 */
    public void fact(String key, java.util.function.Supplier<Object> value) {
        facts.put(key, value);
    }

    /** 이 프로세스 색 ("" = 없음) */
    public String color() {
        return color;
    }

    /** 원장(카지노 escrow)에 적는 프로세스 이름 */
    public String instance() {
        return color.isEmpty() ? "default" : color;
    }

    /** 게임방 소켓 주소. 색이 있으면 {@code /ws/<색>/<게임>/{방}} */
    public String socketPath(String game, UUID room) {
        return (color.isEmpty() ? "/ws/" : "/ws/" + color + "/") + game + "/" + room;
    }

    public boolean draining() {
        return since != 0;
    }

    /** 새 방 · 새 판을 거절 */
    public void refuseIfDraining() {
        if (draining()) {
            throw new ApiProblem(503, "ROOMS_DRAINING", REFUSED);
        }
    }

    /** drain 시작 (여러 번 불러도 처음 시각 그대로) */
    public synchronized Map<String, Object> begin() {
        if (since == 0) {
            since = Math.max(1, clock.getAsLong());
            log.info("drain 시작: 새 방 거절, 남은 방 {}개는 최대 {} 동안 끝까지", rooms(), drainMax);
            for (Runnable l : beginListeners) {
                try {
                    l.run();
                } catch (RuntimeException e) {
                    log.warn("drain 시작 알림 실패", e);
                }
            }
        }
        return status();
    }

    public int rooms() {
        int n = 0;
        for (Part p : parts) {
            n += p.activeRooms();
        }
        return n;
    }

    public Map<String, Object> status() {
        Map<String, Object> games = new LinkedHashMap<>();
        Map<String, List<UUID>> owned = new LinkedHashMap<>();
        for (Part p : parts) {
            games.merge(p.game(), p.activeRooms(), (a, b) -> (Integer) a + (Integer) b);
            List<UUID> ids = p.roomIds();
            if (!ids.isEmpty()) {
                owned.computeIfAbsent(p.game(), k -> new java.util.ArrayList<>()).addAll(ids);
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("color", instance());
        out.put("roles", roles == null ? "all" : roles.label());
        out.put("owned", owned);
        out.put("draining", draining());
        out.put("rooms", rooms());
        out.put("games", games);
        out.put("since", since == 0 ? null : since);
        out.put("deadline", since == 0 ? null : since + drainMax.toMillis());
        out.put("ended", ended);
        new java.util.TreeMap<>(facts).forEach((k, v) -> out.put(k, v.get()));
        if (capacity != null) {
            out.put("capacity", capacity.status());
        }
        return out;
    }

    /** 1초마다: drain 시간이 다 되면 남은 방을 닫는다 */
    @Scheduled(fixedDelay = 1000)
    public void check() {
        if (since != 0 && !ended && clock.getAsLong() - since >= drainMax.toMillis()) {
            endAll();
        }
    }

    /** 남은 방을 모두 "점검으로 판이 끝났어요" + 참가 보상 */
    public synchronized void endAll() {
        if (since == 0) {
            since = Math.max(1, clock.getAsLong());
        }
        int left = rooms();
        for (Part p : parts) {
            try {
                p.endAll(ENDED, rewarder);
            } catch (RuntimeException e) {
                log.warn("drain: {} 방 닫기 실패", p.game(), e);
            }
        }
        ended = true;
        if (left > 0) {
            log.info("drain 끝: 남은 방 {}개를 점검 종료로 닫았어요", left);
        }
    }

    /**
     * 종료 신호: drain 을 시작하고 {@code shutdown-wait} 동안 방이 끝나기를 기다린 뒤 남은 방을 닫는다.
     * (이 때는 웹 서버 · tick 이 아직 돈다 — 생명주기 정지보다 앞.) 배포 스크립트가 미리 drain 을 끝냈으면 바로 지나간다.
     */
    @EventListener
    public void onShutdown(ContextClosedEvent event) {
        if (event.getApplicationContext().getParent() != null) {
            return;
        }
        begin();
        long until = clock.getAsLong() + shutdownWait.toMillis();
        while (rooms() > 0 && clock.getAsLong() < until) {
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        if (rooms() > 0) {
            endAll();
        }
    }
}
