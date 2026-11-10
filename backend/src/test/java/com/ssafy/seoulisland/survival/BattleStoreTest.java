package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.sql.DataSource;
import org.junit.jupiter.api.*;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Real JDBC/transaction checks in H2 PostgreSQL mode; not a PostgreSQL integration claim. */
class BattleStoreTest {
    @Configuration @EnableTransactionManagement
    static class Config {
        // H2 2.4 IN-constant checks retain the DDL session; keep this isolated test connection open.
        @Bean DataSource source(){return new SingleConnectionDataSource("jdbc:h2:mem:"+UUID.randomUUID()+";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1","sa","",true);}
        @Bean JdbcClient db(DataSource ds){return JdbcClient.create(ds);}
        @Bean JsonMapper mapper(){return new JsonMapper();}
        @Bean PlatformTransactionManager tx(DataSource ds){return new DataSourceTransactionManager(ds);}
        @Bean BattleStore store(JdbcClient db,JsonMapper mapper){return new BattleStore(db,mapper);}
    }
    AnnotationConfigApplicationContext context;BattleStore store;JdbcTemplate sql;JsonMapper mapper;
    @BeforeEach void init() throws Exception {
        context=new AnnotationConfigApplicationContext(Config.class);store=context.getBean(BattleStore.class);mapper=context.getBean(JsonMapper.class);sql=new JdbcTemplate(context.getBean(DataSource.class));
        sql.execute("CREATE TABLE players(id UUID PRIMARY KEY)");
        try(var in=BattleStoreTest.class.getResourceAsStream("/db/migration/V20261023033345__drawn_gun_battle.sql")){
            String ddl=new String(Objects.requireNonNull(in).readAllBytes(),StandardCharsets.UTF_8).replace("TIMESTAMPTZ","TIMESTAMP WITH TIME ZONE").replaceAll("(?m)^--.*$","");
            for(String statement:ddl.split(";"))if(!statement.isBlank())sql.execute(statement);
        }
        // 스토리 여권 판정 열 (V20261031045954__story_combat_coop_casino_ledgers)
        sql.execute("ALTER TABLE battle_results ADD COLUMN left_match BOOLEAN NOT NULL DEFAULT false");
        sql.execute("ALTER TABLE battle_results ADD COLUMN engaged BOOLEAN");
        // 경기 요약 열 (V20261101064622__battle_match_summary, H2 는 열만)
        for(String column:new String[]{"game_mode VARCHAR(8)","humans SMALLINT","elapsed_seconds DOUBLE PRECISION","end_reason VARCHAR(16)","ended_by UUID"})sql.execute("ALTER TABLE battle_matches ADD COLUMN "+column);
    }
    @AfterEach void close(){context.close();}
    UUID player(){UUID id=UUID.randomUUID();sql.update("INSERT INTO players(id) VALUES(?)",id);return id;}
    JsonNode art(){
        List<Integer> pixels=new ArrayList<>(Collections.nCopies(64*40*4,0));for(int i=0;i<24;i++)pixels.set(i*4+3,255);
        return mapper.valueToTree(Map.of("pixels",pixels,"grip",Map.of("x",.2,"y",.5),"muzzle",Map.of("x",.8,"y",.5)));
    }
    BattleMatch match(){
        BattleMatch r=new BattleMatch(0,new Random(1));for(int i=0;i<4;i++){UUID id=player();r.join(id,"p",mapper.readTree("{}"),null,0);r.attach(id,"s"+i,0);}r.start(0);return r;
    }
    @Test void archivedArtworkRemainsAccountScopedAndCompactCosmeticOnly(){
        UUID id=player();
        sql.update("INSERT INTO battle_artworks(player_id,category_id,revision,art_data) VALUES(?,?,?,?)",id,"rifle",2,art().toString());
        assertThat(mapper.valueToTree(store.artworks(player())).isEmpty()).isTrue();
        JsonNode bank=store.bank(id);assertThat(bank.path("rifle").path("revision").asInt()).isEqualTo(2);
        assertThat(Base64.getDecoder().decode(bank.path("rifle").path("art").path("pixels64").asText())).hasSize(64*40*4);
        assertThat(bank.path("rifle").path("art").has("damage")).isFalse();
        assertThat(mapper.valueToTree(store.artworks(id)).path("rifle").path("art").path("pixels").size()).isEqualTo(64*40*4);
    }
    @Test void resultCommitIsAtomicAndRepeatedFinishDoesNotDuplicateRecords(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));for(var p:r.players.values())p.placement=1;r.phase="finished";
        store.finishedSnapshot(BattleStore.resultOf(r));store.finishedSnapshot(BattleStore.resultOf(r));
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results",Integer.class)).isEqualTo(4);
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,r.id)).isEqualTo("finished");
        assertThatThrownBy(()->store.startedSnapshot(BattleStore.startOf(r))).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void failedResultTransactionRollsBackEveryParticipant(){
        BattleMatch r=match();store.startedSnapshot(BattleStore.startOf(r));var last=new ArrayList<>(r.players.values()).getLast();sql.update("DELETE FROM players WHERE id=?",last.id);
        for(var p:r.players.values())p.placement=1;
        assertThatThrownBy(()->store.finishedSnapshot(BattleStore.resultOf(r))).isInstanceOf(Exception.class);
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results",Integer.class)).isZero();
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,r.id)).isEqualTo("playing");
    }
    @Test void recoveryAbortsOnlyUnfinishedPreviousRunAndKeepsConfirmedResults(){
        BattleMatch a=match(),b=match();store.startedSnapshot(BattleStore.startOf(a));store.startedSnapshot(BattleStore.startOf(b));for(var p:a.players.values())p.placement=1;store.finishedSnapshot(BattleStore.resultOf(a));
        BattleStore next=new BattleStore(context.getBean(JdbcClient.class),mapper);next.abortPreviousRun();
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,a.id)).isEqualTo("finished");
        assertThat(sql.queryForObject("SELECT status FROM battle_matches WHERE id=?",String.class,b.id)).isEqualTo("aborted");
        assertThat(sql.queryForObject("SELECT COUNT(*) FROM battle_results",Integer.class)).isEqualTo(4);
    }
    @Test void compactScopesPreserveLegacyAndLargeReticlesWithoutWeaponStatistics(){
        for(int count:new int[]{64*40,192*120})for(boolean integrated:new boolean[]{false,true}){
            List<Integer> reticle=new ArrayList<>(Collections.nCopies(count*4,0));
            reticle.set((count/2)*4,234);reticle.set((count/2)*4+1,170);reticle.set((count/2)*4+3,255);
            JsonNode original=art();
            JsonNode full=mapper.valueToTree(Map.of("pixels",original.path("pixels"),"grip",original.path("grip"),"muzzle",original.path("muzzle"),
                "scope",Map.of("enabled",true,"integrated",integrated,"anchor",Map.of("x",.1,"y",.001),"pixels",reticle,"bodyPixels",original.path("pixels"),"zoom",999)));
            UUID id=player();sql.update("INSERT INTO battle_artworks(player_id,category_id,art_data) VALUES(?,?,?)",id,"rifle",full.toString());
            JsonNode compact=store.bank(id).path("rifle").path("art"),scope=compact.path("scope");
            assertThat(scope.path("enabled").asBoolean()).isTrue();assertThat(scope.path("integrated").asBoolean()).isEqualTo(integrated);
            assertThat(scope.path("anchor")).isEqualTo(full.path("scope").path("anchor"));
            assertThat(scope.has("zoom")).isFalse();assertThat(compact.has("damage")).isFalse();
            byte[] runs=Base64.getDecoder().decode(scope.path("reticle").path("runs64").asText());
            List<Integer> restored=new ArrayList<>();
            for(int i=0;i<runs.length;i+=6){int length=Byte.toUnsignedInt(runs[i])*256+Byte.toUnsignedInt(runs[i+1]);for(int n=0;n<length;n++)for(int c=0;c<4;c++)restored.add(Byte.toUnsignedInt(runs[i+2+c]));}
            assertThat(restored).containsExactlyElementsOf(reticle);assertThat(runs.length).isLessThan(30);
            assertThat(scope.path("body").path("pixelCount").asInt()).isEqualTo(64*40);
        }
    }
}
