package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.env.MockEnvironment;

import com.ssafy.seoulisland.config.WorkerProperties;
import com.ssafy.seoulisland.generation.worker.LocalWorkerPreflight.GpuProbe;
import com.ssafy.seoulisland.generation.worker.LocalWorkerPreflight.GpuResult;

/**
 * Worker 프로세스 수명: 시작 직후 종료하면 기동 실패, 나중에 종료해도 서버를 끈다, 정상 종료 때는 조용하다.
 *
 * <p>GPU 가 없는 CI 에서도 돌도록 Python Worker 대신 JDK 단일 파일 소스 실행({@code java X.java})으로 가짜 Worker 를 띄운다.
 */
@ExtendWith(OutputCaptureExtension.class)
class LocalWorkerLauncherTest {

    static final String SECRET = "launcher-test-secret-value";
    static final GpuProbe RTX = (python, dir) -> GpuResult.ok("NVIDIA GeForce RTX 4060");
    static final String JAVA = ProcessHandle.current().info().command().orElse("java");

    @TempDir
    Path root;
    Path workerDir;
    Path hunyuanRepo;
    MockEnvironment env;
    LocalWorkerLauncher launcher;

    @BeforeEach
    void setUp() throws IOException {
        workerDir = Files.createDirectories(root.resolve("ai-worker"));
        hunyuanRepo = Files.createDirectories(root.resolve("Hunyuan3D-2"));
        LocalWorkerPreflightTest.createVenvPython(workerDir);
        env = new MockEnvironment()
                .withProperty("app.worker.autostart-dir", workerDir.toString())
                .withProperty("GENERATION_PROVIDER", "hunyuan")
                .withProperty("HUNYUAN_REPO", hunyuanRepo.toString())
                .withProperty("app.worker.startup-grace", "2s");
    }

    @AfterEach
    void tearDown() {
        if (launcher != null) {
            launcher.destroy();
        }
    }

    LocalWorkerLauncher launcher(String program, AtomicInteger exits) throws IOException {
        Path source = root.resolve("FakeWorker.java");
        Files.writeString(source, program);
        WorkerProperties workers = new WorkerProperties("local-gpu:" + SECRET + ",other:other-secret", null, null);
        launcher = new LocalWorkerLauncher(env, workers, RTX,
                ready -> List.of(JAVA, source.toString()), exits::set);
        return launcher;
    }

    static String program(String body) {
        return "public class FakeWorker { public static void main(String[] a) throws Exception { " + body + " } }";
    }

    @Test
    void preflightFailureStopsStartupBeforeAnythingRuns(CapturedOutput output) throws IOException {
        env.setProperty("GENERATION_PROVIDER", "fake");
        var launcher = launcher(program("System.exit(0);"), new AtomicInteger(-1));

        var error = catchThrowableOfType(LocalWorkerStartupException.class, launcher::afterPropertiesSet);

        assertThat(error.description()).contains("GENERATION_PROVIDER");
        assertThat(output.getAll()).doesNotContain(SECRET);
    }

    @Test
    void workerThatExitsRightAwayFailsStartup() throws IOException {
        env.setProperty("app.worker.startup-grace", "60s");
        var launcher = launcher(program("System.exit(3);"), new AtomicInteger(-1));
        launcher.afterPropertiesSet();

        var error = catchThrowableOfType(LocalWorkerStartupException.class, launcher::start);

        assertThat(error.description()).contains("AI Worker 가 시작 직후 종료됐습니다").contains("종료 코드 3");
        assertThat(error.action()).contains("requirements-gpu.txt");
    }

    @Test
    void runningWorkerGetsOnlyItsOwnCredentialAndHunyuanSettings(CapturedOutput output) throws Exception {
        env.withProperty("HF_HOME", root.resolve("hf-cache").toString())
                .withProperty("HY3DGEN_MODELS", root.resolve("models").toString())
                .withProperty("U2NET_HOME", root.resolve("rembg").toString());
        Path dump = root.resolve("env.txt");
        var launcher = launcher(program(
                "var e = System.getenv(); java.nio.file.Files.writeString(java.nio.file.Path.of(\""
                        + dump.toString().replace("\\", "\\\\") + "\"), "
                        + "\"ID=\" + e.get(\"WORKER_ID\") + \"\\nSECRET=\" + e.get(\"WORKER_SECRET\")"
                        + " + \"\\nPROVIDER=\" + e.get(\"GENERATION_PROVIDER\") + \"\\nREPO=\" + e.get(\"HUNYUAN_REPO\")"
                        + " + \"\\nHF_HOME=\" + e.get(\"HF_HOME\") + \"\\nMODELS=\" + e.get(\"HY3DGEN_MODELS\")"
                        + " + \"\\nU2NET_HOME=\" + e.get(\"U2NET_HOME\")"
                        + " + \"\\nCREDENTIALS=\" + e.containsKey(\"WORKER_CREDENTIALS\"));"
                        + " Thread.sleep(60_000);"),
                new AtomicInteger(-1));
        launcher.afterPropertiesSet();

        launcher.start();
        waitFor(() -> Files.exists(dump) && Files.readString(dump).contains("CREDENTIALS="));

        assertThat(Files.readString(dump)).contains(
                "ID=local-gpu",
                "SECRET=" + SECRET,
                "PROVIDER=hunyuan",
                "REPO=" + hunyuanRepo.toAbsolutePath().normalize(),
                "HF_HOME=" + root.resolve("hf-cache"),
                "MODELS=" + root.resolve("models"),
                "U2NET_HOME=" + root.resolve("rembg"),
                "CREDENTIALS=false");
        assertThat(output.getAll())
                .contains("GPU=NVIDIA GeForce RTX 4060")
                .contains("provider=hunyuan")
                .containsPattern("pid=\\d+")
                .doesNotContain(SECRET)
                .doesNotContain("other-secret");
        assertThat(workerDir.resolve(".worker.pid")).exists();
    }

    @Test
    void workerDyingLaterShutsTheServerDown() throws Exception {
        env.setProperty("app.worker.startup-grace", "500ms");
        AtomicInteger exits = new AtomicInteger(-1);
        var launcher = launcher(program("Thread.sleep(3_000); System.exit(7);"), exits);
        launcher.afterPropertiesSet();

        launcher.start();

        waitFor(() -> exits.get() != -1);
        assertThat(exits).hasValue(7);
    }

    @Test
    void normalShutdownStopsTheWorkerQuietly() throws Exception {
        env.setProperty("app.worker.startup-grace", "500ms");
        AtomicInteger exits = new AtomicInteger(-1);
        var launcher = launcher(program("Thread.sleep(60_000);"), exits);
        launcher.afterPropertiesSet();
        launcher.start();

        launcher.destroy();
        this.launcher = null;

        TimeUnit.MILLISECONDS.sleep(500);
        assertThat(exits).hasValue(-1);
        assertThat(workerDir.resolve(".worker.pid")).doesNotExist();
    }

    interface Check {
        boolean done() throws Exception;
    }

    static void waitFor(Check check) throws Exception {
        long deadline = System.nanoTime() + Duration.ofSeconds(60).toNanos();
        while (!check.done()) {
            assertThat(System.nanoTime()).as("timed out").isLessThan(deadline);
            TimeUnit.MILLISECONDS.sleep(100);
        }
    }
}
