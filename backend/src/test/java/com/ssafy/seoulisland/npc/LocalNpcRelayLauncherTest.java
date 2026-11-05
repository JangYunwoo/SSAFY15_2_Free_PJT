package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.env.MockEnvironment;

/**
 * 로컬 서버가 릴레이를 같이 띄우고 끄는지. Python 대신 JDK 단일 파일 소스 실행({@code java X.java})으로 가짜 릴레이를 띄운다.
 * 릴레이는 선택 기능이라 못 뜨거나 멈춰도 서버를 끄지 않는다.
 */
@ExtendWith(OutputCaptureExtension.class)
class LocalNpcRelayLauncherTest {

    static final String JAVA = ProcessHandle.current().info().command().orElse("java");

    @TempDir
    Path root;
    Path relayDir;
    MockEnvironment env;
    LocalNpcRelayLauncher launcher;

    @BeforeEach
    void setUp() throws IOException {
        relayDir = Files.createDirectories(root.resolve("npc-relay"));
        Files.writeString(relayDir.resolve("relay.py"), "# 가짜");
        env = new MockEnvironment()
                .withProperty("app.npc.relay-dir", relayDir.toString())
                .withProperty("NPC_RELAY_SERVER", "https://game.example.com")
                .withProperty("WORKER_CREDENTIALS", "local-gpu:relay-test-secret, other:other-secret")
                .withProperty("app.npc-voice.url", "http://127.0.0.1:8790");
    }

    @AfterEach
    void tearDown() {
        if (launcher != null) {
            launcher.destroy();
        }
    }

    LocalNpcRelayLauncher launcher(String body) throws IOException {
        Path source = root.resolve("FakeRelay.java");
        Files.writeString(source, "public class FakeRelay { public static void main(String[] a) throws Exception { " + body + " } }");
        launcher = new LocalNpcRelayLauncher(env, script -> List.of(JAVA, source.toString()));
        return launcher;
    }

    static void await(java.util.function.BooleanSupplier done) throws InterruptedException {
        Instant until = Instant.now().plus(Duration.ofSeconds(20));
        while (!done.getAsBoolean() && Instant.now().isBefore(until)) {
            Thread.sleep(100);
        }
    }

    @Test
    void startsRelayWithServerAndOnlyItsOwnCredential() throws Exception {
        Path seen = root.resolve("seen.txt");
        launcher("var seen = java.nio.file.Path.of(\"" + seen.toString().replace("\\", "\\\\") + "\"); "
                + "var pending = seen.resolveSibling(\"seen.tmp\"); "
                + "java.nio.file.Files.writeString(pending, "
                + "System.getenv(\"NPC_RELAY_SERVER\") + \"|\" + System.getenv(\"WORKER_CREDENTIALS\") + \"|\" + System.getenv(\"NPC_RELAY_VOICE\")); "
                + "java.nio.file.Files.move(pending, seen, java.nio.file.StandardCopyOption.ATOMIC_MOVE); "
                + "Thread.sleep(60000);").start();

        await(() -> Files.exists(seen));
        assertThat(Files.readString(seen)).isEqualTo("https://game.example.com|local-gpu:relay-test-secret|http://127.0.0.1:8790");
        assertThat(relayDir.resolve(".relay.pid")).exists();

        launcher.destroy();
        assertThat(relayDir.resolve(".relay.pid")).doesNotExist();
    }

    @Test
    void doesNothingWithoutServerAddress(CapturedOutput output) throws Exception {
        env.setProperty("NPC_RELAY_SERVER", " ");
        Path seen = root.resolve("seen.txt");
        launcher("java.nio.file.Files.writeString(java.nio.file.Path.of(\"" + seen.toString().replace("\\", "\\\\") + "\"), \"ran\");").start();

        Thread.sleep(1500);
        assertThat(seen).doesNotExist();
        assertThat(output).contains("NPC_RELAY_SERVER 가 없어 켜지 않습니다");
    }

    @Test
    void relayStoppingOnItsOwnOnlyWarns(CapturedOutput output) throws Exception {
        launcher("System.exit(1);").start();

        await(() -> output.toString().contains("종료 코드 1 로 멈췄습니다"));
        assertThat(output).contains("로컬 서버는 그대로 돌고").doesNotContain("relay-test-secret");
    }

    @Test
    void cannotLaunchOnlyWarns(CapturedOutput output) throws Exception {
        launcher = new LocalNpcRelayLauncher(env, script -> List.of(root.resolve("no-such-python").toString()));
        launcher.start();

        assertThat(output).contains("NPC 릴레이를 실행하지 못했습니다");
    }
}
