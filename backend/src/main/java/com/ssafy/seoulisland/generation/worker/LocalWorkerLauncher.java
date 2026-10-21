package com.ssafy.seoulisland.generation.worker;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.function.IntConsumer;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.convert.DurationStyle;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.event.EventListener;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.config.WorkerProperties;

/**
 * 로컬 개발(알파테스트)용: 백엔드가 뜨면 AI Worker(ai-worker/)를 이 PC 의 GPU 로 자식 프로세스로 띄우고, 백엔드가
 * 꺼질 때 같이 끈다.
 *
 * <p>Worker 는 원래 백엔드와 따로 도는 클라이언트다(운영에서는 GPU 서버에서 따로 띄운다). 알파테스트에서는 팀원이
 * 로컬 서버를 켜면 차량 3D 생성이 반드시 그 팀원의 NVIDIA GPU 에서 돌아야 한다. 그래서 local 프로필에서는 이
 * 실행이 필수다 ({@code app.worker.autostart}). test 프로필은 끄고, prod 는 아예 설정하지 않아 이 빈이 없다.
 *
 * <p>Worker 를 띄울 수 없으면 fake 로 대신하거나 건너뛰지 않고 서버 기동을 멈춘다.
 * <ol>
 *   <li>빈 초기화 때(웹 서버가 열리기 전) {@link LocalWorkerPreflight} 로 폴더·venv·자격 증명·provider·
 *       HUNYUAN_REPO·CUDA GPU 를 확인한다.</li>
 *   <li>서버가 준비되면 Worker 를 띄우고 {@code app.worker.startup-grace} 동안 지켜본다. 그 사이에 끝나면 기동 실패다.</li>
 *   <li>그 뒤에라도 Worker 가 스스로 끝나면 GPU 없이 서버만 도는 상태가 되므로 서버도 끈다.</li>
 * </ol>
 *
 * <p>강제 종료로 백엔드가 Worker 를 못 끄고 죽으면 Worker 가 GPU 를 쥔 채 남는다. 다음 기동 때 PID 파일로
 * 그 Worker 를 찾아 먼저 끈다 — 둘이 같이 돌면 6~8GB GPU 에서 메모리가 모자란다.
 *
 * <p>Worker secret 은 자식 프로세스 환경 변수로만 넘기고 로그에는 workerId 만 남긴다.
 */
@Component
@ConditionalOnProperty(name = "app.worker.autostart", havingValue = "true")
public class LocalWorkerLauncher implements InitializingBean, DisposableBean {

    private static final Logger log = LoggerFactory.getLogger(LocalWorkerLauncher.class);
    private static final String PID_FILE = ".worker.pid";

    private final Environment env;
    private final WorkerProperties workers;
    private final LocalWorkerPreflight.GpuProbe gpuProbe;
    private final Function<LocalWorkerPreflight.Ready, List<String>> command;
    private final IntConsumer onUnexpectedExit;
    private volatile LocalWorkerPreflight.Ready ready;
    private volatile Process process;
    private volatile boolean stopping;

    @Autowired
    public LocalWorkerLauncher(Environment env, WorkerProperties workers, ConfigurableApplicationContext context) {
        this(env, workers,
                LocalWorkerPreflight.pythonProbe(duration(env, "app.worker.gpu-check-timeout", Duration.ofMinutes(3))),
                ready -> List.of(ready.python().toString(), "-m", "seoulisland_worker"),
                exitCode -> new Thread(() -> System.exit(SpringApplication.exit(context, () -> 1)),
                        "local-worker-exit").start());
    }

    LocalWorkerLauncher(Environment env, WorkerProperties workers, LocalWorkerPreflight.GpuProbe gpuProbe,
            Function<LocalWorkerPreflight.Ready, List<String>> command, IntConsumer onUnexpectedExit) {
        this.env = env;
        this.workers = workers;
        this.gpuProbe = gpuProbe;
        this.command = command;
        this.onUnexpectedExit = onUnexpectedExit;
    }

    /** 웹 서버가 열리기 전에 확인한다. 실패하면 컨텍스트가 뜨지 않는다. */
    @Override
    public void afterPropertiesSet() {
        log.info("AI Worker(로컬 GPU) 사전 점검 중… (PyTorch 를 불러오느라 몇 초 걸릴 수 있습니다)");
        ready = LocalWorkerPreflight.check(new LocalWorkerPreflight.Settings(
                workerDirectory(),
                env.getProperty("app.worker.autostart-dir", ""),
                workers.parsed(),
                env.getProperty("GENERATION_PROVIDER", ""),
                env.getProperty("HUNYUAN_REPO", "")), gpuProbe);
        log.info("AI Worker 사전 점검 통과: GPU={} provider={} HUNYUAN_REPO={}",
                ready.gpuName(), LocalWorkerPreflight.REQUIRED_PROVIDER, ready.hunyuanRepo());
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        LocalWorkerPreflight.Ready ready = this.ready;
        stopLeftover(ready.workerDirectory());

        ProcessBuilder builder = new ProcessBuilder(command.apply(ready))
                .directory(ready.workerDirectory().toFile())
                .inheritIO();
        Map<String, String> childEnv = builder.environment();
        // Worker 는 자기 credential 하나만 안다. 전체 목록은 넘기지 않는다.
        childEnv.remove("WORKER_CREDENTIALS");
        childEnv.put("BACKEND_URL", "http://localhost:" + env.getProperty("local.server.port", "8080"));
        childEnv.put("WORKER_ID", ready.workerId());
        childEnv.put("WORKER_SECRET", workers.parsed().get(ready.workerId()));
        childEnv.put("GENERATION_PROVIDER", LocalWorkerPreflight.REQUIRED_PROVIDER);
        childEnv.put("HUNYUAN_REPO", ready.hunyuanRepo().toString());
        // requirements·로그의 한글을 Windows 기본 코드페이지(cp949)로 다루다 깨지지 않게
        childEnv.put("PYTHONUTF8", "1");
        passThrough(childEnv, "LOW_VRAM", "MAX_FACES", "MAX_WIDTH_RATIO", "LOG_LEVEL",
                "HF_HOME", "HY3DGEN_MODELS", "U2NET_HOME");

        Process started;
        try {
            started = builder.start();
        } catch (IOException e) {
            throw new LocalWorkerStartupException(
                    "로컬 서버를 시작할 수 없습니다: AI Worker 프로세스를 실행하지 못했습니다 (" + e.getMessage() + ").",
                    "해결 방법: " + ready.python() + " 가 실행되는지 확인하고, 안 되면 ai-worker/.venv 를 지우고 다시 만드세요.");
        }
        process = started;
        writePidFile(ready.workerDirectory(), started.pid());

        Duration grace = duration(env, "app.worker.startup-grace", Duration.ofSeconds(15));
        if (exitsWithin(started, grace)) {
            throw new LocalWorkerStartupException(
                    "로컬 서버를 시작할 수 없습니다: AI Worker 가 시작 직후 종료됐습니다 (종료 코드 "
                            + started.exitValue() + ", pid " + started.pid() + ").",
                    "해결 방법: 바로 위에 찍힌 Worker 로그(seoulisland_worker …)의 ERROR 줄에서 원인을 확인하세요.\n"
                            + "  - hy3dgen/diffusers 등을 못 찾으면: ai-worker 가상환경에서 pip install -r requirements-gpu.txt\n"
                            + "  - GPU 메모리가 부족하면: GPU 를 쓰는 다른 프로그램을 끄고 .env 에 LOW_VRAM=true\n"
                            + "  - configuration error 면: .env 의 WORKER_CREDENTIALS · HUNYUAN_REPO 값 확인");
        }

        started.onExit().thenAccept(this::exitedUnexpectedly);
        log.info("AI Worker 실행 중: GPU={} provider={} pid={} workerId={}",
                ready.gpuName(), LocalWorkerPreflight.REQUIRED_PROVIDER, started.pid(), ready.workerId());
    }

    private void exitedUnexpectedly(Process exited) {
        if (stopping) {
            return;
        }
        log.error("AI Worker(pid={})가 종료 코드 {} 로 멈췄습니다. 로컬 GPU 없이 서버만 돌 수 없으므로 서버를 끕니다. "
                + "위의 Worker 로그에서 원인을 확인한 뒤 서버를 다시 켜세요.", exited.pid(), exited.exitValue());
        onUnexpectedExit.accept(exited.exitValue());
    }

    @Override
    public void destroy() {
        stopping = true;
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
        Optional.ofNullable(ready).ifPresent(r -> r.workerDirectory().resolve(PID_FILE).toFile().delete());
        log.info("AI Worker 를 껐습니다");
    }

    private static boolean exitsWithin(Process process, Duration grace) {
        try {
            return process.waitFor(grace.toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return !process.isAlive();
        }
    }

    private void passThrough(Map<String, String> childEnv, String... names) {
        for (String name : names) {
            String value = env.getProperty(name);
            if (value != null && !value.isBlank()) {
                childEnv.put(name, value);
            }
        }
    }

    private static Duration duration(Environment env, String name, Duration fallback) {
        String value = env.getProperty(name, "");
        return value.isBlank() ? fallback : DurationStyle.detectAndParse(value);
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

    private static void writePidFile(Path dir, long pid) {
        try {
            Files.writeString(dir.resolve(PID_FILE), Long.toString(pid));
        } catch (IOException e) {
            log.warn("Worker PID 파일을 쓰지 못했습니다 (다음 기동 때 남은 Worker 를 못 찾을 수 있음): {}", e.getMessage());
        }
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
