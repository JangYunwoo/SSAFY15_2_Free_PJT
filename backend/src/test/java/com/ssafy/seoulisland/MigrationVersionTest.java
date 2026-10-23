package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * 마이그레이션 파일 이름 규칙.
 *
 * <p>V72 까지는 "마지막 번호 + 1" 로 붙였는데, 여러 브랜치가 같은 main 에서 갈라져 같은 번호를
 * 잡는 일이 반복됐다. V73 부터는 UTC 타임스탬프(VyyyyMMddHHmmss)를 버전으로 쓴다.
 * 먼저 만든 브랜치가 나중에 머지돼도 적용되도록 Flyway out-of-order 를 켜 두었다.
 */
class MigrationVersionTest {

    private static final Pattern VERSIONED_SQL = Pattern.compile("^V([0-9]+)__.+\\.sql$");
    /** 순번 방식의 마지막 버전. 이보다 큰 버전은 타임스탬프여야 한다. */
    private static final long LAST_SEQUENTIAL_VERSION = 72;
    private static final Pattern TIMESTAMP = Pattern.compile("^20[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])([01][0-9]|2[0-3])[0-5][0-9][0-5][0-9]$");

    private static List<String> names;

    @BeforeAll
    static void listMigrations() throws IOException {
        try (var files = Files.list(Path.of("src/main/resources/db/migration"))) {
            names = files.map(path -> path.getFileName().toString())
                    .filter(name -> name.endsWith(".sql"))
                    .toList();
        }
    }

    private static String version(String name) {
        var matcher = VERSIONED_SQL.matcher(name);
        matcher.matches();
        return matcher.group(1);
    }

    @Test
    void every_sql_file_is_a_versioned_migration() {
        assertThat(names)
                .as("마이그레이션은 V<버전>__<설명>.sql 이어야 한다")
                .allMatch(name -> VERSIONED_SQL.matcher(name).matches());
    }

    @Test
    void flyway_version_is_unique_across_sql_files() {
        Map<String, List<String>> byVersion = names.stream()
                .filter(name -> VERSIONED_SQL.matcher(name).matches())
                .collect(Collectors.groupingBy(MigrationVersionTest::version));

        Map<String, List<String>> duplicates = byVersion.entrySet().stream()
                .filter(entry -> entry.getValue().size() > 1)
                .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
        assertThat(duplicates).as("Flyway V 번호는 파일마다 고유해야 한다").isEmpty();
    }

    @Test
    void new_migrations_use_utc_timestamp_versions() {
        List<String> wrong = names.stream()
                .filter(name -> VERSIONED_SQL.matcher(name).matches())
                .filter(name -> {
                    String version = version(name);
                    boolean sequential = version.length() <= 3 && Long.parseLong(version) <= LAST_SEQUENTIAL_VERSION;
                    return !sequential && !TIMESTAMP.matcher(version).matches();
                })
                .toList();
        assertThat(wrong)
                .as("V72 다음부터는 V<UTC yyyyMMddHHmmss>__설명.sql 로 만든다 (scripts/new-migration.sh)")
                .isEmpty();
    }
}
