package com.ssafy.seoulisland.game.room;

import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import jakarta.annotation.PreDestroy;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.admin.ops.FeatureSwitches;
import com.ssafy.seoulisland.ops.RealtimeMeters;

/**
 * 게임방 허브들이 나눠 쓰는 것 (S7): 보내기 실행기 + 지표 + 배포 drain (S8).
 *
 * <p>보내기는 일반 스레드 풀 — 섬과 같은 까닭으로 가상 스레드는 쓰지 않는다 (블로킹 쓰기 중 캐리어를 붙잡음).
 * 동시에 보내는 접속 수만큼까지만 늘고, 쉬면 60초 뒤 줄어든다.
 * 이 빈이 없는 작은 테스트 컨텍스트에서는 허브가 부른 스레드에서 바로 보낸다 (지표 없음).
 */
@Component
public class RoomRuntime {

    private final ExecutorService sender = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "room-send");
        t.setDaemon(true);
        return t;
    });
    /**
     * 끝난 판 결과 저장 · 보상 (DB). tick 스레드에서 떼어 낸다 (1번 작업 4단계). 데몬이 아니고 종료 때 남은 일을 끝까지 기다린다
     * — 배포 · 재시작 중에도 확정된 결과가 유실되지 않게. 보상은 결과 행의 멱등 키로 한 번만.
     */
    private final ExecutorService results = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "room-results");
        t.setDaemon(false);
        return t;
    });
    private final ObjectProvider<RealtimeMeters> meters;
    private final ObjectProvider<RoomDrain> drain;
    /** 서버(arena · racing) 합계 방 한도. 없으면(작은 테스트 컨텍스트) 게임별 한도만 */
    private ObjectProvider<ServerCapacity> capacity;

    public RoomRuntime(ObjectProvider<RealtimeMeters> meters, ObjectProvider<RoomDrain> drain) {
        this.meters = meters;
        this.drain = drain;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void capacity(ObjectProvider<ServerCapacity> capacity) {
        this.capacity = capacity;
    }

    /** 운영 기능 스위치 (9번 2-d). 없으면(작은 테스트 컨텍스트) 늘 켜짐 */
    private ObjectProvider<FeatureSwitches> switches;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void switches(ObjectProvider<FeatureSwitches> switches) {
        this.switches = switches;
    }

    FeatureSwitches switches() {
        return switches == null ? null : switches.getIfAvailable();
    }

    ServerCapacity capacity() {
        return capacity == null ? null : capacity.getIfAvailable();
    }

    RoomDrain drain() {
        return drain.getIfAvailable();
    }

    Executor sender() {
        return sender;
    }

    Executor results() {
        return results;
    }

    RealtimeMeters meters() {
        return meters.getIfAvailable();
    }

    @PreDestroy
    void stop() throws InterruptedException {
        sender.shutdownNow();
        results.shutdown();
        if (!results.awaitTermination(30, java.util.concurrent.TimeUnit.SECONDS)) {
            results.shutdownNow();
        }
    }
}
