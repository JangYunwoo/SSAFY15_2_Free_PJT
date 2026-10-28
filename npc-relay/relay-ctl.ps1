# NPC 릴레이 운영 (NPC 운영 베타 5단계). setup-laptop.ps1 로 설치한 PC 에서 쓴다.
#
#   powershell -ExecutionPolicy Bypass -File relay-ctl.ps1 status      # 릴레이 · Ollama · 모델 · GPU · 중복 실행 한눈에
#   powershell -ExecutionPolicy Bypass -File relay-ctl.ps1 start       # 창 없이 켜기 (로그는 아래 파일)
#   powershell -ExecutionPolicy Bypass -File relay-ctl.ps1 stop        # 끄기 (다시 켜기 루프까지)
#   powershell -ExecutionPolicy Bypass -File relay-ctl.ps1 restart
#   powershell -ExecutionPolicy Bypass -File relay-ctl.ps1 logs        # 마지막 60줄 (대사 · 녹음 내용은 원래 안 남김)
#   powershell -ExecutionPolicy Bypass -File relay-ctl.ps1 model       # 올라간 모델 · 받은 모델 · 대화 모델 미리 올리기
#   powershell -ExecutionPolicy Bypass -File relay-ctl.ps1 gpu         # GPU 메모리 · 사용률
#   powershell -ExecutionPolicy Bypass -File relay-ctl.ps1 autostart   # 로그온하면 자동으로 켜기 (작업 스케줄러). 지우기: autostart -Remove
#
# 한 PC 에 릴레이는 하나만 뜬다 (relay.py 가 127.0.0.1:8792 를 잡는다). 비밀값(.seoulisland-relay.env)은 읽지도 출력하지도 않는다.
param(
    [Parameter(Position = 0)][ValidateSet("status", "start", "stop", "restart", "logs", "model", "gpu", "autostart")][string]$Command = "status",
    [switch]$Remove,
    [int]$LockPort = 8792,
    [string]$OllamaUrl = "http://127.0.0.1:11434"
)
$ErrorActionPreference = "Continue"
$StartPs1 = Join-Path $env:USERPROFILE "start-npc-relay.ps1"
$LogDir = Join-Path $env:LOCALAPPDATA "seoulisland-relay"
$Log = Join-Path $LogDir "relay.log"
$TaskName = "SeoulIsland NPC Relay"

function Ok($m) { Write-Host "  OK  $m" -ForegroundColor Green }
function Warn($m) { Write-Host "  !!  $m" -ForegroundColor Yellow }

# relay.py 를 돌리는 python · 그걸 다시 켜는 start-npc-relay.ps1 루프
function Relay-Processes {
    Get-CimInstance Win32_Process -Filter "Name='python.exe' OR Name='py.exe' OR Name='python3.11.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match "relay\.py" }
}
function Loop-Processes {
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match "start-npc-relay\.ps1" }
}
function Lock-Holder {
    $c = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $LockPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { $c.OwningProcess } else { $null }
}
function Ollama-Get($path) {
    try { Invoke-RestMethod "$OllamaUrl$path" -TimeoutSec 3 } catch { $null }
}
function Chat-Model {
    # setup-laptop.ps1 이 저장한 NPC_RELAY_MODEL 줄만 읽는다 (비밀값 줄은 안 봄)
    $envFile = Join-Path $env:USERPROFILE ".seoulisland-relay.env"
    if (Test-Path $envFile) {
        $line = Get-Content $envFile | Where-Object { $_ -like "NPC_RELAY_MODEL=*" } | Select-Object -First 1
        if ($line) { return $line.Split("=", 2)[1] }
    }
    "hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M"
}

function Show-Status {
    Write-Host "== NPC 릴레이 상태 ==" -ForegroundColor Cyan
    $holder = Lock-Holder
    $relays = @(Relay-Processes)
    $loops = @(Loop-Processes)
    if ($holder) { Ok "릴레이 켜짐 (pid $holder, 127.0.0.1:$LockPort)" }
    elseif ($relays.Count -gt 0) { Warn "릴레이 켜짐 — 잠금 없는 예전 relay.py (pid $($relays.ProcessId -join ', ')). 새 relay.py 로 다시 켜면 중복이 막혀요" }
    else { Warn "릴레이 꺼짐" }
    if ($relays.Count -gt 1) { Warn "relay.py 가 $($relays.Count)개 — 하나만 일하고 나머지는 곧 끝나요 (잠금 포트)" }
    if ($loops.Count -gt 1) { Warn "다시 켜기 창이 $($loops.Count)개 — 'relay-ctl stop' 뒤 'start' 로 하나만" }
    $ver = Ollama-Get "/api/version"
    if ($ver) { Ok "Ollama $($ver.version)" } else { Warn "Ollama 꺼짐 → 대화는 게임 서버가 노트로 대신해요" }
    $ps = Ollama-Get "/api/ps"
    $model = Chat-Model
    if ($ps -and ($ps.models | Where-Object { $_.name -eq $model })) { Ok "대화 모델 올라감: $model" }
    elseif ($ver) { Warn "대화 모델이 아직 안 올라감 ($model) → 'relay-ctl model' 로 미리 올리기" }
    Show-Gpu
    if (Test-Path $Log) { Write-Host "  로그: $Log (마지막 줄)"; Get-Content $Log -Tail 3 | ForEach-Object { Write-Host "    $_" } }
}

function Show-Gpu {
    if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
        nvidia-smi --query-gpu=name,memory.used,memory.total,utilization.gpu --format=csv,noheader | ForEach-Object { Ok "GPU $_" }
    } else { Warn "nvidia-smi 없음" }
}

function Start-Relay {
    if (Lock-Holder -or @(Relay-Processes).Count -gt 0) { Ok "이미 켜져 있어요 (relay-ctl status)"; return }
    if (-not (Test-Path $StartPs1)) { Warn "$StartPs1 가 없어요. setup-laptop.ps1 을 먼저 돌리세요"; exit 1 }
    New-Item -ItemType Directory -Force $LogDir | Out-Null
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -Command `"& '$StartPs1' *>> '$Log'`""
    for ($i = 0; $i -lt 20 -and -not (Lock-Holder); $i++) { Start-Sleep -Milliseconds 500 }
    if (Lock-Holder) { Ok "켜짐 (로그: $Log)" } else { Warn "10초 안에 안 켜졌어요 → 'relay-ctl logs'" }
}

function Stop-Relay {
    # 다시 켜기 루프를 먼저 끈다 (안 그러면 10초 뒤 다시 켬)
    @(Loop-Processes) + @(Relay-Processes) | ForEach-Object {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        Ok "끔 pid $($_.ProcessId)"
    }
    if (-not (Lock-Holder)) { Ok "릴레이 꺼짐" } else { Warn "포트를 잡은 프로세스가 남아 있어요 (pid $(Lock-Holder))" }
}

switch ($Command) {
    "status" { Show-Status }
    "start" { Start-Relay }
    "stop" { Stop-Relay }
    "restart" { Stop-Relay; Start-Sleep 2; Start-Relay }
    "logs" { if (Test-Path $Log) { Get-Content $Log -Tail 60 } else { Warn "로그가 아직 없어요 ($Log)" } }
    "gpu" { Show-Gpu }
    "model" {
        $ps = Ollama-Get "/api/ps"; $tags = Ollama-Get "/api/tags"
        if (-not $tags) { Warn "Ollama 꺼짐"; exit 1 }
        Write-Host "받은 모델:"; $tags.models | ForEach-Object { Write-Host "  $($_.name)" }
        Write-Host "올라간 모델:"; $ps.models | ForEach-Object { Write-Host "  $($_.name)  VRAM $([int]($_.size_vram / 1MB))MB" }
        $model = Chat-Model
        Write-Host "대화 모델 미리 올리는 중: $model"
        try {
            Invoke-RestMethod "$OllamaUrl/api/generate" -Method Post -ContentType "application/json" -TimeoutSec 180 `
                -Body (@{ model = $model; keep_alive = "24h"; prompt = "" } | ConvertTo-Json) | Out-Null
            Ok "올라감 (24시간 유지)"
        } catch { Warn "못 올림: $($_.Exception.Message)" }
    }
    "autostart" {
        if ($Remove) {
            Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
            Ok "자동 시작 지움"
        } else {
            $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" start"
            $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
            Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Description "동글스울 NPC 릴레이 (relay-ctl.ps1)" -Force | Out-Null
            Ok "로그온하면 자동으로 켜요 ($TaskName). 지우기: relay-ctl autostart -Remove"
        }
    }
}
