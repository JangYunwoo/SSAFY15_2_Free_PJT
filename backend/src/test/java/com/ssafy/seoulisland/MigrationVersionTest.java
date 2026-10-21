package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;

class MigrationVersionTest {

    private static final Pattern VERSIONED_SQL = Pattern.compile("^V([0-9]+)__.+\\.sql$");

    @Test
    void flyway_version_is_unique_across_sql_files() throws IOException {
        Path directory = Path.of("src/main/resources/db/migration");
        Map<String, List<String>> byVersion;
        try (var files = Files.list(directory)) {
            byVersion = files.map(path -> path.getFileName().toString())
                    .filter(name -> VERSIONED_SQL.matcher(name).matches())
                    .collect(Collectors.groupingBy(name -> {
                        var matcher = VERSIONED_SQL.matcher(name);
                        matcher.matches();
                        return matcher.group(1);
                    }));
        }

        Map<String, List<String>> duplicates = byVersion.entrySet().stream()
                .filter(entry -> entry.getValue().size() > 1)
                .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
        assertThat(duplicates).as("Flyway V 번호는 파일마다 고유해야 한다").isEmpty();
    }
}
