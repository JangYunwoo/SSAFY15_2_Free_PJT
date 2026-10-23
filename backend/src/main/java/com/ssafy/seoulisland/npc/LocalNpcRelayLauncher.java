package com.ssafy.seoulisland.npc;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * 로컬 개발용: 백엔드가 뜨면 {@code npc-relay/relay.py} 를 자식 프로세스로 띄워, 배포 서버(EC2)의 NPC 질문도
 * 이 PC 의 Ollama · npc-voice 로 대답하게 한다. 백엔드가 꺼지면 같이 끈다.
 *
 * <p>AI Worker 와 달리 선택 기능이다. {@code NPC_RELAY_SERVER}(.env) 가 비어 있으면 띄우지 않고, 릴레이가 못 뜨거나
 * 도중에 멈춰도(자격 증명 401 등) 경고만 남기고 로컬 서버는 그대로 돈다 — 배포 NPC 만 고정 대사로 돌아간다.
 *
 * <p>강제 종료로 남은 릴레이는 다음 기동 때 PID 파일로 찾아 끈다 (둘이 같이 돌아도 망가지진 않지만 GPU 를 나눠 쓴다).
 * worker secret 은 자식 프로세스 환경 변수로만 넘기고 로그에 남기지 않는다.
 */
@Component
@ConditionalOnProperty(name = "app.npc.relay-autostart", havingValue = "true")
class LocalNpcRelayLauncher implements DisposableBean {

    private static final Logger log = LoggerFactory.getLogger(LocalNpcRelayLauncher.class);
    private static final String PID_FILE = ".relay.pid";

    private final Environment env;
    private final Function<Path, List<String>> command;
    private volatile Process process;
    private volatile Path relayDir;
    private volatile boolean stopping;

    @Autowired
    LocalNpcRelayLauncher(Environment env) {
        this(env, script -> {
            List<String> cmd = new ArrayList<>(python(env));
            cmd.addAll(List.of("-u", script.toString()));
            return cmd;
        });
    }

    LocalNpcRelayLauncher(Environment env, Function<Path, List<String>> command) {
        this.env = env;
        this.command = command;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        String server = env.getProperty("NPC_RELAY_SERVER", "").trim();
        if (server.isEmpty()) {
            log.info("NPC 릴레이: .env 에 NPC_RELAY_SERVER 가 없어 켜지 않습니다 (배포 서버 NPC 를 이 PC 로 대답하려면 넣으세요)");
            return;
        }
        Optional<Path> script = relayScript();
        if (script.isEmpty()) {
            log.warn("NPC 릴레이: npc-relay/relay.py 를 찾지 못해 켜지 않습니다 (프로젝트 루트나 backend/ 에서 실행하세요)");
            return;
        }
        relayDir = script.get().getParent();
        stopLeftover(relayDir);

        ProcessBuilder builder = new ProcessBuilder(command.apply(script.get()))
                .directory(relayDir.toFile())
                .inheritIO();
        Map<String, String> childEnv = builder.environment();
        childEnv.put("NPC_RELAY_SERVER", server);
        childEnv.put("NPC_RELAY_VOICE", env.getProperty("app.npc-voice.url", "http://127.0.0.1:8790"));
        childEnv.put("NPC_RELAY_OLLAMA", env.getProperty("app.npc.ollama-url", "http://127.0.0.1:11434"));
        String credentials = env.getProperty("WORKER_CREDENTIALS", "");
        if (!credentials.isBlank()) {
            childEnv.put("WORKER_CREDENTIALS", credentials.split(",")[0].trim()); // 릴레이는 자기 것 하나만 안다
        }
        // 로그의 한글을 Windows 기본 코드페이지(cp949)로 다루다 깨지지 않게
        childEnv.put("PYTHONUTF8", "1");

        Process started;
        try {
            started = builder.start();
        } catch (IOException e) {
            log.warn("NPC 릴레이를 실행하지 못했습니다 ({}). 배포 서버 NPC 는 고정 대사로 대답합니다. "
                    + "Python 이 다른 곳에 있으면 .env 에 NPC_RELAY_PYTHON 을 넣으세요", e.getMessage());
            return;
        }
        process = started;
        writePidFile(relayDir, started.pid());
        started.onExit().thenAccept(this::exited);
        log.info("NPC 릴레이 실행 중: 배포 서버={} pid={}", server, started.pid());
    }

    private void exited(Process exited) {
        if (stopping) {
            return;
        }
        log.warn("NPC 릴레이(pid={})가 종료 코드 {} 로 멈췄습니다. 로컬 서버는 그대로 돌고, 배포 서버 NPC 만 고정 대사로 대답합니다. "
                + "위의 npc-relay 로그를 확인하세요 (자격 증명이 틀렸으면 EC2 의 WORKER_CREDENTIALS 에 이 PC 값이 있어야 함)",
                exited.pid(), exited.exitValue());
    }

    @Override
    public void destroy() {
        stopping = true;
        Process running = process;
        if (running == null) {
            return;
        }
        // Windows 의 py 런처는 진짜 python 을 자식으로 띄우므로 자식부터 끈다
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
        Optional.ofNullable(relayDir).ifPresent(dir -> dir.resolve(PID_FILE).toFile().delete());
        log.info("NPC 릴레이를 껐습니다");
    }

    /** NPC_RELAY_PYTHON 이 있으면 그것, 없으면 Windows 는 py 런처, 나머지는 python3 (릴레이는 표준 라이브러리만 씀) */
    private static List<String> python(Environment env) {
        String configured = env.getProperty("NPC_RELAY_PYTHON", "").trim();
        if (!configured.isEmpty()) {
            return Arrays.asList(configured.split("\\s+"));
        }
        return System.getProperty("os.name", "").toLowerCase().contains("win") ? List.of("py", "-3") : List.of("python3");
    }

    /** IntelliJ 는 보통 프로젝트 루트, gradle bootRun 은 backend/ 에서 실행하므로 둘 다 본다 */
    private Optional<Path> relayScript() {
        String configured = env.getProperty("app.npc.relay-dir", "");
        List<String> candidates = configured.isBlank() ? List.of("../npc-relay", "npc-relay") : List.of(configured);
        return candidates.stream()
                .map(c -> Path.of(c).toAbsolutePath().normalize().resolve("relay.py"))
                .filter(Files::isRegularFile)
                .findFirst();
    }

    private static void writePidFile(Path dir, long pid) {
        try {
            Files.writeString(dir.resolve(PID_FILE), Long.toString(pid));
        } catch (IOException e) {
            log.warn("NPC 릴레이 PID 파일을 쓰지 못했습니다 (다음 기동 때 남은 릴레이를 못 찾을 수 있음): {}", e.getMessage());
        }
    }

    /** 지난번 백엔드가 강제 종료돼 남은 릴레이가 있으면 끈다. python 이 아닌 프로세스는 건드리지 않는다 */
    private static void stopLeftover(Path dir) {
        Path pidFile = dir.resolve(PID_FILE);
        if (!Files.exists(pidFile)) {
            return;
        }
        try {
            long pid = Long.parseLong(Files.readString(pidFile).trim());
            ProcessHandle.of(pid)
                    .filter(handle -> handle.info().command().map(c -> c.toLowerCase().matches(".*(python|py)(\\.exe)?$")).orElse(false))
                    .ifPresent(handle -> {
                        handle.descendants().forEach(ProcessHandle::destroyForcibly);
                        handle.destroyForcibly();
                        log.info("지난번에 남은 NPC 릴레이(pid={})를 껐습니다", pid);
                    });
        } catch (IOException | NumberFormatException e) {
            // 읽을 수 없는 PID 파일은 버리고 새로 쓴다
        }
    }
}
