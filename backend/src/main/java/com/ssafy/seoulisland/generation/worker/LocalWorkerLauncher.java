package com.ssafy.seoulisland.generation.worker;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.config.WorkerProperties;

/**
 * 로컬 개발용: 백엔드가 뜨면 AI Worker(ai-worker/)도 자식 프로세스로 띄우고, 백엔드가 꺼질 때 같이 끈다.
 *
 * <p>Worker 는 원래 백엔드와 따로 도는 클라이언트다(운영에서는 GPU 서버에서 따로 띄운다). 하지만 로컬에서
 * 둘을 따로 켜는 걸 잊으면 작업이 "차례를 기다리는 중"에서 영원히 멈춰 기능이 고장 난 것처럼 보인다.
 * 그래서 local 프로필에서만 켠다 ({@code app.worker.autostart}).
 *
 * <p>설정은 백엔드와 같은 .env 에서 읽는다. HUNYUAN_REPO 가 있으면 진짜 모델, 없으면 GPU 없이 도는 fake.
 * Worker 를 준비하지 않은 PC(ai-worker/.venv 없음, WORKER_CREDENTIALS 없음)에서는 로그만 남기고 넘어간다.
 *
 * <p>강제 종료로 백엔드가 Worker 를 못 끄고 죽으면 Worker 가 GPU 를 쥔 채 남는다. 다음 기동 때 PID 파일로
 * 그 Worker 를 찾아 먼저 끈다 — 둘이 같이 돌면 6~8GB GPU 에서 메모리가 모자란다.
 */
@Component
@ConditionalOnProperty(name = "app.worker.autostart", havingValue = "true")
public class LocalWorkerLauncher implements DisposableBean {

    private static final Logger log = LoggerFactory.getLogger(LocalWorkerLauncher.class);
    private static final String PID_FILE = ".worker.pid";

    private final Environment env;
    private final WorkerProperties workers;
    private volatile Process process;

    public LocalWorkerLauncher(Environment env, WorkerProperties workers) {
        this.env = env;
        this.workers = workers;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        Optional<Path> dir = workerDirectory();
        if (dir.isEmpty()) {
            log.info("AI Worker 자동 실행 건너뜀: ai-worker 폴더를 찾지 못했습니다 (app.worker.autostart-dir)");
            return;
        }
        Optional<Path> python = venvPython(dir.get());
        if (python.isEmpty()) {
            log.info("AI Worker 자동 실행 건너뜀: {} 가 없습니다 (ai-worker/README.md 참고)", dir.get().resolve(".venv"));
            return;
        }
        Optional<Map.Entry<String, String>> credential = workers.parsed().entrySet().stream().findFirst();
        if (credential.isEmpty()) {
            log.info("AI Worker 자동 실행 건너뜀: WORKER_CREDENTIALS 가 비어 있습니다");
            return;
        }

        stopLeftover(dir.get());

        String hunyuanRepo = env.getProperty("HUNYUAN_REPO", "");
        String provider = env.getProperty("GENERATION_PROVIDER", hunyuanRepo.isBlank() ? "fake" : "hunyuan");
        ProcessBuilder builder = new ProcessBuilder(python.get().toString(), "-m", "seoulisland_worker")
                .directory(dir.get().toFile())
                .inheritIO();
        Map<String, String> childEnv = builder.environment();
        childEnv.put("BACKEND_URL", "http://localhost:" + env.getProperty("local.server.port", "8080"));
        childEnv.put("WORKER_ID", credential.get().getKey());
        childEnv.put("WORKER_SECRET", credential.get().getValue());
        childEnv.put("GENERATION_PROVIDER", provider);
        // requirements·로그의 한글을 Windows 기본 코드페이지(cp949)로 다루다 깨지지 않게
        childEnv.put("PYTHONUTF8", "1");
        passThrough(childEnv, "HUNYUAN_REPO", "LOW_VRAM", "MAX_FACES", "MAX_WIDTH_RATIO", "LOG_LEVEL");

        try {
            process = builder.start();
            Files.writeString(dir.get().resolve(PID_FILE), Long.toString(process.pid()));
            log.info("AI Worker 를 켰습니다: provider={} pid={}", provider, process.pid());
        } catch (IOException e) {
            log.warn("AI Worker 를 켜지 못했습니다: {}", e.getMessage());
        }
    }

    @Override
    public void destroy() {
        Process running = process;
        if (running == null) {
            return;
        }
        // Windows 의 venv python.exe 는 진짜 python 을 자식으로 띄우는 런처라 자식부터 끈다.
        running.descendants().forEach(ProcessHandle::destroy);
        running.destroy();
        try {
            if (!running.waitFor(5, TimeUnit.SECONDS)) {
                running.descendants().forEach(ProcessHandle::destroyForcibly);
                running.destroyForcibly();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        workerDirectory().ifPresent(dir -> dir.resolve(PID_FILE).toFile().delete());
        log.info("AI Worker 를 껐습니다");
    }

    private void passThrough(Map<String, String> childEnv, String... names) {
        for (String name : names) {
            String value = env.getProperty(name);
            if (value != null && !value.isBlank()) {
                childEnv.put(name, value);
            }
        }
    }

    /** IntelliJ 는 보통 프로젝트 루트, gradle bootRun 은 backend/ 에서 실행하므로 둘 다 본다. */
    private Optional<Path> workerDirectory() {
        String configured = env.getProperty("app.worker.autostart-dir", "");
        if (!configured.isBlank()) {
            Path path = Path.of(configured).toAbsolutePath().normalize();
            return Files.isDirectory(path) ? Optional.of(path) : Optional.empty();
        }
        for (String candidate : new String[] {"../ai-worker", "ai-worker"}) {
            Path path = Path.of(candidate).toAbsolutePath().normalize();
            if (Files.isDirectory(path.resolve("seoulisland_worker"))) {
                return Optional.of(path);
            }
        }
        return Optional.empty();
    }

    private static Optional<Path> venvPython(Path dir) {
        for (Path candidate : new Path[] {
                dir.resolve(".venv/Scripts/python.exe"), dir.resolve(".venv/bin/python")}) {
            if (Files.isExecutable(candidate)) {
                return Optional.of(candidate);
            }
        }
        return Optional.empty();
    }

    /** 지난번 백엔드가 강제 종료돼 남은 Worker 가 있으면 끈다. python 이 아닌 프로세스는 건드리지 않는다. */
    private static void stopLeftover(Path dir) {
        Path pidFile = dir.resolve(PID_FILE);
        if (!Files.exists(pidFile)) {
            return;
        }
        try {
            long pid = Long.parseLong(Files.readString(pidFile).trim());
            ProcessHandle.of(pid)
                    .filter(handle -> handle.info().command().map(c -> c.toLowerCase().contains("python")).orElse(false))
                    .ifPresent(handle -> {
                        handle.descendants().forEach(ProcessHandle::destroyForcibly);
                        handle.destroyForcibly();
                        log.info("지난번에 남은 AI Worker(pid={})를 껐습니다", pid);
                    });
        } catch (IOException | NumberFormatException e) {
            // 읽을 수 없는 PID 파일은 버리고 새로 쓴다
        }
    }
}
