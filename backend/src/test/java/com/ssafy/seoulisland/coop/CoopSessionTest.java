package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.coop.CoopSession.Left;
import com.ssafy.seoulisland.coop.CoopSession.Out;
import com.ssafy.seoulisland.coop.CoopSession.Status;
import com.ssafy.seoulisland.coop.CoopSettings.Point;
import com.ssafy.seoulisland.coop.CoopSettings.Site;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 공사 판 하나의 규칙 (docs/designs/coop-build-quest.md 수락 기준 1~8). 시간은 테스트가 직접 넘긴다 */
class CoopSessionTest {

    /** 현장 중심 (0,0) · 납품함 (0,1) · 조립대 (-2,0) (2,0) · 자재 자리 (±4, ±2) 등 */
    static final Site SITE = new Site("s", "테스트 현장", 0, 0, 6,
            new Point(0, 1), List.of(new Point(-2, 0), new Point(2, 0)),
            List.of(new Point(-4, -2), new Point(4, -2), new Point(-4, 2), new Point(4, 2), new Point(0, -3), new Point(0, 3),
                    new Point(-4, 0), new Point(4, 0)));

    static CoopSettings settings() {
        return new CoopSettings(2, 4, 3_000, 300_000, 60_000, 600_000, 120_000,
                2, 3, 5_000, 2, 4_000, 1.2, 0.5, 30, 60, 30, 180_000, List.of(SITE));
    }

    final UUID a = UUID.randomUUID();
    final UUID b = UUID.randomUUID();
    final UUID c = UUID.randomUUID();

    @Test
    void 연속_시공은_조립을_빠르게_하고_시간이_끝나도_진행중_조립_시간은_고정된다() {
        CoopSession s=playing(10_000,a,b);
        fetchOne(s,a,13_000);fetchOne(s,a,13_000);assemble(s,a,0,13_001);
        assertThat(s.view(17_001).get("combo")).isEqualTo(1);
        s.tick(18_001);fetchOne(s,a,18_001);fetchOne(s,a,18_001);
        s.move(a,-2,0);s.assembleStart(a,0,18_002);
        assertThat(slots(s,18_002).get(0).get("holdMs")).isEqualTo(3600L);
        s.tick(21_601);assertThat(s.delta()).isEqualTo(1);
        s.tick(21_602);assertThat(s.delta()).isEqualTo(2);
        s.tick(23_000);fetchOne(s,a,23_000);fetchOne(s,a,23_000);
        // 콤보 만료 직전에 시작한 조립은 20% 단축을 끝까지 유지한다.
        s.move(a,-2,0);s.assembleStart(a,0,46_000);
        assertThat(slots(s,46_000).get(0).get("holdMs")).isEqualTo(3200L);
        s.tick(46_602);assertThat(s.view(46_602).get("combo")).isEqualTo(0);
        s.tick(49_199);assertThat(s.delta()).isEqualTo(2);
        s.tick(49_200);assertThat(s.delta()).isEqualTo(3);
        assertThat(s.view(49_200).get("combo")).isEqualTo(1);
    }

    @Test
    void 조립_뒤_새_위치로_이동해야_하고_이전_작업_요청은_재사용할_수_없다() {
        Site moving = new Site("moving", "이동 공사", 0, 0, 6, SITE.bin(),
                List.of(new Point(-2,2.25),new Point(-3.6,1.2),new Point(-3.6,-.6),new Point(-3.6,-2.3),
                        new Point(2,2.25),new Point(3.6,1.2),new Point(3.6,-.6),new Point(3.6,-2.3)), SITE.spawns());
        CoopSettings config = new CoopSettings(1,4,3000,300000,60000,600000,120000,
                2,3,5000,2,4000,1.2,.5,30,60,30,180000,List.of(moving));
        CoopSession s = new CoopSession(moving,config,10000);
        s.join(a,"혼자",true,0,0,10000);s.setReady(a,true,10000);s.tick(13000);
        fetchOne(s,a,13000);fetchOne(s,a,13000);
        s.move(a,-2,2.25);s.assembleStart(a,0,0,13001);s.tick(17001);
        assertThat(s.delta()).isEqualTo(1);
        s.tick(18001);fetchOne(s,a,18001);fetchOne(s,a,18001);
        s.move(a,-2,2.25);s.assembleStart(a,0,1,18002);s.tick(22002);
        assertThat(s.delta()).isEqualTo(1); // 새 토큰도 예전 위치에서는 조립할 수 없다.
        s.move(a,-3.6,-2.3);s.assembleStart(a,0,0,22003);s.tick(26003);
        assertThat(s.delta()).isEqualTo(1); // 예전 작업 토큰 거부.
        s.assembleStart(a,0,1,26004);s.tick(30004);
        assertThat(s.status()).isEqualTo(Status.FINISHED);
    }

    @Test
    void 혼자_완공하고_6초_후_초기화하며_재시작은_빈_터에서_시작한다() {
        CoopSettings solo = new CoopSettings(1, 4, 3_000, 300_000, 60_000, 600_000, 120_000,
                2, 3, 5_000, 2, 4_000, 1.2, .5, 30, 60, 30, 180_000, List.of(SITE));
        CoopSession s = new CoopSession(SITE, solo, 10_000);
        s.join(a, "혼자", true, 0, 0, 10_000);
        s.setReady(a, true, 10_000);
        s.tick(13_000);
        assertThat(s.status()).isEqualTo(Status.PLAYING);
        assertThat(s.view(13_000).get("goal")).isEqualTo(2);
        fetchOne(s, a, 13_000); fetchOne(s, a, 13_000);
        assemble(s, a, 0, 13_001);
        assertThat(s.construction(17_001).get("assembled")).isEqualTo(1);
        s.tick(18_001);
        fetchOne(s, a, 18_001); fetchOne(s, a, 18_001);
        assemble(s, a, 0, 18_002);
        assertThat(s.status()).isEqualTo(Status.FINISHED);
        assertThat(s.construction(22_002).get("assembled")).isEqualTo(2);
        assertThat(s.construction(28_002).get("assembled")).isEqualTo(0);
        assertThat(s.construction(28_002).get("status")).isEqualTo("IDLE");
        CoopSession next = new CoopSession(SITE, solo, 29_000);
        assertThat(next.construction(29_000).get("assembled")).isEqualTo(0);
        assertThat(s.unpaid()).hasSize(1);
    }

    @Test
    void 중도_이탈과_시간초과는_미완성_건물을_즉시_비운다() {
        CoopSession s = playing(10_000, a, b);
        fetchOne(s, a, 13_000); fetchOne(s, a, 13_000); assemble(s, a, 0, 13_001);
        assertThat(s.construction(17_001).get("assembled")).isEqualTo(1);
        s.tick(400_000);
        assertThat(s.construction(400_000).get("assembled")).isEqualTo(0);
        CoopSession left = playing(10_000, a, b);
        left.leave(a, Left.VOLUNTARY, 14_000); left.leave(b, Left.VOLUNTARY, 14_001);
        assertThat(left.construction(14_001).get("status")).isEqualTo("IDLE");
    }

    /** a · b 가 들어와 준비 → 카운트다운 → 시작 */
    CoopSession playing(long t0, UUID... who) {
        CoopSession s = new CoopSession(SITE, settings(), t0);
        for (UUID id : who) {
            s.join(id, "p", true, 0, 0, t0);
        }
        for (UUID id : who) {
            s.setReady(id, true, t0);
        }
        assertThat(s.status()).isEqualTo(Status.READY);
        s.tick(t0 + 3_000);
        assertThat(s.status()).isEqualTo(Status.PLAYING);
        return s;
    }

    @SuppressWarnings("unchecked")
    static List<Map<String, Object>> materials(CoopSession s, long now) {
        return (List<Map<String, Object>>) s.view(now).get("materials");
    }

    /** 자재 하나를 주워서 자재가 부족한 작업 지점으로 직접 운반한다 */
    static void fetchOne(CoopSession s, UUID who, long now) {
        Map<String, Object> m = materials(s, now).get(0);
        s.move(who, ((Number) m.get("x")).doubleValue(), ((Number) m.get("z")).doubleValue());
        s.pick(who, (Integer) m.get("id"), now);
        var slot=slots(s,now).stream().filter(p->(Integer)p.get("stock")<(Integer)p.get("required")).findFirst().orElseThrow();
        deliverAt(s,who,(Integer)slot.get("slot"),now);
    }

    @SuppressWarnings("unchecked")
    static List<Map<String,Object>> slots(CoopSession s,long now){return (List<Map<String,Object>>)s.view(now).get("slots");}
    static void deliverAt(CoopSession s,UUID who,int slot,long now){
        var p=slots(s,now).get(slot);s.move(who,((Number)p.get("x")).doubleValue(),((Number)p.get("z")).doubleValue());
        s.deliver(who,slot,(Integer)p.get("task"));
    }

    static void assemble(CoopSession s, UUID who, int slot, long now) {
        s.move(who, slot == 0 ? -2 : 2, 0);
        s.assembleStart(who, slot, now);
        s.tick(now + 4_000);
    }

    // ---------- 참가 · 시작 ----------

    @Test
    void 자재는_운반한_작업_지점에서만_사용하고_초과_자재는_손에_남는다() {
        CoopSession s=playing(10_000,a,b);
        for(int i=0;i<3;i++){
            var m=materials(s,13_000).get(0);s.move(a,((Number)m.get("x")).doubleValue(),((Number)m.get("z")).doubleValue());
            s.pick(a,(Integer)m.get("id"),13_000);
        }
        s.move(a,100,100);s.deliver(a,0,0);
        assertThat(player(s,a).get("carry")).isEqualTo(3);
        deliverAt(s,a,0,13_000);
        assertThat(player(s,a).get("carry")).isEqualTo(1);
        assertThat(slots(s,13_000).get(0).get("stock")).isEqualTo(2);
        assertThat(slots(s,13_000).get(1).get("stock")).isEqualTo(0);
        s.move(b,2,0);s.assembleStart(b,1,13_000);
        assertThat(s.drain(13_000)).anyMatch(o->"NO_STOCK".equals(o.msg().get("code")));
        s.move(b,-2,0);s.assembleStart(b,0,13_000);s.assembleCancel(b);
        assertThat(slots(s,13_000).get(0).get("stock")).isEqualTo(2);
        s.deliver(b,0,0); // 손에 없는 자재로 중복 납품할 수 없다.
        assertThat(player(s,b).get("score")).isEqualTo(0);
    }

    @Test
    void 작업장_이동은_유한한_좌표와_범위와_속도를_검사하고_끊긴_사람은_못_움직인다() {
        CoopSession s=playing(10_000,a,b);
        assertThat(s.workshopMove(a,0,3,0,13_000)).isNotNull();
        assertThat(s.workshopMove(a,Double.NaN,0,0,13_100)).isNull();
        assertThat(s.workshopMove(a,6,3,0,13_100)).isNull();
        assertThat(s.workshopMove(a,-5,-4,0,13_100)).isNull();
        s.online(a,false,13_100);
        assertThat(s.workshopMove(a,0,3,0,13_200)).isNull();
        s.online(a,true,13_300);
        assertThat(s.workshopMove(a,0,3.2,1,13_400)).containsEntry("playerId",a);
    }

    @Test
    void 두_명이_준비하면_3초_뒤_시작하고_목표는_시작_인원에_비례한다() {
        CoopSession s = new CoopSession(SITE, settings(), 0);
        s.join(a, "a", true, 0, 0, 0);
        s.setReady(a, true, 0);
        assertThat(s.status()).isEqualTo(Status.WAITING); // 1명은 시작 안 함
        s.join(b, "b", true, 0, 0, 0);
        s.setReady(b, true, 100);
        assertThat(s.status()).isEqualTo(Status.READY);
        s.tick(3_099);
        assertThat(s.status()).isEqualTo(Status.READY);
        s.tick(3_100);
        assertThat(s.status()).isEqualTo(Status.PLAYING);
        assertThat(s.view(3_100).get("goal")).isEqualTo(4); // 2 × 2명
    }

    @Test
    void 다섯번째는_꽉_찼고_시작한_판에는_못_들어간다() {
        CoopSession s = new CoopSession(SITE, settings(), 0);
        for (int i = 0; i < 4; i++) {
            s.join(UUID.randomUUID(), "p", true, 0, 0, 0);
        }
        assertThatThrownBy(() -> s.join(UUID.randomUUID(), "e", true, 0, 0, 0))
                .isInstanceOf(ApiProblem.class).extracting("code").isEqualTo("ROOM_FULL");

        CoopSession p = playing(0, a, b);
        assertThatThrownBy(() -> p.join(c, "c", true, 0, 0, 4_000))
                .isInstanceOf(ApiProblem.class).extracting("code").isEqualTo("SESSION_NOT_JOINABLE");
    }

    @Test
    void 카운트다운_중_새로_들어오면_대기로_돌아간다() {
        CoopSession s = new CoopSession(SITE, settings(), 0);
        s.join(a, "a", true, 0, 0, 0);
        s.join(b, "b", true, 0, 0, 0);
        s.setReady(a, true, 0);
        s.setReady(b, true, 0);
        s.join(c, "c", true, 0, 0, 1_000);
        assertThat(s.status()).isEqualTo(Status.WAITING);
        s.tick(10_000);
        assertThat(s.status()).isEqualTo(Status.WAITING);
    }

    @Test
    void 대기_중_끊긴_사람도_준비면_시작_조건에_들고_유예가_지나면_빠진_뒤_카운트다운이_다시_시작된다() {
        CoopSession s = new CoopSession(SITE, settings(), 0);
        s.join(a, "a", true, 0, 0, 0);
        s.join(b, "b", true, 0, 0, 0);
        s.join(c, "c", true, 0, 0, 0);
        s.setReady(c, true, 0);
        s.online(c, false, 0);
        s.setReady(a, true, 0);
        s.setReady(b, true, 0);
        assertThat(s.status()).isEqualTo(Status.READY); // 끊긴 c 도 준비라 포함

        CoopSession w = new CoopSession(SITE, settings(), 0);
        w.join(a, "a", true, 0, 0, 0);
        w.join(b, "b", true, 0, 0, 0);
        w.join(c, "c", true, 0, 0, 0);
        w.setReady(a, true, 0);
        w.setReady(b, true, 0);
        w.online(c, false, 0); // c 는 준비 안 한 채 끊김
        assertThat(w.status()).isEqualTo(Status.WAITING);
        w.sweep(60_001);
        assertThat(w.status()).isEqualTo(Status.READY); // c 가 빠지자 남은 2명으로 다시 카운트다운
    }

    // ---------- 판 안의 행동 ----------

    @Test
    void 같은_자재는_먼저_온_사람만_줍고_멀거나_손이_꽉_차면_거부한다() {
        CoopSession s = playing(0, a, b);
        Map<String, Object> m = materials(s, 3_000).get(0);
        double x = ((Number) m.get("x")).doubleValue(), z = ((Number) m.get("z")).doubleValue();
        int id = (Integer) m.get("id");
        s.move(a, x, z);
        s.move(b, x, z);
        s.drain(3_000);
        s.pick(a, id, 3_000);
        s.pick(b, id, 3_000);
        List<Out> out = s.drain(3_000);
        assertThat(out).anyMatch(o -> b.equals(o.to()) && "TAKEN".equals(o.msg().get("code")));
        assertThat(out).noneMatch(o -> a.equals(o.to()) && "coop.denied".equals(o.msg().get("t")));

        // 먼 자재
        Map<String, Object> far = materials(s, 3_000).stream().filter(x2 -> ((Number) x2.get("x")).doubleValue() != x
                || ((Number) x2.get("z")).doubleValue() != z).findFirst().orElseThrow();
        s.pick(b, (Integer) far.get("id"), 3_000);
        assertThat(s.drain(3_000)).anyMatch(o -> "TOO_FAR".equals(o.msg().get("code")));
    }

    @Test
    void 손에는_세_개까지만_든다() {
        CoopSession s = playing(0, a, b);
        for (int i = 0; i < 4; i++) {
            Map<String, Object> m = materials(s, 3_000).get(0);
            s.move(a, ((Number) m.get("x")).doubleValue(), ((Number) m.get("z")).doubleValue());
            s.pick(a, (Integer) m.get("id"), 3_000);
        }
        assertThat(s.drain(3_000)).anyMatch(o -> "FULL_HANDS".equals(o.msg().get("code")));
        assertThat(player(s, a).get("carry")).isEqualTo(3);
    }

    @Test
    void 재고가_모자라면_조립을_못_하고_취소하면_자재가_돌아온다() {
        CoopSession s = playing(0, a, b);
        s.move(a, -2, 0);
        s.assembleStart(a, 0, 3_000);
        assertThat(s.drain(3_000)).anyMatch(o -> "NO_STOCK".equals(o.msg().get("code")));

        fetchOne(s, b, 3_000);
        fetchOne(s, b, 3_000);
        assertThat(s.view(3_000).get("stock")).isEqualTo(2);
        s.assembleStart(a, 0, 3_000);
        assertThat(s.view(3_000).get("stock")).isEqualTo(0); // 예약
        s.assembleCancel(a);
        assertThat(s.view(3_000).get("stock")).isEqualTo(2); // 반환
    }

    @Test
    void 조립은_서버_틱이_버틴_시간으로_끝내고_자리를_벗어나면_취소한다() {
        CoopSession s = playing(0, a, b);
        fetchOne(s, b, 3_000);
        fetchOne(s, b, 3_000);
        s.move(a, -2, 0);
        s.assembleStart(a, 0, 3_000);
        s.tick(6_999);
        assertThat(s.view(6_999).get("assembled")).isEqualTo(0);
        s.tick(7_000);
        assertThat(s.view(7_000).get("assembled")).isEqualTo(1);
        assertThat(player(s, a).get("score")).isEqualTo(2);

        fetchOne(s, b, 7_000);
        fetchOne(s, b, 7_000);
        s.move(a, -2, 0);
        s.assembleStart(a, 0, 7_000);
        s.move(a, 0, 3); // 조립대에서 벗어남 → 취소 (클라이언트가 취소를 안 보내도)
        s.tick(11_000);
        assertThat(s.view(11_000).get("assembled")).isEqualTo(1);
        assertThat(s.view(11_000).get("stock")).isEqualTo(2);
    }

    @Test
    void 같은_조립대는_한_명만_잡고_끊기면_홀드가_풀린다() {
        CoopSession s = playing(0, a, b);
        for (int i = 0; i < 4; i++) {
            fetchOne(s, c, 3_000); // c 는 참가자가 아님 → 무시
        }
        assertThat(s.view(3_000).get("stock")).isEqualTo(0);
        for (int i = 0; i < 4; i++) {
            fetchOne(s, b, 3_000);
        }
        s.move(a, -2, 0);
        s.move(b, -2, 0);
        s.assembleStart(a, 0, 3_000);
        s.drain(3_000);
        s.assembleStart(b, 0, 3_000);
        assertThat(s.drain(3_000)).anyMatch(o -> b.equals(o.to()) && "SLOT_BUSY".equals(o.msg().get("code")));
        s.online(a, false, 3_500);
        assertThat(s.view(3_500).get("stock")).isEqualTo(4);
    }

    // ---------- 끝 · 이탈 ----------

    @Test
    void 목표를_채우면_시간_전에_바로_성공하고_결과는_한_번만_정해진다() {
        CoopSession s = playing(0, a, b);
        for (int i = 0; i < 4; i++) {
            long t = 3_000 + i * 10_000L;
            s.tick(t); // 주운 자리에 자재가 다시 생김
            fetchOne(s, b, t);
            fetchOne(s, b, t);
            assemble(s, a, 0, t);
        }
        assertThat(s.status()).isEqualTo(Status.FINISHED);
        assertThat(s.view(10_000).get("outcome")).isEqualTo("SUCCESS");
        assertThat(s.tick(20_000)).isFalse(); // 두 번 끝나지 않음
        assertThat(s.delta()).isEqualTo(4);
        assertThat(s.siteApply()).isEqualTo(CoopSession.SiteApply.PENDING);
    }

    @Test
    void 시간이_다_되면_실패하고_조립한_만큼만_반영된다() {
        CoopSession s = playing(0, a, b);
        fetchOne(s, b, 3_000);
        fetchOne(s, b, 3_000);
        assemble(s, a, 0, 3_000);
        assertThat(s.tick(303_000)).isTrue();
        assertThat(s.view(303_000).get("outcome")).isEqualTo("TIMEOUT");
        assertThat(s.delta()).isEqualTo(1);
    }

    @Test
    void 끊긴_사람은_유예_동안_기다리고_지나면_자재를_회수한다() {
        CoopSession s = playing(0, a, b);
        Map<String, Object> m = materials(s, 3_000).get(0);
        s.move(a, ((Number) m.get("x")).doubleValue(), ((Number) m.get("z")).doubleValue());
        s.pick(a, (Integer) m.get("id"), 3_000);
        s.online(a, false, 4_000);
        s.sweep(63_000);
        assertThat(player(s, a).get("carry")).isEqualTo(1); // 유예 안: 손 자재 그대로
        s.online(a, true, 63_500); // 새로고침으로 돌아옴
        s.online(a, false, 70_000);
        s.sweep(130_001);
        assertThat(player(s, a).get("left")).isEqualTo("GRACE");
        assertThat(s.view(130_001).get("stock")).isEqualTo(0); // 이탈한 자재는 원격 납품하지 않는다.
        assertThat(s.status()).isEqualTo(Status.PLAYING); // b 는 계속
    }

    @Test
    void 전원이_이탈하면_부분_정산으로_끝난다() {
        CoopSession s = playing(0, a, b);
        fetchOne(s, b, 3_000);
        fetchOne(s, b, 3_000);
        assemble(s, a, 0, 3_000);
        s.online(a, false, 10_000);
        s.online(b, false, 10_000);
        s.sweep(69_000);
        assertThat(s.status()).isEqualTo(Status.PLAYING); // 아직 유예 안
        s.sweep(70_001);
        assertThat(s.status()).isEqualTo(Status.FINISHED);
        assertThat(s.view(70_001).get("outcome")).isEqualTo("ALL_LEFT");
        assertThat(s.delta()).isEqualTo(1);
    }

    @Test
    void 스스로_나가면_보상이_없고_유예_초과는_기여만큼_받는다() {
        CoopSession s = playing(0, a, b, c);
        fetchOne(s, a, 3_000);
        fetchOne(s, b, 3_000);
        fetchOne(s, c, 3_000);
        s.leave(a, Left.VOLUNTARY, 4_000);
        s.online(b, false, 4_000);
        s.sweep(64_001); // b 는 유예 초과
        s.tick(303_000);
        Map<UUID, Integer> paid = s.unpaid().stream().collect(java.util.stream.Collectors.toMap(CoopSession.Result::playerId, CoopSession.Result::amount));
        assertThat(paid).doesNotContainKey(a);
        // 실패: b 1점, c 1점 → 분모 2 → 보너스 min(30, 30)=30 → 절반 15
        assertThat(paid).containsEntry(b, 15).containsEntry(c, 15);
    }

    // ---------- 보상 계산 ----------

    @Test
    void 보상은_기본에_기여_비율_보너스를_더하고_소수점은_버리고_상한은_재분배하지_않는다() {
        CoopSettings st = settings();
        // 정수 예시: A 20 · B 10 (C 는 자발 이탈이라 분모에서 빠짐)
        assertThat(CoopSession.reward(true, 20, 30, st)).isEqualTo(60);
        assertThat(CoopSession.reward(true, 10, 30, st)).isEqualTo(50);
        assertThat(CoopSession.reward(false, 20, 30, st)).isEqualTo(15);
        assertThat(CoopSession.reward(false, 10, 30, st)).isEqualTo(10);
        // 소수점 예시: A 17 · B 10
        assertThat(CoopSession.reward(true, 17, 27, st)).isEqualTo(60);
        assertThat(CoopSession.reward(true, 10, 27, st)).isEqualTo(52);
        assertThat(CoopSession.reward(false, 17, 27, st)).isEqualTo(15);
        assertThat(CoopSession.reward(false, 10, 27, st)).isEqualTo(11);
        // 기여 0 · 실패로 0냥
        assertThat(CoopSession.reward(true, 0, 27, st)).isZero();
        assertThat(CoopSession.reward(false, 1, 1000, st)).isZero();
    }

    @Test
    void 영냥이면_지급_대기에_넣지_않는다() {
        CoopSession s = playing(0, a, b);
        s.tick(303_000); // 아무도 기여 안 함
        assertThat(s.unpaid()).isEmpty();
        assertThat(s.siteApply()).isEqualTo(CoopSession.SiteApply.NONE);
        assertThat(s.sweep(303_000 + 120_001)).isEqualTo(CoopSession.Sweep.REMOVE);
    }

    @Test
    void 지급과_반영이_끝나기_전에는_판을_치우지_않는다() {
        CoopSession s = playing(0, a, b);
        fetchOne(s, b, 3_000);
        fetchOne(s, b, 3_000);
        assemble(s, a, 0, 3_000);
        s.tick(303_000);
        assertThat(s.sweep(500_000)).isEqualTo(CoopSession.Sweep.KEEP);
        for (CoopSession.Result r : s.unpaid()) {
            s.paid(r.playerId(), 100);
        }
        assertThat(s.sweep(500_000)).isEqualTo(CoopSession.Sweep.KEEP); // 완공도 반영 전
        s.siteApplied();
        assertThat(s.sweep(500_000)).isEqualTo(CoopSession.Sweep.REMOVE);
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> player(CoopSession s, UUID id) {
        return ((List<Map<String, Object>>) s.view(0).get("players")).stream()
                .filter(p -> id.equals(p.get("playerId"))).findFirst().orElseThrow();
    }
}
