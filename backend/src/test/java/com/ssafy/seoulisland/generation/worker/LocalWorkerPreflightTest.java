package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.diagnostics.FailureAnalysis;

import com.ssafy.seoulisland.generation.worker.LocalWorkerPreflight.GpuProbe;
import com.ssafy.seoulisland.generation.worker.LocalWorkerPreflight.GpuResult;
import com.ssafy.seoulisland.generation.worker.LocalWorkerPreflight.Ready;
import com.ssafy.seoulisland.generation.worker.LocalWorkerPreflight.Settings;

/** local 서버 기동 전 GPU Worker 점검: 하나라도 어긋나면 fake 로 대신하지 않고 기동을 멈춘다. */
class LocalWorkerPreflightTest {

    static final String SECRET = "very-secret-worker-value";
    static final GpuProbe RTX = (python, dir) -> GpuResult.ok("NVIDIA GeForce RTX 4060");

    @TempDir
    Path root;
    Path workerDir;
    Path hunyuanRepo;

    @BeforeEach
    void setUp() throws IOException {
        workerDir = Files.createDirectories(root.resolve("ai-worker"));
        hunyuanRepo = Files.createDirectories(root.resolve("Hunyuan3D-2"));
        createVenvPython(workerDir);
    }

    static void createVenvPython(Path workerDir) throws IOException {
        for (String relative : new String[] {".venv/Scripts/python.exe", ".venv/bin/python"}) {
            Path python = workerDir.resolve(relative);
            Files.createDirectories(python.getParent());
            Files.writeString(python, "");
            python.toFile().setExecutable(true);
        }
    }

    Settings settings() {
        return new Settings(Optional.of(workerDir), "", Map.of("local-gpu", SECRET), "hunyuan", hunyuanRepo.toString());
    }

    LocalWorkerStartupException failure(Settings settings, GpuProbe probe) {
        return catchThrowableOfType(LocalWorkerStartupException.class, () -> LocalWorkerPreflight.check(settings, probe));
    }

    @Test
    void readyEnvironmentPassesWithGpuName() {
        Ready ready = LocalWorkerPreflight.check(settings(), RTX);

        assertThat(ready.gpuName()).isEqualTo("NVIDIA GeForce RTX 4060");
        assertThat(ready.workerId()).isEqualTo("local-gpu");
        assertThat(ready.workerDirectory()).isEqualTo(workerDir);
        assertThat(ready.hunyuanRepo()).isEqualTo(hunyuanRepo.toAbsolutePath().normalize());
        assertThat(ready.toString()).doesNotContain(SECRET);
    }

    @Test
    void missingWorkerDirectoryFails() {
        var settings = new Settings(Optional.empty(), "", Map.of("local-gpu", SECRET), "hunyuan", hunyuanRepo.toString());

        assertThat(failure(settings, RTX).description()).contains("ai-worker 폴더를 찾지 못했습니다");

        var configured = new Settings(Optional.empty(), "D:/nowhere/ai-worker", Map.of("local-gpu", SECRET), "hunyuan",
                hunyuanRepo.toString());
        assertThat(failure(configured, RTX).description()).contains("D:/nowhere/ai-worker");
    }

    @Test
    void missingVenvPythonFailsWithoutRunningGpuCheck() throws IOException {
        Path bare = Files.createDirectories(root.resolve("bare-worker"));
        AtomicInteger probes = new AtomicInteger();
        var settings = new Settings(Optional.of(bare), "", Map.of("local-gpu", SECRET), "hunyuan", hunyuanRepo.toString());

        var error = failure(settings, (python, dir) -> {
            probes.incrementAndGet();
            return GpuResult.ok("x");
        });

        assertThat(error.description()).contains("가상환경 Python 이 없습니다").contains(".venv");
        assertThat(error.action()).contains("python -m venv .venv").contains("requirements-gpu.txt");
        assertThat(probes).hasValue(0);
    }

    @Test
    void missingWorkerCredentialsFails() {
        var settings = new Settings(Optional.of(workerDir), "", Map.of(), "hunyuan", hunyuanRepo.toString());

        var error = failure(settings, RTX);

        assertThat(error.description()).contains("WORKER_CREDENTIALS");
        assertThat(error.action()).contains("WORKER_CREDENTIALS=local-gpu:");
    }

    @Test
    void fakeOrMissingProviderFails() {
        for (String provider : new String[] {"fake", "", "  ", "FAKE"}) {
            var settings = new Settings(Optional.of(workerDir), "", Map.of("local-gpu", SECRET), provider,
                    hunyuanRepo.toString());

            var error = failure(settings, RTX);

            assertThat(error).as("provider=%s", provider).isNotNull();
            assertThat(error.description()).contains("GENERATION_PROVIDER 가 hunyuan 이 아닙니다");
            assertThat(error.action()).contains("GENERATION_PROVIDER=hunyuan");
        }
        var uppercase = new Settings(Optional.of(workerDir), "", Map.of("local-gpu", SECRET), "Hunyuan",
                hunyuanRepo.toString());
        assertThat(LocalWorkerPreflight.check(uppercase, RTX).gpuName()).isNotBlank();
    }

    @Test
    void missingOrNonexistentHunyuanRepoFails() {
        var unset = new Settings(Optional.of(workerDir), "", Map.of("local-gpu", SECRET), "hunyuan", "");
        var unsetError = failure(unset, RTX);
        assertThat(unsetError.description()).contains("HUNYUAN_REPO 가 설정되지 않았습니다");
        assertThat(unsetError.action()).contains("git clone").contains("HUNYUAN_REPO=");

        Path missing = root.resolve("no-such-hunyuan");
        var nonexistent = new Settings(Optional.of(workerDir), "", Map.of("local-gpu", SECRET), "hunyuan",
                missing.toString());
        assertThat(failure(nonexistent, RTX).description())
                .contains("HUNYUAN_REPO 폴더가 없습니다")
                .contains(missing.toAbsolutePath().normalize().toString());
    }

    @Test
    void noCudaGpuFails() {
        var error = failure(settings(), (python, dir) -> GpuResult.fail("CUDA_UNAVAILABLE",
                "torch.cuda.is_available() == False (torch 2.5.1, CUDA 12.4)"));

        assertThat(error.description()).contains("CUDA GPU 를 쓸 수 없습니다").contains("is_available()");
        assertThat(error.action()).contains("nvidia-smi").contains("seoulisland_worker.gpu_check");
    }

    @Test
    void everyGpuFailureCodeHasAFix() {
        for (String code : new String[] {"TORCH_MISSING", "CPU_ONLY_TORCH", "GPU_NAME_UNAVAILABLE", "TIMEOUT", "PROBE_FAILED"}) {
            var error = failure(settings(), (python, dir) -> GpuResult.fail(code, "detail"));

            assertThat(error).as(code).isNotNull();
            assertThat(error.action()).as(code).contains("seoulisland_worker.gpu_check");
        }
        assertThat(failure(settings(), (python, dir) -> GpuResult.fail("CPU_ONLY_TORCH", "")).action())
                .contains("download.pytorch.org/whl/cu124");
    }

    @Test
    void reportsEveryProblemAtOnceAndNeverTheSecret() {
        var settings = new Settings(Optional.of(workerDir), "", Map.of("local-gpu", SECRET), "fake", "");

        var error = failure(settings, (python, dir) -> GpuResult.fail("CUDA_UNAVAILABLE", ""));

        assertThat(error.description()).contains("[1]").contains("[2]").contains("[3]")
                .contains("GENERATION_PROVIDER").contains("HUNYUAN_REPO").contains("CUDA");
        assertThat(error.getMessage()).doesNotContain(SECRET);
        assertThat(error.getMessage()).contains("README.md");
    }

    @Test
    void parsesGpuCheckOutput() {
        assertThat(LocalWorkerPreflight.parse("warning: noise\nGPU_OK\tNVIDIA GeForce RTX 4060\t2.5.1+cu124\t12.4\n", 0))
                .isEqualTo(GpuResult.ok("NVIDIA GeForce RTX 4060"));
        assertThat(LocalWorkerPreflight.parse("GPU_FAIL\tCUDA_UNAVAILABLE\tis_available() == False\r\n", 5))
                .isEqualTo(GpuResult.fail("CUDA_UNAVAILABLE", "is_available() == False"));

        GpuResult garbage = LocalWorkerPreflight.parse("Traceback\nModuleNotFoundError: seoulisland_worker\n", 1);
        assertThat(garbage.ok()).isFalse();
        assertThat(garbage.code()).isEqualTo("PROBE_FAILED");
        assertThat(garbage.detail()).contains("종료 코드 1").contains("ModuleNotFoundError");

        assertThat(LocalWorkerPreflight.parse("GPU_OK\t\n", 0).ok()).isFalse();
    }

    @Test
    void failureAnalyzerShowsProblemAndFix() {
        var error = failure(new Settings(Optional.of(workerDir), "", Map.of(), "hunyuan", hunyuanRepo.toString()), RTX);

        FailureAnalysis analysis = new LocalWorkerFailureAnalyzer().analyze(new RuntimeException(error));

        assertThat(analysis).isNotNull();
        assertThat(analysis.getDescription()).contains("로컬 서버를 시작할 수 없습니다").contains("WORKER_CREDENTIALS");
        assertThat(analysis.getAction()).startsWith("해결 방법:");
    }

    @Test
    void nonexistentPythonMakesTheRealProbeFailInsteadOfHanging() {
        GpuResult result = LocalWorkerPreflight.pythonProbe(java.time.Duration.ofSeconds(10))
                .probe(root.resolve("missing/python"), workerDir);

        assertThat(result.ok()).isFalse();
        assertThat(result.code()).isEqualTo("PROBE_FAILED");
        assertThatThrownBy(() -> LocalWorkerPreflight.check(settings(), (python, dir) -> result))
                .isInstanceOf(LocalWorkerStartupException.class);
    }
}
