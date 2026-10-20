package com.ssafy.seoulisland.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/** 게임방 상태 전이 (소켓 없이, 시각을 직접 넘김) */
class GameRoomTest {

    static final RoomSettings SETTINGS = new RoomSettings(3, 2, 3_000, 10_000, 20_000, 600_000, 120_000, new int[] {40, 20, 10});
    final RoomSender sender = new RoomSender(JsonMapper.builder().build());
    final UUID a = UUID.randomUUID();
    final UUID b = UUID.randomUUID();
    final UUID c = UUID.randomUUID();

    GameRoom room(long now) {
        GameRoom r = new GameRoom("방", 3, SETTINGS, sender, now);
        r.join(a, "가", now);
        r.join(b, "나", now);
        return r;
    }

    String code(Runnable action) {
        try {
            action.run();
        } catch (ApiProblem e) {
            return e.code();
        }
        throw new AssertionError("ApiProblem 이 나와야 함");
    }

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> results(GameRoom r, long now) {
        return (List<Map<String, Object>>) r.view(now).get("results");
    }

    /** 전원 준비 → 카운트다운 → 경기 시작 */
    GameRoom playing() {
        GameRoom r = room(0);
        r.setReady(a, true, 0);
        r.setReady(b, true, 0);
        r.tick(3_000, new Random(1));
        assertThat(r.status()).isEqualTo(RoomStatus.PLAYING);
        return r;
    }

    @Test
    void 전원_준비하면_서버가_카운트다운_뒤_시작한다() {
        GameRoom r = room(0);
        r.setReady(a, true, 0);
        assertThat(r.status()).as("한 명만 준비").isEqualTo(RoomStatus.WAITING);
        r.setReady(b, true, 100);
        assertThat(r.status()).isEqualTo(RoomStatus.READY);
        r.tick(3_000, new Random(1));
        assertThat(r.status()).as("카운트다운 중").isEqualTo(RoomStatus.READY);
        r.tick(3_100, new Random(1));
        assertThat(r.status()).isEqualTo(RoomStatus.PLAYING);
        assertThat(r.view(3_100)).containsEntry("endsAt", 13_100L).containsKey("sessionId");
    }

    @Test
    void 혼자서는_시작하지_않는다() {
        GameRoom r = new GameRoom("방", 3, SETTINGS, sender, 0);
        r.join(a, "가", 0);
        r.setReady(a, true, 0);
        assertThat(r.status()).isEqualTo(RoomStatus.WAITING);
    }

    @Test
    void 준비_해제_또는_새_참가자는_카운트다운을_멈춘다() {
        GameRoom r = room(0);
        r.setReady(a, true, 0);
        r.setReady(b, true, 0);
        r.setReady(b, false, 500);
        assertThat(r.status()).isEqualTo(RoomStatus.WAITING);
        r.setReady(b, true, 600);
        r.join(c, "다", 700);
        assertThat(r.status()).isEqualTo(RoomStatus.WAITING);
        r.tick(10_000, new Random(1));
        assertThat(r.status()).isEqualTo(RoomStatus.WAITING);
    }

    @Test
    void 최대_인원과_중복_참가를_막는다() {
        GameRoom r = room(0);
        assertThat(code(() -> r.join(a, "가", 0))).isEqualTo("ALREADY_IN_ROOM");
        r.join(c, "다", 0);
        assertThat(code(() -> r.join(UUID.randomUUID(), "라", 0))).isEqualTo("ROOM_FULL");
    }

    @Test
    void 시작한_방에는_못_들어가고_준비도_못_바꾼다() {
        GameRoom r = playing();
        assertThat(code(() -> r.join(c, "다", 3_000))).isEqualTo("ROOM_NOT_JOINABLE");
        assertThat(code(() -> r.setReady(a, false, 3_000))).isEqualTo("ROOM_NOT_WAITING");
    }

    @Test
    void 대기_중_방장이_나가면_다음_사람이_방장_모두_나가면_취소() {
        GameRoom r = room(0);
        r.leave(a, 10);
        assertThat(r.view(10)).containsEntry("hostId", b);
        r.leave(b, 20);
        assertThat(r.status()).isEqualTo(RoomStatus.CANCELLED);
        assertThat(r.isEmpty()).isTrue();
    }

    @Test
    void 경기_중_나가면_몰수패_남은_사람끼리_끝까지() {
        GameRoom r = playing();
        r.leave(b, 5_000);
        assertThat(r.status()).isEqualTo(RoomStatus.PLAYING);
        assertThat(r.finish(13_000)).isTrue();
        var res = results(r, 13_000);
        assertThat(res).extracting(m -> m.get("outcome")).containsExactly("WIN", "FORFEIT");
        assertThat(res.get(1)).containsEntry("reward", 0).containsEntry("rank", null);
    }

    @Test
    void 경기_중_모두_나가면_취소되고_보상_없음() {
        GameRoom r = playing();
        r.leave(a, 4_000);
        r.leave(b, 4_000);
        assertThat(r.status()).isEqualTo(RoomStatus.CANCELLED);
        assertThat(r.finish(99_000)).isFalse();
        assertThat(r.unpaid()).isEmpty();
    }

    @Test
    void 끊긴_사람은_유예_시간_안에_다시_붙으면_그대로_지나면_나간_것() {
        GameRoom r = playing();
        // 소켓을 붙인 적 없는 사람은 들어온 시각부터 끊긴 것으로 친다
        r.sweep(10_000);
        assertThat(r.isMember(a)).isTrue();
        r.sweep(20_001);
        assertThat(r.status()).as("둘 다 유예 초과 → 모두 나감").isEqualTo(RoomStatus.CANCELLED);
    }

    @Test
    void 끝나는_시각_전에는_끝낼_수_없다() {
        GameRoom r = playing();
        assertThat(r.finish(12_999)).isFalse();
        assertThat(r.status()).isEqualTo(RoomStatus.PLAYING);
        assertThat(r.tick(13_000, new Random(1))).isTrue();
        assertThat(r.status()).isEqualTo(RoomStatus.FINISHED);
    }

    @Test
    void 동시에_끝내도_한_번만_끝난다() throws Exception {
        GameRoom r = playing();
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<Boolean>> calls = new ArrayList<>();
        for (int i = 0; i < 16; i++) {
            boolean viaTick = i % 2 == 0;
            calls.add(pool.submit(() -> {
                go.await();
                return viaTick ? r.tick(13_000, new Random(1)) : r.finish(13_000);
            }));
        }
        go.countDown();
        int finished = 0;
        for (Future<Boolean> f : calls) {
            finished += f.get() ? 1 : 0;
        }
        pool.shutdown();
        assertThat(finished).isEqualTo(1);
    }

    @Test
    void 같은_점수는_같은_순위_0점은_보상_없음() {
        GameRoom r = playing();
        r.finish(13_000);
        var res = results(r, 13_000);
        assertThat(res).allSatisfy(m -> {
            assertThat(m).containsEntry("rank", 1).containsEntry("outcome", "WIN").containsEntry("reward", 0);
        });
        assertThat(r.unpaid()).isEmpty();
    }

    @Test
    void 이긴_사람의_보상은_지급_표시_전까지_PENDING() {
        GameRoom r = playing();
        int scored = 0;
        for (long t = 3_000; t < 13_000 && scored == 0; t += 50) {
            r.tick(t, new Random(1));
            @SuppressWarnings("unchecked")
            var bugs = (List<Map<String, Object>>) r.view(t).get("bugs");
            for (var bug : bugs) {
                if (!"lady".equals(bug.get("kind"))) {
                    r.whack(a, (int) bug.get("hole"), t);
                    @SuppressWarnings("unchecked")
                    var players = (List<Map<String, Object>>) r.view(t).get("players");
                    scored = (int) players.getFirst().get("score");
                    break;
                }
            }
        }
        r.finish(13_000);
        assertThat(r.unpaid()).hasSize(1);
        assertThat(r.unpaid().getFirst().playerId).isEqualTo(a);
        assertThat(r.unpaid().getFirst().reward).isEqualTo(40);
        r.paid(a, 140, 13_100);
        assertThat(r.unpaid()).isEmpty();
        assertThat(results(r, 13_100).getFirst()).containsEntry("rewardStatus", "PAID");
    }

    @Test
    void 오래_방치된_대기방은_취소_끝난_방은_결과_시간_뒤_정리() {
        GameRoom waiting = room(0);
        assertThat(waiting.sweep(1_000)).isEqualTo(GameRoom.Sweep.KEEP);
        // 소켓 없는 대기 참가자는 유예 시간 뒤 빠지고 → 빈 방 취소
        assertThat(waiting.sweep(20_001)).isEqualTo(GameRoom.Sweep.KEEP);
        assertThat(waiting.status()).isEqualTo(RoomStatus.CANCELLED);
        assertThat(waiting.sweep(20_001 + 120_001)).isEqualTo(GameRoom.Sweep.REMOVE);

        GameRoom done = playing();
        done.finish(13_000);
        assertThat(done.sweep(13_000 + 120_000)).isEqualTo(GameRoom.Sweep.KEEP);
        assertThat(done.sweep(13_000 + 120_001)).isEqualTo(GameRoom.Sweep.REMOVE);
    }

    @Test
    void 나간_사람은_나가기를_또_못_한다() {
        GameRoom r = room(0);
        r.leave(a, 0);
        assertThatThrownBy(() -> r.leave(a, 0)).isInstanceOf(ApiProblem.class);
    }
}
