package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/** 협동 퀘스트 정산: 보상 원장 1행 · 완공도 1회 반영 · 동시 반영 · 단계 경계 (실제 PostgreSQL) */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class CoopPostgresTest {

    static final String SITE = "gwanghwa-site";

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    CoopRewards rewards;

    @Autowired
    CoopSites sites;

    @Autowired
    CoopSettings settings;

    UUID player;

    @BeforeEach
    void 플레이어와_현장을_준비한다() {
        UUID account = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')", account);
        player = UUID.randomUUID();
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, 0)",
                player, account, "c" + player.toString().substring(0, 8));
        sites.set(SITE, 0);
    }

    @Test
    void 같은_판_보상을_여러_번_불러도_원장은_한_줄이다() throws Exception {
        UUID session = UUID.randomUUID();
        ExecutorService pool = Executors.newFixedThreadPool(4);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<CoopRewards.Paid>> fs = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            fs.add(pool.submit(() -> { go.await(); return rewards.pay(session, player, 45); }));
        }
        go.countDown();
        for (Future<CoopRewards.Paid> f : fs) {
            assertThat(f.get(10, TimeUnit.SECONDS)).isEqualTo(new CoopRewards.Paid(45, 45L));
        }
        pool.shutdown();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_id=?", Long.class, player, session)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(45L);
    }

    @Test
    void 하루_게임_보상_한도를_넘으면_남은_만큼만_주고_다_차면_0이다() {
        assertThat(rewards.pay(UUID.randomUUID(), player, 2990)).isEqualTo(new CoopRewards.Paid(2990, 2990L));
        UUID clamped = UUID.randomUUID();
        assertThat(rewards.pay(clamped, player, 45)).isEqualTo(new CoopRewards.Paid(10, 3000L)); // 기본 한도 3000
        assertThat(rewards.pay(clamped, player, 45)).isEqualTo(new CoopRewards.Paid(10, 3000L)); // 같은 판 재호출은 처음 지급 그대로
        assertThat(rewards.pay(UUID.randomUUID(), player, 45)).isEqualTo(new CoopRewards.Paid(0, 3000L));
        assertThat(jdbc.queryForObject("SELECT COALESCE(SUM(amount),0) FROM coin_transactions WHERE player_id=?", Long.class, player)).isEqualTo(3000L);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(3000L);
    }

    @Test
    void 같은_판_완공도는_한_번만_오른다() {
        UUID session = UUID.randomUUID();
        CoopSites.Applied first = sites.apply(session, SITE, 40);
        CoopSites.Applied again = sites.apply(session, SITE, 40);
        assertThat(first.applied()).isTrue();
        assertThat(again.applied()).isFalse();
        assertThat(progress()).isEqualTo(40);
    }

    @Test
    void 두_판이_동시에_반영돼도_둘_다_더해진다() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch go = new CountDownLatch(1);
        Future<?> x = pool.submit(() -> { go.await(); return sites.apply(UUID.randomUUID(), SITE, 30); });
        Future<?> y = pool.submit(() -> { go.await(); return sites.apply(UUID.randomUUID(), SITE, 25); });
        go.countDown();
        x.get(10, TimeUnit.SECONDS);
        y.get(10, TimeUnit.SECONDS);
        pool.shutdown();
        assertThat(progress()).isEqualTo(55);
    }

    @Test
    void 단계는_20퍼센트에서_골조_100퍼센트에서_완공이고_넘친_만큼은_버린다() {
        assertThat(sites.apply(UUID.randomUUID(), SITE, 59).stage()).isZero();
        CoopSites.Applied up = sites.apply(UUID.randomUUID(), SITE, 1); // 60 = 300 의 20%
        assertThat(up.stage()).isEqualTo(1);
        assertThat(up.stageUp()).isTrue();
        CoopSites.Applied done = sites.apply(UUID.randomUUID(), SITE, 1_000);
        assertThat(done.progress()).isEqualTo(300);
        assertThat(done.stage()).isEqualTo(2);
    }

    @Test
    void 시연용_완공도_지정은_단계도_다시_계산한다() {
        assertThat(sites.set(SITE, 80).stage()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT stage FROM site_progress WHERE site_id=?", Integer.class, SITE)).isEqualTo(1);
        assertThat(sites.set(SITE, 0).stage()).isZero();
    }

    @Test
    void 서울아레나에서_타이밍시공과_지붕설치_후_보상과_기여를_한번만_저장한다() {
        assertThat(settings.minPlayers()).isEqualTo(1);
        CoopSettings.Site site = settings.site(SITE);
        assertThat(site.x()).isEqualTo(83);
        assertThat(site.z()).isEqualTo(-111);
        CoopSession session = new CoopSession(site, settings, 10_000);
        session.join(player, "혼자", true, site.x(), site.z(), 10_000);
        session.setReady(player, true, 10_000);
        long t = 10_000 + settings.countdownMs();
        session.tick(t);
        int goal=((Number)session.view(t).get("goal")).intValue();
        int buildCount=settings.skillGame()?goal-1:goal;
        for (int i = 0; i < buildCount; i++) {
            session.tick(t);
            for (int j = 0; j < settings.costPerAssembly(); j++) {
                var material = CoopSessionTest.materials(session, t).get(0);
                session.move(player, ((Number) material.get("x")).doubleValue(), ((Number) material.get("z")).doubleValue());
                session.pick(player, (Integer) material.get("id"), t);
                CoopSessionTest.deliverAt(session,player,0,t);
            }
            @SuppressWarnings("unchecked")
            var slot = ((List<java.util.Map<String,Object>>) session.view(t).get("slots")).get(0);
            session.move(player, ((Number)slot.get("x")).doubleValue(), ((Number)slot.get("z")).doubleValue());
            session.assembleStart(player, 0, (Integer)slot.get("task"), t);
            if(settings.skillGame()){
                var active=CoopSessionTest.slots(session,t).get(0);
                session.assembleHit(player,0,(Integer)slot.get("task"),t+((Number)active.get("timingMs")).longValue()/2);
            }
            session.tick(t + settings.holdMs());
            if (session.status() == CoopSession.Status.PLAYING && !"ROOF".equals(session.view(t).get("phase"))) {
                @SuppressWarnings("unchecked")
                var next = ((List<java.util.Map<String,Object>>) session.view(t + settings.holdMs()).get("slots")).get(0);
                assertThat(next.get("task")).isEqualTo(i + 1);
                assertThat(Math.hypot(((Number)next.get("x")).doubleValue()-((Number)slot.get("x")).doubleValue(),
                        ((Number)next.get("z")).doubleValue()-((Number)slot.get("z")).doubleValue())).isGreaterThan(settings.reach()+settings.slack());
            }
            t += settings.holdMs() + settings.respawnMs();
        }
        if(settings.skillGame()){
            var roof=CoopSessionTest.slots(session,t).get(0);
            assertThat(roof.get("required")).isEqualTo(0);
            session.move(player,((Number)roof.get("x")).doubleValue(),((Number)roof.get("z")).doubleValue());
            session.assembleStart(player,0,(Integer)roof.get("task"),t);
            session.tick(t+6000);t+=6000;
        }
        assertThat(session.status()).isEqualTo(CoopSession.Status.FINISHED);
        assertThat(session.view(t).get("outcome")).isEqualTo("SUCCESS");
        CoopService service = new CoopService(settings, mock(com.ssafy.seoulisland.island.Island.class), rewards, sites);
        service.settle(session); service.settle(session);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, player)).isEqualTo(60L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_id=?", Long.class, player, session.id)).isEqualTo(1);
        assertThat(progress()).isEqualTo(goal);
        assertThat(session.construction(t + 6_000).get("assembled")).isEqualTo(0);
        assertThat(((java.util.Map<?, ?>) service.sites().get(0).get("construction")).get("status")).isEqualTo("IDLE");
    }

    @Test
    void 중도급여를_먼저_지급해도_전체근무_종료후_원장과_잔액이_중복되지_않는다(){
        var site=settings.site(SITE);UUID account=UUID.randomUUID(),other=UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id,role,status) VALUES (?,'USER','ACTIVE')",account);
        jdbc.update("INSERT INTO players (id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",other,account,"s"+other.toString().substring(0,8));
        var session=new CoopSession(site,settings,10000);
        session.join(player,"나",true,site.x(),site.z(),10000);session.join(other,"친구",true,site.x(),site.z(),10000);
        session.selectShift(player,3,10000);session.setReady(player,true,10000);session.setReady(other,true,10000);session.tick(13000);
        CoopSessionTest.fetchOne(session,player,13000);CoopSessionTest.fetchOne(session,player,13000);
        var slot=CoopSessionTest.slots(session,13000).get(0);
        session.move(player,((Number)slot.get("x")).doubleValue(),((Number)slot.get("z")).doubleValue());
        session.assembleStart(player,0,(Integer)slot.get("task"),13001);
        if(settings.skillGame())session.assembleHit(player,0,(Integer)slot.get("task"),13001+settings.holdMs()/2);
        session.tick(13001+settings.holdMs());session.leave(player,CoopSession.Left.VOLUNTARY,43000);
        var service=new CoopService(settings,mock(com.ssafy.seoulisland.island.Island.class),rewards,sites);
        service.settle(session);service.settle(session);session.tick(193000);service.settle(session);
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,player)).isEqualTo(50L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_id=?",Long.class,player,session.id)).isEqualTo(1L);
        assertThat(progress()).isEqualTo(1);assertThat(session.unpaid()).isEmpty();
        // 개인 기여 원장: 판이 끝난 뒤 한 사람 한 줄, 다시 정산해도 그대로 (스토리 여권은 스스로 나간 사람을 인정하지 않는다)
        service.settle(session);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coop_session_results WHERE session_id=?",Long.class,session.id)).isEqualTo(2L);
        assertThat(jdbc.queryForObject("SELECT left_reason FROM coop_session_results WHERE session_id=? AND player_id=?",String.class,session.id,player)).isEqualTo("VOLUNTARY");
        assertThat(jdbc.queryForObject("SELECT score>0 FROM coop_session_results WHERE session_id=? AND player_id=?",Boolean.class,session.id,player)).isTrue();
    }

    @Test
    void 개인_기여_원장은_한_판_한_사람_한_줄이다() {
        UUID session = UUID.randomUUID();
        var results = List.of(new CoopSession.Result(player, "나", 3, CoopSession.Left.NONE, 40));
        rewards.record(session, SITE, "SUCCESS", results, id -> 120.0);
        rewards.record(session, SITE, "SUCCESS", List.of(new CoopSession.Result(player, "나", 9, CoopSession.Left.NONE, 90)), id -> 1.0);
        assertThat(jdbc.queryForObject("SELECT score FROM coop_session_results WHERE session_id=? AND player_id=?", Integer.class, session, player)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coop_session_results WHERE session_id=?", Long.class, session)).isEqualTo(1L);
    }

    private int progress() {
        return jdbc.queryForObject("SELECT progress FROM site_progress WHERE site_id=?", Integer.class, SITE);
    }
}
