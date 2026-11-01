package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.support.PostgresInitializer;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.regex.Pattern;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * 업그레이드 DB 검사 (10번 D-3). 빈 DB 전체 적용은 {@link MigrationAndConstraintTest} 가 본다.
 *
 * <ol>
 *   <li>main 의 마이그레이션(= 지금 운영 스키마)을 적용하고</li>
 *   <li>{@code db/upgrade-seed.sql} 로 대표 행을 넣은 뒤</li>
 *   <li>main + 이 브랜치의 새 마이그레이션을 운영과 같은 설정(out-of-order, validate)으로 적용 → 성공해야 하고 시드 행이 남아야 한다</li>
 *   <li>그 스키마가 빈 DB 에 같은 마이그레이션을 처음부터 적용한 스키마와 같아야 하고</li>
 *   <li>앱(Spring 컨텍스트, {@code ddl-auto: validate})이 그 DB 로 떠야 한다.</li>
 * </ol>
 *
 * <p>main 사본 · 적용 대상 폴더는 {@code scripts/migration-upgrade-check.sh} 가 만들어 시스템 속성
 * {@code migration.upgrade.base} · {@code migration.upgrade.target} 으로 넘긴다. 없으면 둘 다 이 체크아웃의 폴더다.
 * {@code test} · {@code postgresTest} 에서는 돌지 않는다 ({@code ./gradlew migrationUpgradeTest}).
 */
@Tag("migration-upgrade")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = MigrationUpgradeTest.UpgradedDatabase.class)
class MigrationUpgradeTest {

    private static final String LOCAL_MIGRATIONS = "src/main/resources/db/migration";
    private static final List<String> SEEDED_TABLES = List.of("accounts", "players", "business_operations", "coin_transactions");

    @Autowired DataSource dataSource;

    @Test
    void branch_migrations_apply_on_top_of_main_schema_and_keep_existing_rows() {
        Prepared prepared = UpgradedDatabase.prepared();
        assertThat(prepared.seededRowsBefore()).allSatisfy((table, rows) -> assertThat(rows).as(table).isPositive());
        assertThat(prepared.seededRowsAfter()).as("새 마이그레이션이 기존 행을 지우면 안 된다").isEqualTo(prepared.seededRowsBefore());
    }

    @Test
    void upgraded_schema_matches_a_fresh_database() {
        Prepared prepared = UpgradedDatabase.prepared();
        assertThat(prepared.freshSchema()).as("pg_dump 결과가 비면 비교가 의미 없다").hasSizeGreaterThan(100);
        var onlyUpgraded = new TreeSet<>(prepared.upgradedSchema());
        onlyUpgraded.removeAll(prepared.freshSchema());
        var onlyFresh = new TreeSet<>(prepared.freshSchema());
        onlyFresh.removeAll(prepared.upgradedSchema());
        assertThat(onlyUpgraded).as("업그레이드 DB 에만 있는 정의 (빈 DB 전체 적용과 달라짐)").isEmpty();
        assertThat(onlyFresh).as("빈 DB 에만 있는 정의 (업그레이드 경로에서 빠짐)").isEmpty();
    }

    @Test
    void application_starts_on_the_upgraded_database() throws SQLException {
        try (Connection connection = dataSource.getConnection(); var statement = connection.createStatement();
                var rs = statement.executeQuery("SELECT current_database()")) {
            rs.next();
            assertThat(rs.getString(1)).isEqualTo(UpgradedDatabase.UPGRADE_DB);
        }
    }

    /** 브랜치 버전이 main 의 최신 버전보다 낮아도(먼저 만든 브랜치가 나중에 머지) 운영 설정으로 적용된다. */
    @Test
    void lower_version_from_an_older_branch_is_applied_out_of_order(@TempDir Path extra) throws Exception {
        Files.writeString(extra.resolve("V20200101000000__upgrade_out_of_order_probe.sql"),
                "CREATE TABLE upgrade_out_of_order_probe(id int);\n", StandardCharsets.UTF_8);
        String db = UpgradedDatabase.copyOfBase("mu_out_of_order");
        int executed = UpgradedDatabase.flyway(db, UpgradedDatabase.baseDir(), extra).migrate().migrationsExecuted;
        assertThat(executed).isEqualTo(1);
        try (Connection c = UpgradedDatabase.connect(db); var s = c.createStatement();
                var rs = s.executeQuery("SELECT to_regclass('upgrade_out_of_order_probe') IS NOT NULL")) {
            rs.next();
            assertThat(rs.getBoolean(1)).isTrue();
        }
    }

    /** 음성 시험: 없는 컬럼을 쓰는 새 마이그레이션은 업그레이드 단계에서 실패한다. */
    @Test
    void broken_branch_migration_fails_the_upgrade(@TempDir Path extra) throws Exception {
        Files.writeString(extra.resolve("V29991231235959__upgrade_broken_probe.sql"),
                "UPDATE players SET upgrade_no_such_column = 1;\n", StandardCharsets.UTF_8);
        String db = UpgradedDatabase.copyOfBase("mu_broken");
        assertThatThrownBy(() -> UpgradedDatabase.flyway(db, UpgradedDatabase.baseDir(), extra).migrate())
                .isInstanceOf(FlywayException.class)
                .hasMessageContaining("upgrade_no_such_column");
    }

    record Prepared(Map<String, Long> seededRowsBefore, Map<String, Long> seededRowsAfter,
            List<String> upgradedSchema, List<String> freshSchema) {
    }

    /** 업그레이드 DB 를 만들고 앱 컨텍스트가 그 DB 를 쓰게 한다. 컨테이너는 다른 테스트와 같은 것을 쓴다. */
    static class UpgradedDatabase implements ApplicationContextInitializer<ConfigurableApplicationContext> {

        static final String BASE_DB = "mu_base";
        static final String UPGRADE_DB = "mu_upgrade";
        static final String FRESH_DB = "mu_fresh";
        private static Prepared prepared;

        static synchronized Prepared prepared() {
            if (prepared == null) {
                try {
                    prepared = prepare();
                } catch (Exception e) {
                    throw new IllegalStateException("업그레이드 DB 준비 실패: " + e.getMessage(), e);
                }
            }
            return prepared;
        }

        @Override
        public void initialize(ConfigurableApplicationContext context) {
            prepared();
            PostgreSQLContainer container = PostgresInitializer.container();
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("migration-upgrade-db", Map.of(
                    "spring.datasource.url", url(UPGRADE_DB),
                    "spring.datasource.username", container.getUsername(),
                    "spring.datasource.password", container.getPassword(),
                    "spring.datasource.driver-class-name", "org.postgresql.Driver",
                    // 오래된 브랜치는 main 에 나중에 생긴 파일이 없다: 적용됐지만 이 체크아웃에 없는 버전은 넘어간다.
                    "spring.flyway.ignore-migration-patterns", "*:missing")));
        }

        static Path baseDir() {
            return dir("migration.upgrade.base");
        }

        static Path targetDir() {
            return dir("migration.upgrade.target");
        }

        private static Path dir(String property) {
            String value = System.getProperty(property, "");
            return Path.of(value.isBlank() ? LOCAL_MIGRATIONS : value).toAbsolutePath();
        }

        private static Prepared prepare() throws Exception {
            for (String db : List.of(BASE_DB, UPGRADE_DB, FRESH_DB)) {
                recreate(db, null);
            }
            flyway(BASE_DB, baseDir()).migrate();
            recreate(UPGRADE_DB, BASE_DB);

            Map<String, Long> before;
            try (Connection c = connect(UPGRADE_DB); var s = c.createStatement()) {
                s.execute(new String(MigrationUpgradeTest.class.getResourceAsStream("/db/upgrade-seed.sql").readAllBytes(),
                        StandardCharsets.UTF_8));
                before = counts(c);
            }
            flyway(UPGRADE_DB, targetDir()).migrate();
            Map<String, Long> after;
            try (Connection c = connect(UPGRADE_DB)) {
                after = counts(c);
            }
            flyway(FRESH_DB, targetDir()).migrate();
            return new Prepared(before, after, schema(UPGRADE_DB), schema(FRESH_DB));
        }

        /** Same switches as application.yml (out-of-order, validate on migrate, no baseline). */
        static Flyway flyway(String db, Path... locations) {
            String[] fs = java.util.Arrays.stream(locations).map(path -> "filesystem:" + path).toArray(String[]::new);
            PostgreSQLContainer container = PostgresInitializer.container();
            return Flyway.configure()
                    .dataSource(url(db), container.getUsername(), container.getPassword())
                    .locations(fs)
                    .outOfOrder(true)
                    .validateOnMigrate(true)
                    .baselineOnMigrate(false)
                    .cleanDisabled(true)
                    .load();
        }

        static String copyOfBase(String db) throws SQLException {
            prepared();
            recreate(db, BASE_DB);
            return db;
        }

        static Connection connect(String db) throws SQLException {
            PostgreSQLContainer container = PostgresInitializer.container();
            return DriverManager.getConnection(url(db), container.getUsername(), container.getPassword());
        }

        private static String url(String db) {
            PostgreSQLContainer container = PostgresInitializer.container();
            return "jdbc:postgresql://" + container.getHost() + ":" + container.getMappedPort(5432) + "/" + db;
        }

        private static void recreate(String db, String template) throws SQLException {
            try (Connection c = connect(PostgresInitializer.container().getDatabaseName()); var s = c.createStatement()) {
                s.execute("DROP DATABASE IF EXISTS " + db + " WITH (FORCE)");
                s.execute("CREATE DATABASE " + db + (template == null ? "" : " TEMPLATE " + template));
            }
        }

        private static Map<String, Long> counts(Connection c) throws SQLException {
            Map<String, Long> counts = new LinkedHashMap<>();
            for (String table : SEEDED_TABLES) {
                try (var s = c.createStatement(); var rs = s.executeQuery("SELECT count(*) FROM " + table)) {
                    rs.next();
                    counts.put(table, rs.getLong(1));
                }
            }
            return counts;
        }

        private static final Pattern NOISE = Pattern.compile("^(--.*|SET .*|SELECT pg_catalog\\.set_config.*|\\\\(un)?restrict .*|\\s*)$");

        /**
         * {@code pg_dump --schema-only} as a sorted list of statements without Flyway's history table.
         * Column lines inside CREATE TABLE are sorted too: out-of-order application may add columns in another order.
         */
        static List<String> schema(String db) throws IOException, InterruptedException {
            PostgreSQLContainer container = PostgresInitializer.container();
            var dump = container.execInContainer("pg_dump", "--schema-only", "--no-owner", "--no-privileges",
                    "-U", container.getUsername(), "-d", db);
            if (dump.getExitCode() != 0) {
                throw new IllegalStateException("pg_dump failed: " + dump.getStderr());
            }
            StringBuilder kept = new StringBuilder();
            for (String line : dump.getStdout().split("\n")) {
                if (!NOISE.matcher(line).matches()) {
                    kept.append(line.stripTrailing()).append('\n');
                }
            }
            List<String> statements = new ArrayList<>();
            for (String statement : kept.toString().split(";\n")) {
                String trimmed = statement.strip();
                if (trimmed.isEmpty() || trimmed.contains("flyway_schema_history")) {
                    continue;
                }
                statements.add(normalizeTable(trimmed));
            }
            statements.sort(null);
            return statements;
        }

        private static String normalizeTable(String statement) {
            if (!statement.startsWith("CREATE TABLE ") || !statement.contains("(\n")) {
                return statement;
            }
            int open = statement.indexOf("(\n");
            int close = statement.lastIndexOf("\n)");
            if (close < open) {
                return statement;
            }
            List<String> columns = new ArrayList<>();
            for (String line : statement.substring(open + 2, close).split("\n")) {
                columns.add(line.strip().replaceAll(",$", ""));
            }
            columns.sort(null);
            return statement.substring(0, open) + "(\n    " + String.join(",\n    ", columns) + statement.substring(close);
        }
    }
}
