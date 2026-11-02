package com.ssafy.seoulisland.ops.role;

import com.ssafy.seoulisland.config.WorkerProperties;
import com.ssafy.seoulisland.generation.worker.WorkerAuthFilter;
import java.time.Duration;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/**
 * 다른 노드의 drain 상태 묻기 (운영 화면 {@code /admin/ops/nodes} · {@code /admin/ops/overview} 공통).
 *
 * <p>물어볼 곳은 <b>설정</b> {@code app.roles-peers} (환경 변수 {@code APP_ROLES_PEERS}, 쉼표로 나눈 {@code http://127.0.0.1:8083} 같은
 * 주소) 뿐이다. 요청 값으로 주소를 받지 않는다 (요청이 바깥 주소로 서버를 부르게 만들 수 없게).
 * 내부 API {@code /api/internal/v1/drain/status} 를 워커 비밀 헤더 · 1초 타임아웃으로 부른다.
 * 꺼진 · 죽은 노드는 {@code ok=false} (예외를 밖으로 던지지 않음).
 */
@Component
public class NodePeers {

    private final List<String> peers;
    private final Map.Entry<String, String> credential;
    private final RestClient http;

    @Autowired
    public NodePeers(WorkerProperties workers, @Value("${app.roles-peers:}") String peers) {
        this(workers, peers, Duration.ofSeconds(1));
    }

    NodePeers(WorkerProperties workers, String peers, Duration timeout) {
        this.peers = Arrays.stream(peers.split("[,\s]+")).map(String::strip).filter(s -> !s.isEmpty())
                .map(s -> s.replaceAll("/+$", "")).toList();
        this.credential = workers.parsed().entrySet().stream().findFirst().orElse(null);
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(timeout);
        f.setReadTimeout(timeout);
        this.http = RestClient.builder().requestFactory(f).build();
    }

    /** 설정된 피어 주소 (끝 / 뗌) */
    public List<String> peers() {
        return peers;
    }

    /** 설정된 피어마다 {@link #ask(String)} */
    public List<Map<String, Object>> askAll() {
        return peers.stream().map(this::ask).toList();
    }

    /**
     * 내부 API 한 번 부르기 (5번 배틀 관리자 등). status 0 = 닿지 않음 (연결 실패 · 시간 초과 · 자격 증명 없음) → error 에 이유.
     * 4xx · 5xx 도 예외 없이 status · body 로 돌려준다 (body 가 JSON 이 아니면 null).
     */
    public record Reply(String url, int status, Map<String, Object> body, String error) {
        public boolean reached() {
            return status > 0;
        }
    }

    @SuppressWarnings("unchecked")
    public Reply call(String peer, HttpMethod method, String path, Object body) {
        if (credential == null) {
            return new Reply(peer, 0, null, "WORKER_CREDENTIALS 없음");
        }
        try {
            RestClient.RequestBodySpec spec = http.method(method).uri(peer + path)
                    .header(WorkerAuthFilter.WORKER_ID_HEADER, credential.getKey())
                    .header(WorkerAuthFilter.WORKER_SECRET_HEADER, credential.getValue());
            if (body != null) {
                spec.contentType(MediaType.APPLICATION_JSON).body(body);
            }
            return spec.exchange((req, res) -> {
                Map<String, Object> parsed = null;
                try {
                    parsed = res.bodyTo(Map.class);
                } catch (RuntimeException ignored) {
                    // 빈 본문 · JSON 아님
                }
                return new Reply(peer, res.getStatusCode().value(), parsed, null);
            });
        } catch (RuntimeException e) {
            return new Reply(peer, 0, null, e.getClass().getSimpleName());
        }
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> ask(String peer) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("url", peer);
        if (credential == null) {
            out.put("ok", false);
            out.put("error", "WORKER_CREDENTIALS 없음");
            return out;
        }
        try {
            Map<String, Object> body = http.get().uri(peer + "/api/internal/v1/drain/status")
                    .header(WorkerAuthFilter.WORKER_ID_HEADER, credential.getKey())
                    .header(WorkerAuthFilter.WORKER_SECRET_HEADER, credential.getValue())
                    .retrieve().body(Map.class);
            out.put("ok", true);
            if (body != null) {
                body.remove("url");
                body.remove("ok");
                out.putAll(body);
            }
        } catch (RuntimeException e) {
            out.put("ok", false);
            out.put("error", e.getClass().getSimpleName());
        }
        return out;
    }
}
