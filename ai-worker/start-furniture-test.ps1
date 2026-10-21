$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$pythonPath = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $pythonPath)) {
    throw '먼저 ai-worker 폴더에서 python -m venv .venv 를 실행하세요.'
}
if (-not $env:HUNYUAN_REPO) {
    $env:HUNYUAN_REPO = Join-Path $PSScriptRoot '.thirdparty\Hunyuan3D-2'
}
$env:HF_HOME = Join-Path $PSScriptRoot '.model-cache\huggingface'
$env:HY3DGEN_MODELS = Join-Path $PSScriptRoot '.model-cache\models'
$env:U2NET_HOME = Join-Path $PSScriptRoot '.model-cache\rembg'
& $pythonPath -X utf8 -m seoulisland_worker.furniture_test
