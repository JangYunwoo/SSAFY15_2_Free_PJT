package com.ssafy.seoulisland.generation.worker;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.TimeUnit;

import com.ssafy.seoulisland.generation.worker.LocalWorkerStartupException.Problem;

/**
 * local 프로필 서버가 뜨기 전에 AI Worker 를 이 PC 의 GPU 로 돌릴 수 있는지 확인한다.
 *
 * <p>하나라도 어긋나면 fake 로 바꾸거나 건너뛰지 않고 {@link LocalWorkerStartupException} 을 던진다. 문제를 한
 * 번에 고칠 수 있게 찾은 문제를 모두 모아서 알려 준다. GPU 확인({@code python -m seoulisland_worker.gpu_check})은
 * venv Python 이 있을 때만 돌린다.
 */
final class LocalWorkerPreflight {

    static final String REQUIRED_PROVIDER = "hunyuan";
    private static final String GPU_CHECK_COMMAND = "python -m seoulisland_worker.gpu_check";

    /** 확인할 설정. 값은 .env(또는 실제 환경 변수)에서 온 그대로다. */
    record Settings(
            Optional<Path> workerDirectory,
            String configuredDirectory,
            Map<String, String> credentials,
            String provider,
            String hunyuanRepo) {
    }

    /** 확인을 통과한 결과. secret 은 담지 않는다 — 실행할 때 WorkerProperties 에서 workerId 로 꺼낸다. */
    record Ready(Path workerDirectory, Path python, String workerId, Path hunyuanRepo, String gpuName) {
    }

    /** {@code gpu_check} 한 줄 결과. ok 가 아니면 code 가 실패 종류다. */
    record GpuResult(boolean ok, String code, String detail, String device) {

        static GpuResult ok(String device) {
            return new GpuResult(true, "", "", device);
        }

        static GpuResult fail(String code, String detail) {
            return new GpuResult(false, code, detail, "");
        }
    }

    @FunctionalInterface
    interface GpuProbe {
        GpuResult probe(Path python, Path workerDirectory);
    }

    private LocalWorkerPreflight() {
    }

    static Ready check(Settings settings, GpuProbe gpuProbe) {
        List<Problem> problems = new ArrayList<>();

        Path dir = settings.workerDirectory().orElse(null);
        Path python = null;
        if (dir == null) {
            problems.add(missingWorkerDirectory(settings.configuredDirectory()));
        } else {
            python = venvPython(dir).orElse(null);
            if (python == null) {
                problems.add(new Problem(
                        "AI Worker 가상환경 Python 이 없습니다: " + dir.resolve(".venv"),
                        "ai-worker 폴더에서 가상환경을 만들고 GPU 패키지를 설치하세요:\n"
                                + "cd ai-worker\n"
                                + "python -m venv .venv\n"
                                + ".venv\\Scripts\\activate      (macOS/Linux: source .venv/bin/activate)\n"
                                + "pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124\n"
                                + "pip install -r requirements-gpu.txt"));
            }
        }

        Map.Entry<String, String> credential = settings.credentials().entrySet().stream().findFirst().orElse(null);
        if (credential == null) {
            problems.add(new Problem(
                    "WORKER_CREDENTIALS 가 비어 있거나 형식이 틀렸습니다 (\"<workerId>:<secret>\" 형식이어야 합니다).",
                    "프로젝트 루트 .env 에 한 줄을 넣으세요 (secret 은 본인만 아는 아무 값):\n"
                            + "WORKER_CREDENTIALS=local-gpu:<본인이 정한 비밀값>"));
        }

        String provider = settings.provider() == null ? "" : settings.provider().trim();
        if (!REQUIRED_PROVIDER.equalsIgnoreCase(provider)) {
            String shown = provider.isEmpty() ? "설정되지 않음" : "'" + provider + "'";
            problems.add(new Problem(
                    "GENERATION_PROVIDER 가 hunyuan 이 아닙니다 (현재: " + shown + "). "
                            + "로컬 서버는 fake provider 로 대신 실행하지 않습니다.",
                    "프로젝트 루트 .env 에 GENERATION_PROVIDER=hunyuan 을 넣으세요 (fake 는 로컬 서버에서 쓸 수 없습니다)."));
        }

        Path repo = hunyuanRepo(settings.hunyuanRepo(), problems);

        String gpuName = null;
        if (python != null) {
            GpuResult gpu = gpuProbe.probe(python, dir);
            if (gpu.ok()) {
                gpuName = gpu.device();
            } else {
                problems.add(gpuProblem(gpu, python));
            }
        }

        if (!problems.isEmpty()) {
            throw new LocalWorkerStartupException(problems);
        }
        return new Ready(dir, python, credential.getKey(), repo, gpuName);
    }

    private static Problem missingWorkerDirectory(String configured) {
        if (configured != null && !configured.isBlank()) {
            return new Problem(
                    "app.worker.autostart-dir 로 지정한 ai-worker 폴더가 없습니다: " + configured,
                    "app.worker.autostart-dir 를 실제 ai-worker 폴더 경로로 고치거나 지우세요 (지우면 ../ai-worker, ./ai-worker 를 찾습니다).");
        }
        return new Problem(
                "ai-worker 폴더를 찾지 못했습니다 (현재 폴더 " + Path.of("").toAbsolutePath()
                        + " 기준 ../ai-worker, ./ai-worker 를 확인했습니다).",
                "프로젝트 루트나 backend/ 폴더에서 서버를 실행하세요 (IntelliJ 실행 구성의 Working directory 확인).\n"
                        + "다른 곳에 있다면 app.worker.autostart-dir 에 ai-worker 폴더 경로를 지정하세요.");
    }

    private static Path hunyuanRepo(String raw, List<Problem> problems) {
        String fix = "Hunyuan3D-2 를 받고 그 경로를 프로젝트 루트 .env 에 넣으세요:\n"
                + "git clone --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2.git C:/hunyuan/Hunyuan3D-2\n"
                + "HUNYUAN_REPO=C:/hunyuan/Hunyuan3D-2";
        if (raw == null || raw.isBlank()) {
            problems.add(new Problem("HUNYUAN_REPO 가 설정되지 않았습니다.", fix));
            return null;
        }
        try {
            Path path = Path.of(raw.trim()).toAbsolutePath().normalize();
            if (Files.isDirectory(path)) {
                return path;
            }
            problems.add(new Problem("HUNYUAN_REPO 폴더가 없습니다: " + path, fix));
        } catch (InvalidPathException e) {
            problems.add(new Problem("HUNYUAN_REPO 경로 형식이 잘못됐습니다: " + raw, fix));
        }
        return null;
    }

    private static Problem gpuProblem(GpuResult gpu, Path python) {
        String recheck = "\n고친 뒤 확인: cd ai-worker 후 " + venvCommand(python) + " -m seoulisland_worker.gpu_check";
        String detail = gpu.detail().isBlank() ? "" : " (" + gpu.detail() + ")";
        return switch (gpu.code()) {
            case "TORCH_MISSING" -> new Problem(
                    "ai-worker/.venv 에서 PyTorch 를 불러오지 못했습니다" + detail + ".",
                    "가상환경을 켜고 CUDA 빌드 PyTorch 를 설치하세요:\n"
                            + "pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124" + recheck);
            case "CPU_ONLY_TORCH" -> new Problem(
                    "ai-worker/.venv 의 PyTorch 가 CUDA 없이 빌드된 CPU 전용입니다" + detail + ".",
                    "CPU 전용 PyTorch 를 지우고 CUDA 빌드로 다시 설치하세요:\n"
                            + "pip uninstall -y torch torchvision\n"
                            + "pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124" + recheck);
            case "CUDA_UNAVAILABLE" -> new Problem(
                    "CUDA GPU 를 쓸 수 없습니다" + detail + ".",
                    "NVIDIA GPU 가 있는 PC 인지, 최신 NVIDIA 드라이버가 설치됐는지 nvidia-smi 로 확인하세요.\n"
                            + "드라이버가 PyTorch 의 CUDA 버전(cu124)보다 오래됐으면 드라이버를 업데이트하세요." + recheck);
            case "GPU_NAME_UNAVAILABLE" -> new Problem(
                    "CUDA GPU 이름을 확인하지 못했습니다" + detail + ".",
                    "nvidia-smi 로 GPU 가 정상 인식되는지 확인하고, 드라이버를 다시 설치한 뒤 PC 를 재시작하세요." + recheck);
            case "TIMEOUT" -> new Problem(
                    "GPU 확인이 제한 시간 안에 끝나지 않았습니다" + detail + ".",
                    "다른 프로그램이 GPU 를 붙잡고 있는지 nvidia-smi 로 확인하세요. PC 가 느리면 "
                            + "app.worker.gpu-check-timeout 을 늘리세요." + recheck);
            default -> new Problem(
                    "GPU 확인(" + GPU_CHECK_COMMAND + ")을 실행하지 못했습니다" + detail + ".",
                    "ai-worker/.venv 가 이 저장소의 ai-worker 로 만든 가상환경인지 확인하고, "
                            + "필요하면 .venv 를 지우고 다시 만드세요." + recheck);
        };
    }

    private static String venvCommand(Path python) {
        return python.toString().endsWith(".exe") ? ".venv\\Scripts\\python" : ".venv/bin/python";
    }

    static Optional<Path> venvPython(Path dir) {
        for (Path candidate : new Path[] {
                dir.resolve(".venv/Scripts/python.exe"), dir.resolve(".venv/bin/python")}) {
            if (Files.isExecutable(candidate)) {
                return Optional.of(candidate);
            }
        }
        return Optional.empty();
    }

    /** venv Python 으로 {@code gpu_check} 를 돌린다. Worker 비밀값은 넘기지 않는다. */
    static GpuProbe pythonProbe(Duration timeout) {
        return (python, workerDirectory) -> {
            Path output = null;
            try {
                output = Files.createTempFile("seoulisland-gpu-check", ".txt");
                ProcessBuilder builder = new ProcessBuilder(python.toString(), "-m", "seoulisland_worker.gpu_check")
                        .directory(workerDirectory.toFile())
                        .redirectErrorStream(true)
                        .redirectOutput(output.toFile());
                builder.environment().put("PYTHONUTF8", "1");
                builder.environment().remove("WORKER_CREDENTIALS");
                builder.environment().remove("WORKER_SECRET");
                Process process = builder.start();
                if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) {
                    process.descendants().forEach(ProcessHandle::destroyForcibly);
                    process.destroyForcibly();
                    return GpuResult.fail("TIMEOUT", timeout.toSeconds() + "초 초과");
                }
                return parse(Files.readString(output, StandardCharsets.UTF_8), process.exitValue());
            } catch (IOException e) {
                return GpuResult.fail("PROBE_FAILED", e.getMessage());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return GpuResult.fail("PROBE_FAILED", "중단됨");
            } finally {
                if (output != null) {
                    output.toFile().delete();
                }
            }
        };
    }

    static GpuResult parse(String output, int exitCode) {
        List<String> lines = output.lines().toList();
        for (String line : lines.reversed()) {
            String[] parts = line.strip().split("\t");
            if (parts[0].equals("GPU_OK") && parts.length >= 2 && !parts[1].isBlank()) {
                return GpuResult.ok(parts[1].strip());
            }
            if (parts[0].equals("GPU_FAIL") && parts.length >= 2) {
                return GpuResult.fail(parts[1].strip(), parts.length >= 3 ? parts[2].strip() : "");
            }
        }
        String tail = String.join(" ", lines.subList(Math.max(0, lines.size() - 3), lines.size())).strip();
        if (tail.length() > 300) {
            tail = tail.substring(tail.length() - 300);
        }
        return GpuResult.fail("PROBE_FAILED", "종료 코드 " + exitCode + (tail.isEmpty() ? "" : ": " + tail));
    }
}
