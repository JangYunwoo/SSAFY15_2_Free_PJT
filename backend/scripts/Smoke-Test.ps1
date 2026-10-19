param([string]$BaseUrl='http://localhost:8080', [switch]$VerifySaved)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Net.Http
$backendRoot=Split-Path $PSScriptRoot -Parent
$statePath=Join-Path $backendRoot '.runtime/smoke-state.json'
$handler=New-Object System.Net.Http.HttpClientHandler
$handler.CookieContainer=New-Object System.Net.CookieContainer
$client=New-Object System.Net.Http.HttpClient($handler)
$client.Timeout=[TimeSpan]::FromSeconds(20)
$script:csrfToken=$null

function Api([string]$Method,[string]$Path,[int]$Expected=200,$Body=$null,[string]$Key='') {
    $request=New-Object System.Net.Http.HttpRequestMessage
    $request.Method=New-Object System.Net.Http.HttpMethod($Method)
    $request.RequestUri=[Uri]("$BaseUrl/api/v1$Path")
    if ($script:csrfToken) { [void]$request.Headers.TryAddWithoutValidation('X-CSRF-TOKEN',$script:csrfToken) }
    if ($Key) { [void]$request.Headers.TryAddWithoutValidation('Idempotency-Key',$Key) }
    if ($null -ne $Body) {
        $request.Content=New-Object System.Net.Http.StringContent(($Body | ConvertTo-Json -Depth 10 -Compress),[Text.Encoding]::UTF8,'application/json')
    }
    $response=$client.SendAsync($request).GetAwaiter().GetResult()
    $content=$response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if ([int]$response.StatusCode -ne $Expected) { throw "$Method $Path : expected $Expected, got $([int]$response.StatusCode) : $content" }
    if ($content) { return ($content | ConvertFrom-Json) }
}
function Csrf { $script:csrfToken=(Api GET '/auth/csrf').token }
function Assert-Equal($Actual,$Expected,[string]$Label) {
    if ($Actual -ne $Expected) { throw "$Label : expected $Expected, got $Actual" }
    Write-Host "PASS: $Label"
}
function Verify-State($State) {
    $me=Api GET '/me'
    Assert-Equal $me.player.id $State.playerId 'Persisted session and player'
    $wallet=Api GET '/me/wallet'
    Assert-Equal $wallet.coinBalance 100 'Coin balance remains 100'
    Assert-Equal @($wallet.recentTransactions).Count 1 'Exactly one reward ledger entry'
    $inventory=Api GET '/me/inventory'
    Assert-Equal $inventory.items[0].quantity 0 'Ten fruit consumed'
    $run=Api GET "/me/quest-runs/$($State.runId)"
    Assert-Equal $run.status 'CLAIMED' 'Quest remains claimed'
    Csrf
    $replay=Api POST "/quest-runs/$($State.runId)/claim" 201 $null 'smoke-claim'
    Assert-Equal $replay.operationId $State.operationId 'Same key replays original reward after restart'
    $null=Api POST "/quest-runs/$($State.runId)/claim" 409 $null ([guid]::NewGuid().ToString())
    Write-Host 'PASS: Different key cannot reward the completed quest again'
}
try {
    if ($VerifySaved) {
        if (!(Test-Path -LiteralPath $statePath)) { throw 'Run Smoke-Test.ps1 once before -VerifySaved.' }
        $state=Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
        $handler.CookieContainer.SetCookies([Uri]$BaseUrl,$state.cookie)
        Verify-State $state
        Write-Host 'PASS: Saved data and JDBC session survived reconnect/restart.'
        return
    }
    $null=Api GET '/me' 401
    Csrf
    $loginId='smoke_'+[guid]::NewGuid().ToString('N').Substring(0,12)
    $password=[guid]::NewGuid().ToString('N')
    $null=Api POST '/auth/signup' 201 @{loginId=$loginId;password=$password;nickname=$loginId}
    $me=Api POST '/auth/login' 200 @{loginId=$loginId;password=$password}
    Csrf
    Write-Host 'PASS: Signup and session login'
    $run=Api POST '/quests/FRUIT_DELIVERY_001/accept' 201 $null 'smoke-accept'
    $spawns=@(Api GET '/collectibles')
    for ($i=0; $i -lt 9; $i++) {
        Start-Sleep -Milliseconds 350
        $null=Api POST "/collectibles/$($spawns[$i].id)/collect" 200 @{questRunId=$run.questRunId} "smoke-collect-$i"
    }
    $null=Api POST "/quest-runs/$($run.questRunId)/claim" 422 $null 'smoke-claim'
    Write-Host 'PASS: Nine fruit cannot claim a reward'
    Start-Sleep -Milliseconds 350
    $null=Api POST "/collectibles/$($spawns[9].id)/collect" 200 @{questRunId=$run.questRunId} 'smoke-collect-9'
    $claim=Api POST "/quest-runs/$($run.questRunId)/claim" 201 $null 'smoke-claim'
    Assert-Equal $claim.grantedCoins 100 'Server grants 100 coins'
    $null=Api POST '/auth/logout' 204
    $null=Api GET '/me' 401
    Csrf
    $null=Api POST '/auth/login' 200 @{loginId=$loginId;password=$password}
    Csrf
    $state=@{
        playerId=$me.player.id;runId=$run.questRunId;operationId=$claim.operationId
        cookie=$handler.CookieContainer.GetCookieHeader([Uri]$BaseUrl)
    }
    Verify-State $state
    New-Item -ItemType Directory -Force -Path (Split-Path $statePath -Parent) | Out-Null
    $state | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding UTF8
    Write-Host 'PASS: Logout/login restored game data. State saved under ignored backend/.runtime/.'
    Write-Host 'After restarting DB/server, run: ./scripts/Smoke-Test.ps1 -VerifySaved'
} finally { $client.Dispose(); $handler.Dispose() }
