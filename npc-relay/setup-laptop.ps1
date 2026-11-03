# NPC 릴레이 노트북 설치: 이 노트북을 EC2 게임의 NPC 대답 · 목소리 담당 PC 로 붙인다.
#
#   powershell -ExecutionPolicy Bypass -File setup-laptop.ps1 -Name laptop-1             # 설치 + 속도 측정 + 실행 파일 생성
#   powershell -ExecutionPolicy Bypass -File setup-laptop.ps1 -BenchOnly                 # 속도만 재 보기 (아무것도 안 바꿈)
#
# 하는 일: 그래픽카드 확인 → 프로그램 확인(git · Python 3.11 · Ollama · Docker) → 모델 받기(kanana 면 kanana.Modelfile 로 다시 만듦) → 대답 속도 측정
#          → 저장소 받기/최신화 → 이 노트북 전용 자격 증명 만들기 → 바탕화면에 "NPC 릴레이 켜기" 만들기
# 자격 증명은 저장소 밖(%USERPROFILE%\.seoulisland-relay.env)에 둔다. 저장소 .env(로컬 개발용)는 건드리지 않는다.
# 마지막에 EC2 WORKER_CREDENTIALS 에 넣을 값을 한 번 보여 준다. EC2 에 넣고 백엔드를 재시작해야 연결된다.
param(
    [string]$Name = "",
    [string]$Server = "https://k15b206.p.ssafy.io",
    [string]$RepoDir = "C:\S15P31B206",
    [string]$RepoUrl = "https://lab.ssafy.com/s15-final/S15P31B206.git",
    # 노트북(6GB) 기본은 Q3_K_M: KV 캐시 q8_0 + flash attention 이면 GPU 100% · 대답 느린 10% 1.7초, 품질 기준 통과 (docs/ops/npc-quant-2026-10-25.md).
    # 8GB 이상(데스크탑)은 서버 기본 판 그대로: -Model hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M
    [string]$Model = "hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q3_K_M",
    [switch]$BenchOnly,
    [switch]$SkipVoice
)
$ErrorActionPreference = "Stop"
$OllamaUrl = "http://127.0.0.1:11434"
# kanana 를 확인한 Ollama 버전 (README "Ollama 버전"). 다르면 경고만 — 업데이트 뒤 형식 오류가 나면 이 스크립트를 다시 돌린다
$OllamaChecked = "0.40.6"
$EnvFile = Join-Path $env:USERPROFILE ".seoulisland-relay.env"

function Step($msg) { Write-Host ""; Write-Host "== $msg ==" -ForegroundColor Cyan }
function Ok($msg) { Write-Host "  OK  $msg" -ForegroundColor Green }
function Warn($msg) { Write-Host "  !!  $msg" -ForegroundColor Yellow }
function Fail($msg) { Write-Host "  XX  $msg" -ForegroundColor Red; exit 1 }
function Has($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

function Find-Ollama {
    if (Has "ollama") { return (Get-Command ollama).Source }
    $p = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
    if (Test-Path $p) { return $p }
    return $null
}

function Ollama-Up {
    try { Invoke-RestMethod "$OllamaUrl/api/version" -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

if (-not $BenchOnly -and $Name -notmatch '^[a-z0-9][a-z0-9-]{1,30}$') {
    Fail "-Name 에 이 노트북 이름을 영문 소문자로 주세요 (예: -Name laptop-1). EC2 에서 이 이름으로 구분해요."
}

# ---------------------------------------------------------------- 1. 그래픽카드
Step "1/7 그래픽카드"
if (-not (Has "nvidia-smi")) { Fail "NVIDIA 그래픽카드(드라이버)가 없어요. 이 노트북은 NPC 담당으로 못 써요." }
$gpu = (nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits | Select-Object -First 1).Split(",")
$gpuName = $gpu[0].Trim()
$vramGb = [math]::Round([int]$gpu[1].Trim() / 1024, 1)
Ok "$gpuName ($vramGb GB)"
if ($vramGb -lt 7.5) {
    Warn "그래픽카드 메모리가 8GB 보다 작아요. 작은 판($($Model.Split(':')[-1])) + KV 캐시 q8_0 · flash attention 으로 GPU 에 다 올려요."
    if (-not $BenchOnly) {
        # Ollama 서버 설정 (사용자 환경 변수): 작업 표시줄 Ollama · 켜기 파일 모두 이걸 읽는다. 이미 켜진 Ollama 는 껐다 켜야 적용
        [Environment]::SetEnvironmentVariable("OLLAMA_FLASH_ATTENTION", "1", "User")
        [Environment]::SetEnvironmentVariable("OLLAMA_KV_CACHE_TYPE", "q8_0", "User")
        $env:OLLAMA_FLASH_ATTENTION = "1"; $env:OLLAMA_KV_CACHE_TYPE = "q8_0"
        Warn "OLLAMA_FLASH_ATTENTION=1 · OLLAMA_KV_CACHE_TYPE=q8_0 저장. Ollama 가 이미 켜져 있었다면 작업 표시줄에서 끄고 다시 켜 주세요 ('ollama ps' 가 100% GPU)."
    }
}

# ---------------------------------------------------------------- 2. 프로그램
Step "2/7 필요한 프로그램"
$ollama = Find-Ollama
if (-not $ollama) {
    if (Has "winget") {
        Warn "Ollama 가 없어 설치해요..."
        winget install --id Ollama.Ollama -e --accept-source-agreements --accept-package-agreements | Out-Host
        $ollama = Find-Ollama
    }
    if (-not $ollama) { Fail "Ollama 를 설치해 주세요: https://ollama.com/download 그다음 이 스크립트를 다시 실행" }
}
Ok "Ollama"
if (-not $BenchOnly) {
    if (-not (Has "git")) { Fail "git 이 없어요: winget install --id Git.Git -e  설치 후 PowerShell 을 새로 열고 다시 실행" }
    Ok "git"
    $py = $null
    if (Has "py") { try { py -3.11 -c "pass" 2>$null; if ($LASTEXITCODE -eq 0) { $py = "py -3.11" } } catch {} }
    if (-not $py) {
        if (Has "winget") {
            Warn "Python 3.11 이 없어 설치해요..."
            winget install --id Python.Python.3.11 -e --accept-source-agreements --accept-package-agreements | Out-Host
            if (Has "py") { $py = "py -3.11" }
        }
        if (-not $py) { Fail "Python 3.11 을 설치해 주세요 (winget install --id Python.Python.3.11 -e). 설치 후 PowerShell 을 새로 열고 다시 실행" }
    }
    Ok "Python 3.11"
    $docker = (Has "docker") -and -not $SkipVoice
    if ($docker) {
        docker info 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) { Warn "Docker Desktop 이 꺼져 있어요. 켜 두면 목소리(npc-voice)도 이 노트북이 맡아요."; $docker = $false }
        else { Ok "Docker (목소리 담당 가능)" }
    } elseif (-not $SkipVoice) {
        Warn "Docker 가 없어 목소리(🎤 · NPC 목소리)는 맡지 않아요. 대답만 해요. (원하면 Docker Desktop 설치 후 다시 실행)"
    }
}

# ---------------------------------------------------------------- 3. 모델
Step "3/7 Ollama 와 모델 ($Model)"
if (-not (Ollama-Up)) {
    Start-Process -WindowStyle Hidden $ollama -ArgumentList "serve"
    for ($i = 0; $i -lt 30 -and -not (Ollama-Up); $i++) { Start-Sleep 1 }
    if (-not (Ollama-Up)) { Fail "Ollama 가 켜지지 않아요. 작업 표시줄 오른쪽 아래 Ollama 아이콘을 눌러 켠 뒤 다시 실행" }
}
Ok "Ollama 켜짐"
$ollamaVersion = try { (Invoke-RestMethod "$OllamaUrl/api/version" -TimeoutSec 2).version } catch { "" }
if ($ollamaVersion -eq $OllamaChecked) { Ok "Ollama $ollamaVersion (확인한 버전)" }
else { Warn "Ollama $ollamaVersion — 확인한 버전은 $OllamaChecked 예요. 대답이 '형식 오류(peg-native format)'로 실패하면 이 스크립트를 다시 돌려 주세요" }
& $ollama pull $Model
if ($LASTEXITCODE -ne 0) { Fail "모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 실행" }
# kanana(HF GGUF)는 GGUF 안의 jinja 템플릿 그대로면 Ollama 0.40 에서 JSON 대답이 깨진다 → Llama 3 표준 틀 · 멈춤 토큰으로 같은 이름에 다시 만든다
if ($Model -like "*kanana*") {
    $modelfile = Join-Path $PSScriptRoot "kanana.Modelfile"
    if ($BenchOnly) { Warn "속도만 재는 중이라 kanana 를 다시 만들지 않아요 (형식 오류가 나면 -BenchOnly 없이 실행)" }
    elseif (-not (Test-Path $modelfile)) { Fail "kanana.Modelfile 이 없어요: $modelfile" }
    else {
        # 받은 판(-Model)에 같은 틀을 씌운다: Modelfile 의 FROM 만 그 판으로 바꾼 임시 파일
        $tmpModelfile = Join-Path $env:TEMP "kanana-$($Model.Split(':')[-1]).Modelfile"
        (Get-Content $modelfile -Encoding UTF8) -replace '^FROM .*', "FROM $Model" | Set-Content -Encoding UTF8 $tmpModelfile
        & $ollama create $Model -f $tmpModelfile
        Remove-Item $tmpModelfile -ErrorAction SilentlyContinue
        if ($LASTEXITCODE -ne 0) { Fail "kanana 를 다시 만들지 못했어요 (ollama create). Ollama 를 다시 켠 뒤 다시 실행" }
        Ok "kanana 템플릿 고침 (kanana.Modelfile)"
    }
}
Ok "$Model 준비"

# ---------------------------------------------------------------- 4. 속도 측정 (실제 NPC 요청과 같은 설정)
Step "4/7 대답 속도 측정 (처음엔 모델을 그래픽카드에 올리느라 1분쯤 걸려요)"
$schema = @{
    type = "object"
    properties = [ordered]@{
        emotion = @{ type = "string"; enum = @("happy", "neutral", "sad", "surprised") }
        action = @{ type = "string"; enum = @("none", "wave", "nod") }
        place = @{ type = "string"; enum = @("", "cafe", "park") }
        speech = @{ type = "string" }
        memory = @{ type = "string" }
    }
    required = @("emotion", "action", "place", "speech", "memory")
}
$persona = "너는 동글서울의 카페 사장 몽실이야. 친절하고 말이 짧아. 손님에게 반말로 다정하게 대답해. " * 40
function Ask($q) {
    $body = @{
        model = $Model; stream = $false; think = $false; keep_alive = "24h"; format = $schema
        options = @{ temperature = 0.7; top_p = 0.8; top_k = 20; num_predict = 200; num_ctx = 4096 }
        messages = @(@{ role = "system"; content = $persona }, @{ role = "user"; content = $q })
    } | ConvertTo-Json -Depth 8
    $t = Measure-Command {
        Invoke-RestMethod -Method Post "$OllamaUrl/api/chat" -TimeoutSec 300 `
            -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($body)) | Out-Null
    }
    return [math]::Round($t.TotalSeconds, 2)
}
Write-Host ("  첫 대답(모델 올리기): {0}초" -f (Ask "안녕"))
$times = @()
foreach ($q in @("오늘 뭐 추천해?", "근처에 공원 있어?", "레이스는 어디서 해?")) {
    $s = Ask $q; $times += $s; Write-Host ("  대답: {0}초" -f $s)
}
$avg = [math]::Round(($times | Measure-Object -Average).Average, 2)
$proc = (& $ollama ps | Select-String $Model | Out-String).Trim()
Write-Host "  평균 $avg 초  ($proc)"
if ($avg -le 2.5) { $verdict = "fast"; Ok "빠름 → 데스크탑과 함께 손님을 나눠 받아요" }
elseif ($avg -le 4.5) { $verdict = "ok"; Warn "보통 → 보조로 붙여요 (NPC_RELAY_BACKUP). 빠른 PC 가 바쁠 때만 받아요" }
else { $verdict = "slow"; Warn "느림 → 보조로 붙여요 (NPC_RELAY_BACKUP). 빠른 PC 가 다 바쁘거나 꺼졌을 때만 받아요" }

if ($BenchOnly) {
    & $ollama stop $Model | Out-Null
    Write-Host ""; Write-Host "측정만 했어요. 모델은 그래픽카드에서 내렸어요." -ForegroundColor Cyan
    exit 0
}

# ---------------------------------------------------------------- 5. 저장소
Step "5/7 저장소 ($RepoDir)"
if (-not (Test-Path (Join-Path $RepoDir ".git"))) {
    git clone $RepoUrl $RepoDir
    if ($LASTEXITCODE -ne 0) { Fail "저장소를 받지 못했어요. GitLab 로그인(아이디/토큰)을 확인하고 다시 실행" }
} else {
    git -C $RepoDir pull --ff-only
    if ($LASTEXITCODE -ne 0) { Warn "최신 코드로 못 바꿨어요 (작업 중인 변경이 있거나 다른 브랜치). 지금 코드로 계속해요." }
}
$relay = Join-Path $RepoDir "npc-relay\relay.py"
if (-not (Test-Path $relay)) { Fail "npc-relay\relay.py 가 없어요. main 브랜치 최신 코드인지 확인해 주세요 (git -C $RepoDir checkout main; git -C $RepoDir pull)" }
Ok "relay.py 있음"

# ---------------------------------------------------------------- 6. 자격 증명 (이 노트북 전용)
Step "6/7 이 노트북 자격 증명 ($Name)"
$newSecret = $false
$secret = $null
if (Test-Path $EnvFile) {
    $line = Get-Content $EnvFile | Where-Object { $_ -like "WORKER_CREDENTIALS=$Name`:*" } | Select-Object -First 1
    if ($line) { $secret = $line.Split(":", 2)[1]; Ok "이미 만들어 둔 값을 그대로 써요 ($EnvFile)" }
}
if (-not $secret) {
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = -join ($bytes | ForEach-Object { $_.ToString("x2") })
    $newSecret = $true
}
@(
    "NPC_RELAY_SERVER=$Server"
    "WORKER_CREDENTIALS=$Name`:$secret"
    "NPC_RELAY_NAME=$Name"
    "NPC_RELAY_MODEL=$Model"
    "NPC_RELAY_SLOTS=4"
    "NPC_RELAY_BACKUP=" + $(if ($verdict -eq "fast") { "false" } else { "true" })
) | Set-Content -Encoding ASCII $EnvFile
icacls $EnvFile /inheritance:r /grant:r "$(whoami):F" | Out-Null
Ok "저장: $EnvFile (이 계정만 읽을 수 있음)"

# ---------------------------------------------------------------- 7. 켜기 파일
Step "7/7 '켜기' 파일 만들기"
$startPs1 = Join-Path $env:USERPROFILE "start-npc-relay.ps1"
$voiceBlock = if ($docker) {
@"
Write-Host "목소리(npc-voice) 켜는 중... (처음엔 이미지 빌드로 10분 넘게 걸릴 수 있어요)"
docker compose -f "$RepoDir\compose.yml" --profile npc up -d npc-voice
"@
} else { 'Write-Host "목소리(npc-voice)는 이 노트북이 맡지 않아요 (Docker 없음)."' }
@"
# NPC 릴레이 켜기 ($Name). setup-laptop.ps1 이 만든 파일. 창을 닫으면 릴레이도 꺼져요.
`$ErrorActionPreference = "Continue"
try { Invoke-RestMethod "$OllamaUrl/api/version" -TimeoutSec 2 | Out-Null } catch {
    Write-Host "Ollama 켜는 중..."
    Start-Process -WindowStyle Hidden "$ollama" -ArgumentList "serve"; Start-Sleep 5
}
$voiceBlock
Get-Content "$EnvFile" | ForEach-Object { `$k, `$v = `$_.Split("=", 2); Set-Item "env:`$k" `$v }
Write-Host "NPC 릴레이 시작 ($Name → $Server). 이 창을 열어 두세요." -ForegroundColor Green
Set-Location "$RepoDir"
while (`$true) {
    $py "$relay"
    Write-Host "릴레이가 꺼졌어요. 10초 뒤 다시 켜요 (그만하려면 이 창을 닫으세요)" -ForegroundColor Yellow
    Start-Sleep 10
}
"@ | Set-Content -Encoding UTF8 $startPs1
$lnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "NPC 릴레이 켜기.lnk"
$sh = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$sh.TargetPath = "powershell.exe"
$sh.Arguments = "-NoExit -ExecutionPolicy Bypass -File `"$startPs1`""
$sh.WorkingDirectory = $RepoDir
$sh.Save()
Ok "바탕화면에 'NPC 릴레이 켜기' 를 만들었어요"

# ---------------------------------------------------------------- 마무리
Write-Host ""
Write-Host "=============================================================" -ForegroundColor Cyan
Write-Host " 설치 끝: $Name  /  $gpuName  /  평균 $avg 초 ($verdict)" -ForegroundColor Cyan
Write-Host "=============================================================" -ForegroundColor Cyan
if ($newSecret) {
    Write-Host ""
    Write-Host "남은 일: EC2 에 이 노트북을 등록하세요 (한 번만)." -ForegroundColor Yellow
    Write-Host "  1) pem 키가 있는 PC 에서 EC2 접속 후 아래 명령을 붙여넣기"
    $ec2Cmd = 'read -s -p "secret: " S; echo; sudo sed -i "s|^WORKER_CREDENTIALS=.*|&,' + $Name + ':$S|" /srv/s15p31b206/backend/.env.runtime; unset S; sudo grep "^WORKER_CREDENTIALS=" /srv/s15p31b206/backend/.env.runtime | cut -d= -f2- | tr "," "\n" | awk -F: "{print \$1, length(\$2)}"'
    Write-Host "     $ec2Cmd"
    Write-Host "  2) secret: 이 뜨면 아래 값을 붙여넣기 (48자)"
    Write-Host "     $secret" -ForegroundColor White
    Write-Host '  3) 백엔드 재시작: sudo /usr/local/bin/seoulisland-activate.sh "$(cat /srv/releases/CURRENT)"'
    Write-Host "  이 값은 $EnvFile 에도 저장돼 있어요. 메신저 · 메일로 보내지 마세요."
} else {
    Write-Host "EC2 등록은 이미 한 노트북이면 따로 할 일 없어요."
}
Write-Host ""
Write-Host "켜기: 바탕화면 'NPC 릴레이 켜기' 더블클릭 → 'NPC 릴레이 시작' 이 보이면 연결된 거예요." -ForegroundColor Green
