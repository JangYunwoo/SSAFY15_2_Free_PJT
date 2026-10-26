package com.ssafy.seoulisland.admin.feedback;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** QA 파이프라인이 쓰는 GitLab REST v4 몇 개 (토큰은 PRIVATE-TOKEN 헤더, 로그에 남기지 않는다). */
@Component
public class QaGitLabClient {

    static final String LABEL = "qa";

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final QaGitLabProperties props;
    private final JsonMapper json;

    public QaGitLabClient(QaGitLabProperties props, JsonMapper json) {
        this.props = props;
        this.json = json;
    }

    /** GitLab 이 2xx 가 아닌 답을 줬다 (status 만, 본문은 메시지 앞부분만) */
    public static class GitLabException extends RuntimeException {
        final int status;

        GitLabException(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    public int createIssue(String title, String description, List<String> labels) {
        JsonNode r = send("POST", "/issues", Map.of("title", title, "description", description, "labels", String.join(",", labels)));
        return r.path("iid").asInt();
    }

    /** 이 티켓 표시가 본문에 있는 이슈 (만들고 나서 번호를 못 적고 죽었을 때 다시 만들지 않으려고) */
    public Optional<Integer> findIssue(String marker) {
        JsonNode r = send("GET", "/issues?labels=" + LABEL + "&in=description&per_page=5&search=" + enc(marker), null);
        for (JsonNode n : r) {
            if (n.path("description").asString("").contains(marker)) {
                return Optional.of(n.path("iid").asInt());
            }
        }
        return Optional.empty();
    }

    public void setClosed(int iid, boolean closed) {
        send("PUT", "/issues/" + iid, Map.of("state_event", closed ? "close" : "reopen"));
    }

    /** 이슈에 댓글 하나 */
    public void addNote(int iid, String body) {
        send("POST", "/issues/" + iid + "/notes", Map.of("body", body));
    }

    /** 이슈에 라벨을 붙이고 뗀다 (있는 라벨은 그대로) */
    public void changeLabels(int iid, List<String> add, List<String> remove) {
        send("PUT", "/issues/" + iid, Map.of("add_labels", String.join(",", add), "remove_labels", String.join(",", remove)));
    }

    /** since 뒤에 바뀐 · 닫힌 qa 이슈 번호 */
    public List<Integer> closedSince(Instant since) {
        JsonNode r = send("GET", "/issues?labels=" + LABEL + "&state=closed&per_page=100&updated_after=" + enc(since.toString()), null);
        List<Integer> out = new ArrayList<>();
        r.forEach(n -> out.add(n.path("iid").asInt()));
        return out;
    }

    /** branch 에 파일 하나를 쓴다 (브랜치가 없으면 main 에서 만든다). [skip ci] 라 배포 파이프라인이 돌지 않는다 */
    public void commitFile(String branch, String path, String content, String message) {
        try {
            send("GET", "/repository/branches/" + enc(branch), null);
        } catch (GitLabException e) {
            if (e.status != 404) {
                throw e;
            }
            send("POST", "/repository/branches?branch=" + enc(branch) + "&ref=main", null);
        }
        String msg = message + " [skip ci]";
        try {
            send("POST", "/repository/commits", Map.of("branch", branch, "commit_message", msg,
                    "actions", List.of(Map.of("action", "update", "file_path", path, "content", content))));
        } catch (GitLabException e) {
            if (e.status != 400) {
                throw e;
            }
            // 아직 파일이 없다
            send("POST", "/repository/commits", Map.of("branch", branch, "commit_message", msg,
                    "actions", List.of(Map.of("action", "create", "file_path", path, "content", content))));
        }
    }

    private JsonNode send(String method, String path, Object body) {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(props.baseUrl() + "/api/v4/projects/" + enc(props.project()) + path))
                .timeout(Duration.ofSeconds(15))
                .header("PRIVATE-TOKEN", props.token())
                .header("Accept", "application/json");
        if (body == null) {
            b.method(method, HttpRequest.BodyPublishers.noBody());
        } else {
            b.header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body), StandardCharsets.UTF_8));
        }
        HttpResponse<String> res;
        try {
            res = http.send(b.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new GitLabException(0, "GitLab 연결 실패: " + e.getClass().getSimpleName());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new GitLabException(0, "GitLab 요청이 끊김");
        }
        if (res.statusCode() / 100 != 2) {
            String text = res.body() == null ? "" : res.body();
            throw new GitLabException(res.statusCode(), "GitLab " + method + " " + res.statusCode() + " "
                    + text.substring(0, Math.min(200, text.length())));
        }
        String text = res.body();
        return text == null || text.isBlank() ? json.createObjectNode() : json.readTree(text);
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }
}
