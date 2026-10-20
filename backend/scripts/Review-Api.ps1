# 단계별 API 검토용 도우미. 같은 PowerShell에서 `. .\scripts\Review-Api.ps1`로 불러옵니다.
param([string]$BaseUrl = 'http://localhost:8080')

Add-Type -AssemblyName System.Net.Http
$script:ReviewBaseUrl = $BaseUrl.TrimEnd('/')
$script:ReviewHandler = New-Object System.Net.Http.HttpClientHandler
$script:ReviewHandler.CookieContainer = New-Object System.Net.CookieContainer
$script:ReviewClient = New-Object System.Net.Http.HttpClient($script:ReviewHandler)
$script:ReviewClient.Timeout = [TimeSpan]::FromSeconds(20)
$script:ReviewCsrfToken = $null
$script:ReviewCsrfHeader = 'X-CSRF-TOKEN'

function Invoke-ReviewApi {
    param(
        [Parameter(Mandatory=$true)][ValidateSet('GET','POST')][string]$Method,
        [Parameter(Mandatory=$true)][string]$Path,
        $Body = $null,
        [string]$Key = '',
        [int]$Expected = 200
    )
    $request = New-Object System.Net.Http.HttpRequestMessage
    $request.Method = New-Object System.Net.Http.HttpMethod($Method)
    $request.RequestUri = [Uri]("$script:ReviewBaseUrl/api/v1$Path")
    if ($script:ReviewCsrfToken) {
        [void]$request.Headers.TryAddWithoutValidation($script:ReviewCsrfHeader, $script:ReviewCsrfToken)
    }
    if ($Key) { [void]$request.Headers.TryAddWithoutValidation('Idempotency-Key', $Key) }
    if ($null -ne $Body) {
        $request.Content = New-Object System.Net.Http.StringContent(
            ($Body | ConvertTo-Json -Depth 10 -Compress), [Text.Encoding]::UTF8, 'application/json')
    }
    $response = $null
    try {
        $response = $script:ReviewClient.SendAsync($request).GetAwaiter().GetResult()
        $content = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $status = [int]$response.StatusCode
        if ($status -ne $Expected) {
            throw "$Method $Path : expected $Expected, got $status : $content"
        }
        Write-Host "HTTP $status (expected $Expected) $Method $Path" -ForegroundColor Green
        if ($content) { return ($content | ConvertFrom-Json) }
    } finally {
        if ($response) { $response.Dispose() }
        $request.Dispose()
    }
}

function Update-ReviewCsrf {
    $csrf = Invoke-ReviewApi -Method GET -Path '/auth/csrf'
    $script:ReviewCsrfHeader = $csrf.headerName
    $script:ReviewCsrfToken = $csrf.token
    Write-Host '현재 로그인 세션의 CSRF 토큰을 준비했습니다.'
}

Write-Host '검토 도우미 준비 완료. 로그인 쿠키는 이 PowerShell 안에서 유지됩니다.'
