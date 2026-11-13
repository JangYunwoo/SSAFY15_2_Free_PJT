package com.ssafy.seoulisland.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.FakeIslandPositions;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 2026-11-13 에이전트 집이 2호선 선로 위에 섰음 → 같은 칸 지도(선로 · 장애물) · 자리 미리 보기 · 동시 배치 잠금,
 * 그리고 에이전트 배치형 단독주택 일괄 철거 · 보상 (대상 확정 · 정확한 환급 · 대출 정산 · 가구 보존 · 롤백 · 중복 · 재개 · 신규 제외).
 *
 * <p>철거 작업은 집마다 따로 커밋하므로(TransactionTemplate) 이 클래스는 테스트 트랜잭션을 쓰지 않는다 → 끝나면 만든 행을 직접 정리.
 */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
@Import(FakeIslandPositions.Config.class)
class AgentHomeDemolitionPostgresTest {
    @Autowired JdbcClient db;
    @Autowired TransactionTemplate tx;
    @Autowired HomeSiteService homes;
    @Autowired HomeSiteRules rules;
    @Autowired HomeDecorService decor;
    @Autowired PropertyService properties;
    @Autowired AgentHomeDemolitionService demolitions;
    @Autowired FakeIslandPositions positions;
    @Autowired com.ssafy.seoulisland.loan.LoanService loans;

    record Who(UUID account, UUID player) {}
    final List<Who> made = new ArrayList<>();

    Who member(long coins, boolean agent) {
        UUID a = UUID.randomUUID(), p = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        if (agent) db.sql("UPDATE accounts SET account_type='AI_AGENT' WHERE id=?").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,?)").params(p, a, (agent ? "ag" : "hu") + a.toString().substring(0, 8), coins).update();
        Who w = new Who(a, p);
        made.add(w);
        return w;
    }
    long balance(Who w) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(w.player).query(Long.class).single(); }
    UUID buy(Who w) { return UUID.fromString(homes.purchase(w.account, "pink", "cream", UUID.randomUUID().toString()).body().get("propertyId").asString()); }
    UUID space(UUID home) { return db.sql("SELECT id FROM space_instances WHERE property_asset_id=?").param(home).query(UUID.class).single(); }
    boolean placed(UUID home) { return db.sql("SELECT EXISTS(SELECT 1 FROM home_placements WHERE property_asset_id=?)").param(home).query(Boolean.class).single(); }
    String code(Runnable r) { try { r.run(); return null; } catch (ApiProblem e) { return e.code(); } }

    /** 비어 있는 자리 (칸 지도 + DB 간격) — 다른 테스트 자리와 멀리 (서쪽부터 훑음) */
    double[] free(double ox, double oz) {
        for (int r = 0; r <= 80; r++) for (int dz = -r; dz <= r; dz++) for (int dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) != r) continue;
            double x = Math.rint(ox) + dx, z = Math.rint(oz) + dz;
            if (Boolean.TRUE.equals(homes.checkSpot(x, z, 0, null).get("ok"))) return new double[] {x, z};
        }
        throw new AssertionError("빈 땅이 없음");
    }
    void place(Who w, UUID home, double[] s) {
        positions.put(w.player, s[0], s[1] + 4);
        homes.place(w.account, home, s[0], s[1], 0, null, "pink", "cream", UUID.randomUUID().toString());
    }

    @AfterEach void cleanup() {
        db.sql("UPDATE agent_home_demolition_runs SET finished_at=now() WHERE finished_at IS NULL").update();
        for (Who w : made) db.sql("DELETE FROM home_placements WHERE property_asset_id IN (SELECT id FROM owned_assets WHERE owner_player_id=?)").param(w.player).update();
        db.sql("DROP TRIGGER IF EXISTS demolition_test_fail ON asset_transfers").update();
    }

    // ---------- 자리 규칙 (사람 · 에이전트 같음) ----------

    @Test void serverMapRefusesTheTramLineAndObstaclesInEveryRotation() throws Exception {
        var mapper = new tools.jackson.databind.json.JsonMapper();
        // 선로 샘플은 프론트 노선 파일(shared/tram-line.json)에 없으므로 굽힌 장애물 · 알려진 선로 자리로 확인
        var obstacles = mapper.readTree(new org.springframework.core.io.ClassPathResource("home-obstacles.json").getInputStream());
        assertThat(obstacles.path("colliders").size()).isGreaterThan(50);
        for (var o : obstacles.path("colliders")) {
            double x = o.get(0).asString().equals("c") ? o.get(1).asDouble() : (o.get(1).asDouble() + o.get(3).asDouble()) / 2;
            double z = o.get(0).asString().equals("c") ? o.get(2).asDouble() : (o.get(2).asDouble() + o.get(4).asDouble()) / 2;
            for (int rot = 0; rot < 4; rot++) assertThat(rules.spotError(Math.rint(x * 2) / 2, Math.rint(z * 2) / 2, rot)).as("%s rot %d", o, rot).isNotNull();
        }
        // 2026-11-13 운영에서 에이전트 집이 선 선로 자리 (agents/data/homespots.json 옛 자리 · 프론트 tests/homeSites.test.js 가 선로 전체를 검사)
        for (double[] s : new double[][] {{42, -7, 0}, {39, 4, 1}, {-34, 5, 1}, {-19, 6, 3}, {-52, 12, 3}, {-65, 63, 3}})
            assertThat(rules.spotError(s[0], s[1], (int) s[2])).as("선로 옆 %s,%s", s[0], s[1]).isEqualTo("NOT_BUILDABLE");
        assertThat(rules.spotError(-1000, 0, 0)).isEqualTo("OUTSIDE");
    }

    @Test void spotCheckUsesTheSamePlacementRulesWithoutChargingAnything() {
        Who w = member(30_000, true);
        UUID home = buy(w);
        double[] s = free(-140, -40);
        assertThat(homes.checkSpot(s[0], s[1], 0, null)).containsEntry("ok", true);
        assertThat(homes.checkSpot(42, -7, 0, null)).containsEntry("reason", "NOT_BUILDABLE");
        assertThat(homes.checkSpot(s[0] + 0.3, s[1], 0, null)).containsEntry("reason", "INVALID");
        long before = balance(w);
        place(w, home, s);
        assertThat(balance(w)).isEqualTo(before);
        assertThat(homes.checkSpot(s[0] + 1, s[1], 0, null)).containsEntry("reason", "TAKEN");
        assertThat(homes.checkSpot(s[0] + 1, s[1], 0, home)).as("옮기는 내 집은 간격에서 뺌").containsEntry("ok", true);
        // 놓기도 같은 판정 · 실패하면 돈 그대로
        Who other = member(30_000, false);
        UUID theirs = buy(other);
        long mid = balance(other);
        positions.put(other.player, 42, -3);
        assertThat(code(() -> homes.place(other.account, theirs, 42, -7, 0, null, "pink", "cream", UUID.randomUUID().toString()))).isEqualTo("HOME_SPOT_BLOCKED");
        positions.put(other.player, s[0] + 1, s[1] + 4);
        assertThat(code(() -> homes.place(other.account, theirs, s[0] + 1, s[1], 0, null, "pink", "cream", UUID.randomUUID().toString()))).isEqualTo("HOME_SPOT_TAKEN");
        assertThat(balance(other)).isEqualTo(mid);
    }

    @Test void aPersonAndAnAgentPlacingOnTheSameSpotAtOnceNeverOverlap() throws Exception {
        Who person = member(30_000, false), agent = member(30_000, true);
        UUID a = buy(person), b = buy(agent);
        double[] s = free(-160, 10);
        positions.put(person.player, s[0], s[1] + 4);
        positions.put(agent.player, s[0], s[1] + 4);
        var barrier = new CyclicBarrier(2);
        var f1 = CompletableFuture.supplyAsync(() -> { await(barrier); return code(() -> homes.place(person.account, a, s[0], s[1], 0, null, "pink", "cream", UUID.randomUUID().toString())); });
        var f2 = CompletableFuture.supplyAsync(() -> { await(barrier); return code(() -> homes.place(agent.account, b, s[0] + 1, s[1], 0, null, "pink", "cream", UUID.randomUUID().toString())); });
        List<String> codes = new ArrayList<>(List.of(String.valueOf(f1.get()), String.valueOf(f2.get())));
        assertThat(codes).containsExactlyInAnyOrder("null", "HOME_SPOT_TAKEN");
        assertThat(db.sql("SELECT count(*) FROM home_placements WHERE property_asset_id IN (?,?)").params(a, b).query(Long.class).single()).isEqualTo(1);
    }
    static void await(CyclicBarrier b) { try { b.await(); } catch (Exception e) { throw new RuntimeException(e); } }

    // ---------- 철거 · 보상 ----------

    @Test void demolitionTakesOnlyPlacedAgentHomesRefundsEveryCoinPaidForThemAndKeepsFurniture() {
        Who agent = member(80_000, true), person = member(80_000, false), unplaced = member(80_000, true);
        UUID home = buy(agent), human = buy(person), notPlaced = buy(unplaced);
        double[] s = free(-120, -60), t = free(-120, 40);
        place(agent, home, s);
        place(person, human, t);
        homes.expand(agent.account, home, 2, UUID.randomUUID().toString());                       // 넓히기 3,000
        positions.put(agent.player, s[0] + 4, s[1] + 4);
        homes.place(agent.account, home, s[0], s[1], 0, null, "#123456", "cream", UUID.randomUUID().toString()); // 색칠비
        decor.paint(agent.account, space(home), HomeDecorService.Part.WALLPAPER, "#112233", UUID.randomUUID().toString()); // 꾸미기
        properties.purchaseFurniture(agent.account, "aquarium_small", UUID.randomUUID().toString());
        db.sql("INSERT INTO placed_assets(id, space_id, item_code, position_x, position_z) VALUES (?,?,?,0,0)").params(UUID.randomUUID(), space(home), "aquarium_small").update();
        long inventory = db.sql("SELECT COALESCE(sum(quantity),0) FROM inventory_stacks WHERE player_id=?").param(agent.player).query(Long.class).single();
        long paid = db.sql("SELECT -sum(amount) FROM coin_transactions WHERE player_id=? AND amount<0 AND reason_type IN ('PROPERTY_BUY','PROPERTY_BUILD','PROPERTY_MOVE','SHOP_PURCHASE') AND reason_id IN (?,?)")
                .params(agent.player, home, space(home)).query(Long.class).single();
        assertThat(paid).as("산 값 + 넓힌 값 + 색칠 + 꾸미기").isGreaterThan(rules.price + 3_000);
        long before = balance(agent), humanBefore = balance(person);

        var run = demolitions.create(null, "선로 위 에이전트 집 정리");
        UUID id = UUID.fromString((String) run.get("runId"));
        assertThat(ids(run)).contains(home.toString()).doesNotContain(human.toString(), notPlaced.toString());
        assertThat(item(run, home)).containsEntry("expectedCashRefund", paid);
        assertThat(balance(agent)).as("미리 보기는 돈 · 집 그대로").isEqualTo(before);
        assertThat(placed(home)).isTrue();

        var done = demolitions.execute(id);
        assertThat(item(done, home)).containsEntry("status", "DONE").containsEntry("cashRefund", paid).containsEntry("debtSettled", 0L);
        assertThat(balance(agent)).isEqualTo(before + paid);
        assertThat(placed(home)).isFalse();
        assertThat(db.sql("SELECT lifecycle_status FROM owned_assets WHERE id=?").param(home).query(String.class).single()).as("회수 (무료 재배치 없음)").isEqualTo("BURNED");
        assertThat(homes.heldHomes(agent.player)).isZero();
        assertThat(homes.list().get("items").toString()).doesNotContain(home.toString()).contains(human.toString());
        assertThat(db.sql("SELECT count(*) FROM placed_assets WHERE space_id=?").param(space(home)).query(Long.class).single()).isZero();
        assertThat(db.sql("SELECT COALESCE(sum(quantity),0) FROM inventory_stacks WHERE player_id=?").param(agent.player).query(Long.class).single()).as("가구 소유는 그대로").isEqualTo(inventory);
        // 사람 집 · 안 놓은 에이전트 집은 그대로
        assertThat(placed(human)).isTrue();
        assertThat(balance(person)).isEqualTo(humanBefore);
        assertThat(db.sql("SELECT lifecycle_status FROM owned_assets WHERE id=?").param(notPlaced).query(String.class).single()).isEqualTo("ACTIVE");
        // 재실행 · 새 작업: 추가 환급 없음
        long after = balance(agent);
        demolitions.execute(id);
        var again = demolitions.create(null, "다시");
        assertThat(ids(again)).doesNotContain(home.toString());
        demolitions.execute(UUID.fromString((String) again.get("runId")));
        assertThat(balance(agent)).isEqualTo(after);
        assertThat(db.sql("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='REFUND' AND reason_id=?").params(agent.player, home).query(Long.class).single()).isEqualTo(1);
    }

    @Test void mortgagedHomesPayTheDebtFirstAndNeverPayTheSameCoinsTwice() {
        Who small = member(10_000, true), big = member(10_000, true);
        UUID a = UUID.fromString(loans.mortgageHome(small.account, "pink", "cream", 6_000, UUID.randomUUID().toString()).body().get("propertyId").asString());
        UUID b = UUID.fromString(loans.mortgageHome(big.account, "pink", "cream", 6_000, UUID.randomUUID().toString()).body().get("propertyId").asString());
        place(small, a, free(-150, -80));
        place(big, b, free(-150, 70));
        // 빚이 환급보다 큰 집: 밀린 이자 7,000 (원금 6,000 + 이자 7,000 = 13,000 > 산 값 10,000)
        db.sql("UPDATE loans SET interest_left=7000 WHERE collateral_asset_id=?").param(b).update();
        long sb = balance(small), bb = balance(big);
        var run = demolitions.create(null, "대출 정산");
        var done = demolitions.execute(UUID.fromString((String) run.get("runId")));

        assertThat(item(done, a)).as("errors %s", done.get("errors")).containsEntry("grossRefund", rules.price).containsEntry("debtSettled", 6_000L).containsEntry("cashRefund", rules.price - 6_000).containsEntry("debtWrittenOff", 0L);
        assertThat(balance(small)).isEqualTo(sb + rules.price - 6_000);
        assertThat(db.sql("SELECT status FROM loans WHERE collateral_asset_id=?").param(a).query(String.class).single()).isEqualTo("PAID");

        assertThat(item(done, b)).containsEntry("debtSettled", rules.price).containsEntry("cashRefund", 0L).containsEntry("debtWrittenOff", 3_000L);
        assertThat(balance(big)).as("빚을 갚고 남는 돈 없음 · 빚도 더 안 늘어남").isEqualTo(bb);
        assertThat(db.sql("SELECT status FROM loans WHERE collateral_asset_id=?").param(b).query(String.class).single()).isEqualTo("FORECLOSED");
        // 원장: 환급 + 상환이 한 번씩 (현금과 대출 상환으로 이중 보상 없음)
        assertThat(db.sql("SELECT sum(amount) FROM coin_transactions WHERE player_id=? AND reason_type IN ('REFUND','LOAN_REPAY') AND created_at > now() - interval '1 hour'")
                .param(small.player).query(Long.class).single()).isEqualTo(rules.price - 6_000);
    }

    @Test void aFailingHomeRollsBackAloneStaysPendingAndAResumeFinishesOnlyTheRest() {
        Who one = member(30_000, true), two = member(30_000, true);
        UUID a = buy(one), b = buy(two);
        place(one, a, free(-130, -100));
        place(two, b, free(-130, 100));
        var run = demolitions.create(null, "중단 · 재개");
        UUID id = UUID.fromString((String) run.get("runId"));
        // b 를 회수하는 순간 실패하게 (그 집 트랜잭션만 되돌아감)
        db.sql("""
            CREATE OR REPLACE FUNCTION demolition_test_fail() RETURNS trigger AS $$ BEGIN
              IF NEW.asset_id = '%s' THEN RAISE EXCEPTION 'boom'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql
            """.formatted(b)).update();
        db.sql("CREATE TRIGGER demolition_test_fail BEFORE INSERT ON asset_transfers FOR EACH ROW EXECUTE FUNCTION demolition_test_fail()").update();
        long b0 = balance(two);
        var first = demolitions.execute(id);
        assertThat(item(first, a)).containsEntry("status", "DONE");
        assertThat(item(first, b)).containsEntry("status", "PENDING");
        assertThat((List<?>) first.get("errors")).hasSize(1);
        assertThat(balance(two)).as("실패한 집은 환급 · 대출 · 회수 모두 되돌아감").isEqualTo(b0);
        assertThat(placed(b)).isTrue();
        assertThat(first.get("finishedAt")).as("남은 집이 있으면 작업은 열려 있음").isNull();
        // 새 집은 대상에 안 들어감 (작업 중에 지은 집)
        Who late = member(30_000, true);
        UUID c = buy(late);
        place(late, c, free(-90, -20));
        db.sql("DROP TRIGGER demolition_test_fail ON asset_transfers").update();
        long a1 = balance(one);
        var resumed = demolitions.execute(id);
        assertThat(item(resumed, b)).containsEntry("status", "DONE").containsEntry("cashRefund", rules.price);
        assertThat(balance(two)).isEqualTo(b0 + rules.price);
        assertThat(balance(one)).as("이미 끝난 집은 다시 안 함").isEqualTo(a1);
        assertThat(ids(resumed)).doesNotContain(c.toString());
        assertThat(placed(c)).isTrue();
        assertThat(resumed.get("finishedAt")).isNotNull();
    }

    @Test void unclearHomesAreHeldUntouchedAndOnlyOneRunCanBeOpen() {
        Who w = member(30_000, true);
        UUID home = buy(w);
        place(w, home, free(-110, 120));
        db.sql("UPDATE property_instances SET purchase_price=purchase_price+1 WHERE owned_asset_id=?").param(home).update(); // 기록과 안 맞는 집값
        var run = demolitions.create(null, "근거 확인");
        assertThatThrownBy(() -> demolitions.create(null, "둘째")).isInstanceOf(ApiProblem.class).hasMessageContaining("끝나지 않은");
        long before = balance(w);
        var done = demolitions.execute(UUID.fromString((String) run.get("runId")));
        assertThat(item(done, home)).containsEntry("status", "HELD");
        assertThat((String) item(done, home).get("holdReason")).contains("집값");
        assertThat(balance(w)).isEqualTo(before);
        assertThat(placed(home)).isTrue();
    }

    @SuppressWarnings("unchecked") static List<Map<String, Object>> itemsOf(Map<String, Object> r) { return (List<Map<String, Object>>) r.get("items"); }
    static List<String> ids(Map<String, Object> r) { return itemsOf(r).stream().map(m -> (String) m.get("propertyId")).toList(); }
    static Map<String, Object> item(Map<String, Object> r, UUID home) {
        return itemsOf(r).stream().filter(m -> home.toString().equals(m.get("propertyId"))).findFirst().orElseThrow(() -> new AssertionError("없음 " + home));
    }
}
