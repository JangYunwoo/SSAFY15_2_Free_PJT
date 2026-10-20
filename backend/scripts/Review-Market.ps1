param(
    [ValidateSet('Prepare','Register','Submit','Approve','List','Purchase','Apply','Verify','Inspect','Status','All')]
    [string]$Step='Status',
    [string]$BaseUrl='http://localhost:8080',
    [ValidatePattern('^[a-zA-Z0-9_-]{1,30}$')][string]$DemoName='manual',[ValidatePattern('^[a-z][a-z0-9_]{0,62}$')][string]$DbName='seoulisland'
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Net.Http
$backendRoot=Split-Path $PSScriptRoot -Parent
$apiUri=[Uri]$BaseUrl
if (!$apiUri.IsLoopback -or $apiUri.Scheme -ne 'http') { throw '로컬 HTTP 개발 서버에서만 실행할 수 있습니다.' }
$BaseUrl=$BaseUrl.TrimEnd('/')
$stateDirectory=Join-Path $backendRoot ".runtime/market-demo-$DemoName"
$statePath=Join-Path $stateDirectory 'state.json'
$clients=@{}
$state=$null

function Save-State {
    New-Item -ItemType Directory -Force -Path $stateDirectory | Out-Null
    $script:state | ConvertTo-Json -Depth 15 | Set-Content -LiteralPath $statePath -Encoding UTF8
}
function Assert-Value($Actual,$Expected,[string]$Label) {
    if ($Actual -ne $Expected) { throw "$Label : expected=$Expected actual=$Actual" }
    Write-Host "PASS: $Label = $Actual"
}
function New-Key([string]$Suffix) { return "$($script:state.runId)-$Suffix" }
function Api([string]$Actor,[string]$Method,[string]$Path,[int]$Expected=200,$Body=$null,[string]$Key='',[string]$Match='', $FileContent=$null) {
    $session=$clients[$Actor]
    if (!$session) { throw "로그인 세션을 먼저 준비해 주세요: $Actor" }
    $request=New-Object System.Net.Http.HttpRequestMessage
    $request.Method=New-Object System.Net.Http.HttpMethod($Method)
    $request.RequestUri=[Uri]("$BaseUrl/api/v1$Path")
    if ($session.token) { [void]$request.Headers.TryAddWithoutValidation('X-CSRF-TOKEN',$session.token) }
    if ($Key) { [void]$request.Headers.TryAddWithoutValidation('Idempotency-Key',$Key) }
    if ($Match) { [void]$request.Headers.TryAddWithoutValidation('If-Match',$Match) }
    if ($null -ne $FileContent) { $request.Content=$FileContent }
    elseif ($null -ne $Body) {
        $request.Content=New-Object System.Net.Http.StringContent(($Body | ConvertTo-Json -Depth 15 -Compress),[Text.Encoding]::UTF8,'application/json')
    }
    try {
        $response=$session.client.SendAsync($request).GetAwaiter().GetResult()
        try {
            $content=$response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            if ($Expected -ne 0 -and [int]$response.StatusCode -ne $Expected) { throw "$Actor $Method $Path : expected=$Expected actual=$([int]$response.StatusCode) $content" }
            $data=$null
            if ($content) { $data=ConvertFrom-Json -InputObject $content }
            $etag=$null
            if ($response.Headers.ETag) { $etag=$response.Headers.ETag.ToString() }
            return [pscustomobject]@{data=$data;etag=$etag;status=[int]$response.StatusCode}
        } finally { $response.Dispose() }
    } finally { $request.Dispose() }
}
function Open-Session([string]$Actor) {
    if ($clients.ContainsKey($Actor)) { return }
    $handler=New-Object System.Net.Http.HttpClientHandler
    $handler.CookieContainer=New-Object System.Net.CookieContainer
    $client=New-Object System.Net.Http.HttpClient($handler)
    $client.Timeout=[TimeSpan]::FromSeconds(30)
    $clients[$Actor]=@{client=$client;handler=$handler;token=$null}
}
function Login([string]$Actor) {
    Open-Session $Actor
    $user=$script:state.users.$Actor
    $clients[$Actor].token=(Api $Actor GET '/auth/csrf').data.token
    $me=(Api $Actor POST '/auth/login' 200 @{loginId=$user.loginId;password=$user.password}).data
    $clients[$Actor].token=(Api $Actor GET '/auth/csrf').data.token
    $identity=(Api $Actor GET '/me').data
    $user.accountId=$identity.account.id; $user.playerId=$me.player.id
    return $me
}
function Need-State([string]$Field,[string]$Previous) {
    if (!$script:state.$Field) { throw "먼저 -Step $Previous 를 실행해 주세요." }
}
function New-ChairGlb {
    # 서버 템플릿 경계 안의 단순 의자. 실제 AI 결과물이 아닌 직접 만든 검증용 3D 파일이다.
    $positions=New-Object 'System.Collections.Generic.List[single]'
    $triangles=@(0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,3,7,6,3,6,2,0,4,7,0,7,3,1,2,6,1,6,5)
    $boxes=@(
        @(-0.35,0.45,-0.35,0.35,0.55,0.35),
        @(-0.35,0,-0.35,-0.25,0.45,-0.25), @(-0.35,0,0.25,-0.25,0.45,0.35),
        @(0.25,0,-0.35,0.35,0.45,-0.25), @(0.25,0,0.25,0.35,0.45,0.35),
        @(-0.35,0.55,0.25,0.35,1.1,0.35)
    )
    foreach ($box in $boxes) {
        $corners=@(@($box[0],$box[1],$box[2]),@($box[3],$box[1],$box[2]),@($box[3],$box[4],$box[2]),@($box[0],$box[4],$box[2]),
            @($box[0],$box[1],$box[5]),@($box[3],$box[1],$box[5]),@($box[3],$box[4],$box[5]),@($box[0],$box[4],$box[5]))
        foreach ($vertex in $triangles) { foreach ($coordinate in $corners[$vertex]) { $positions.Add([single]$coordinate) } }
    }
    $binaryLength=$positions.Count*4
    $document=@{
        asset=@{version='2.0';generator='SeoulIsland local API review fixture'};scene=0;scenes=@(@{nodes=@(0)});nodes=@(@{mesh=0})
        meshes=@(@{primitives=@(@{attributes=@{POSITION=0};material=0})})
        accessors=@(@{bufferView=0;componentType=5126;count=[int]($positions.Count/3);type='VEC3';min=@(-0.35,0,-0.35);max=@(0.35,1.1,0.35)})
        bufferViews=@(@{buffer=0;byteOffset=0;byteLength=$binaryLength});buffers=@(@{byteLength=$binaryLength})
        materials=@(@{doubleSided=$true;pbrMetallicRoughness=@{baseColorFactor=@(0.2,0.55,0.85,1);metallicFactor=0;roughnessFactor=0.85}})
    } | ConvertTo-Json -Depth 15 -Compress
    $text=[Text.Encoding]::UTF8.GetBytes($document)
    while ($text.Length%4) { $document+=' '; $text=[Text.Encoding]::UTF8.GetBytes($document) }
    $stream=New-Object IO.MemoryStream
    $writer=New-Object IO.BinaryWriter($stream)
    try {
        $writer.Write([uint32]0x46546c67);$writer.Write([uint32]2);$writer.Write([uint32](12+8+$text.Length+8+$binaryLength))
        $writer.Write([uint32]$text.Length);$writer.Write([uint32]0x4e4f534a);$writer.Write([byte[]]$text)
        $writer.Write([uint32]$binaryLength);$writer.Write([uint32]0x004e4942)
        foreach ($p in $positions) { $writer.Write([single]$p) }
        [IO.File]::WriteAllBytes((Join-Path $stateDirectory 'chair.glb'),$stream.ToArray())
    } finally { $writer.Dispose();$stream.Dispose() }
}
function Prepare {
    foreach ($actor in @('creator','buyer','admin')) {
        Open-Session $actor
        $clients[$actor].token=(Api $actor GET '/auth/csrf').data.token
        $user=$script:state.users.$actor
        if (!$user.accountId) {
            # 재실행 시 이미 생성한 이 데모 계정만 로그인으로 확인한다.
            $nickname=$user.loginId.Substring(0,6)+$actor.Substring(0,2)
            $response=Api $actor POST '/auth/signup' 0 @{loginId=$user.loginId;password=$user.password;nickname=$nickname}
            if($response.status -notin @(201,409)) { throw "데모 회원가입 실패: $($response.data.code)" }
        }
        $null=Login $actor
        Save-State
    }
    # 공개 관리자 승격 API를 만들지 않는다. 방금 생성한 데모 계정 하나만 로컬 DB 운영 경로로 승격한다.
    $adminId=[guid]::Parse($script:state.users.admin.accountId).ToString()
    $adminLogin=$script:state.users.admin.loginId
    if ($adminLogin -notmatch '^m[a-f0-9]{10}_admin$') { throw '데모 관리자 계정 이름이 예상 범위와 다릅니다.' }
    $sql="WITH promoted AS (UPDATE accounts SET role='ADMIN' WHERE id='$adminId' AND EXISTS(SELECT 1 FROM auth_identities WHERE account_id=accounts.id AND provider='LOCAL' AND provider_subject='$adminLogin') RETURNING id) SELECT id FROM promoted;"
    $dbResult=& docker exec seoulisland-postgres psql -U seoulisland -d $DbName -v ON_ERROR_STOP=1 -tAc $sql
    if ($LASTEXITCODE -ne 0 -or ($dbResult -join '').Trim() -ne $adminId) { throw '이 로컬 DB에서 데모 관리자 계정을 확인하지 못했습니다.' }
    $null=Api admin GET '/admin/design-versions'
    New-ChairGlb
    if (!$script:state.rewardClaimed) {
        $run=(Api buyer POST '/quests/FRUIT_DELIVERY_001/accept' 201 $null (New-Key 'quest-accept')).data
        $spawns=@((Api buyer GET '/collectibles').data)
        for ($i=0;$i -lt 10;$i++) {
            Start-Sleep -Milliseconds 350
            $null=Api buyer POST "/collectibles/$($spawns[$i].id)/collect" 200 @{questRunId=$run.questRunId} (New-Key "collect-$i")
        }
        $reward=(Api buyer POST "/quest-runs/$($run.questRunId)/claim" 201 $null (New-Key 'quest-claim')).data
        Assert-Value $reward.grantedCoins 100 '퀘스트 보상'
        $script:state.rewardClaimed=$true;Save-State
    }
    Write-Host "준비 완료: 제작자=$($script:state.users.creator.loginId), 구매자=$($script:state.users.buyer.loginId), 관리자=$adminLogin"
    Write-Host "계정 비밀번호와 ID는 Git 제외 파일에 저장됩니다: $statePath"
}
function Register {
    $null=Login creator
    $design=(Api creator POST '/designs' 201 @{title="검증용 파란 의자 $($script:state.runId)";description='로컬 API 검토용 단순 의자'} (New-Key 'design')).data
    $script:state.designId=$design.id;Save-State
    $form=New-Object System.Net.Http.MultipartFormDataContent
    $form.Add((New-Object System.Net.Http.StringContent('chair-v1')),'templateId')
    $fileBytes=[IO.File]::ReadAllBytes((Join-Path $stateDirectory 'chair.glb'))
    $content=[System.Net.Http.ByteArrayContent]::new($fileBytes)
    $content.Headers.ContentType=[System.Net.Http.Headers.MediaTypeHeaderValue]::new('model/gltf-binary')
    $form.Add($content,'file','chair.glb')
    $version=(Api creator POST "/designs/$($design.id)/versions" 201 $null (New-Key 'upload') '' $form).data
    $script:state.versionId=$version.id;Save-State
    Assert-Value $version.scanStatus 'PASSED' '파일 구조 검사'
    Assert-Value $version.moderationStatus 'DRAFT' '등록 직후 상태'
    Write-Host "designId=$($design.id), versionId=$($version.id)"
}
function Submit {
    Need-State versionId Register;$null=Login creator
    $version=(Api creator POST "/designs/$($script:state.designId)/submit?versionId=$($script:state.versionId)" 200 $null (New-Key 'submit')).data
    Assert-Value $version.moderationStatus 'PENDING_REVIEW' '검수 요청'
}
function Approve {
    Need-State versionId Submit;$null=Login admin
    $queue=(Api admin GET '/admin/design-versions').data
    Write-Host "검수 대기 수=$(@($queue.items).Count)"
    $version=(Api admin POST "/admin/design-versions/$($script:state.versionId)/moderation" 200 @{status='APPROVED';reason='직접 생성한 로컬 검증용 의자: 파일 구조와 템플릿 경계 확인'} (New-Key 'approve')).data
    Assert-Value $version.moderationStatus 'APPROVED' '관리자 승인'
}
function List {
    Need-State versionId Approve;$null=Login creator
    $listing=(Api creator POST '/market/listings' 201 @{designVersionId=$script:state.versionId;price=100} (New-Key 'listing')).data
    $script:state.listingId=$listing.id;Save-State
    $search=(Api creator GET "/market/listings?q=$($script:state.runId)&category=FURNITURE").data
    if (!(@($search.items | ForEach-Object {$_.id}) -contains $listing.id)) { throw '검색 결과에 판매 글이 없습니다.' }
    Write-Host "판매·검색 확인: listingId=$($listing.id), price=$($listing.price), listingVersion=$($listing.listingVersion)"
}
function Purchase {
    Need-State listingId List;$null=Login buyer;$null=Login creator
    $detail=Api buyer GET "/market/listings/$($script:state.listingId)"
    $buy=(Api buyer POST "/market/listings/$($script:state.listingId)/purchase" 201 $null (New-Key 'purchase') $detail.etag).data
    $script:state.licenseId=$buy.licenseId;$script:state.creatorEarnings=$buy.creatorEarnings;$script:state.platformFee=$buy.platformFee;Save-State
    Assert-Value $buy.paidCoins 100 '구매 금액'
    Assert-Value ($buy.creatorEarnings+$buy.platformFee) 100 '제작자 수익 + 플랫폼 수수료'
    Assert-Value ((Api buyer GET '/me/wallet').data.coinBalance) 0 '구매자 잔액'
    Assert-Value ((Api creator GET '/me/wallet').data.coinBalance) $buy.creatorEarnings '제작자 잔액'
    $replay=(Api buyer POST "/market/listings/$($script:state.listingId)/purchase" 201 $null (New-Key 'purchase') $detail.etag).data
    Assert-Value $replay.tradeId $buy.tradeId '같은 요청 키 재전송: 동일 구매 기록'
    $duplicate=(Api buyer POST "/market/listings/$($script:state.listingId)/purchase" 409 $null (New-Key 'duplicate-purchase') $detail.etag).data
    Assert-Value $duplicate.code 'ALREADY_LICENSED' '다른 키로 중복 구매 차단'
    Write-Host "licenseId=$($buy.licenseId), creatorEarnings=$($buy.creatorEarnings), platformFee=$($buy.platformFee)"
}
function Apply {
    Need-State licenseId Purchase;$null=Login admin;$null=Login buyer
    $target=(Api admin POST "/admin/players/$($script:state.users.buyer.playerId)/design-targets" 201 @{templateId='chair-v1'} (New-Key 'target')).data
    $script:state.targetId=$target.id;Save-State
    $applied=(Api buyer PUT "/me/design-applications/FURNITURE/$($target.id)" 200 @{designVersionId=$script:state.versionId} (New-Key 'apply')).data
    Assert-Value $applied.designVersionId $script:state.versionId '디자인 적용'
    Write-Host "targetId=$($target.id)"
}
function Verify {
    Need-State targetId Apply;$null=Login buyer;$null=Login creator;$null=Login admin
    $targets=(Api buyer GET '/me/design-targets').data
    $owned=@($targets.items | Where-Object {$_.id -eq $script:state.targetId})
    Assert-Value $owned.Count 1 '재로그인 후 대상 자산'
    Assert-Value $owned[0].designVersionId $script:state.versionId '복원된 디자인 버전'
    Assert-Value $owned[0].designUsable $true '사용 가능 상태'
    $licenses=(Api buyer GET '/me/licenses').data
    Assert-Value @($licenses.items | Where-Object {$_.id -eq $script:state.licenseId}).Count 1 '영구 개인 사용권 1개'
    Assert-Value ((Api buyer GET '/me/market/purchases').data.items.Count) 1 '구매 내역 1건'
    Assert-Value ((Api creator GET '/me/market/sales').data.items.Count) 1 '판매 내역 1건'
    $metrics=(Api admin GET '/admin/market/metrics').data
    Assert-Value $metrics.integrity.inconsistentTrades 0 '거래 원장 불일치'
    Write-Host 'PASS: 등록 -> 검수 -> 판매 -> 구매 -> 적용 -> 재로그인 복원'
}
function Inspect {
    $null=Login buyer;$null=Login creator;$null=Login admin
    [ordered]@{
        creatorWallet=(Api creator GET '/me/wallet').data
        buyerWallet=(Api buyer GET '/me/wallet').data
        designs=(Api creator GET '/me/designs').data
        licenses=(Api buyer GET '/me/licenses').data
        targets=(Api buyer GET '/me/design-targets').data
        purchases=(Api buyer GET '/me/market/purchases').data
        sales=(Api creator GET '/me/market/sales').data
        integrity=(Api admin GET '/admin/market/metrics').data.integrity
    } | ConvertTo-Json -Depth 20 | Write-Output
}

try {
    if(Test-Path -LiteralPath $statePath) {
        $script:state=Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
        if($script:state.baseUrl -ne $BaseUrl) { throw '저장된 데모의 BaseUrl과 다릅니다. 다른 -DemoName을 사용해 주세요.' }
    } elseif($Step -in @('Prepare','All')) {
        $runId=[guid]::NewGuid().ToString('N').Substring(0,10)
        $users=[ordered]@{}
        foreach($actor in @('creator','buyer','admin')) { $users[$actor]=[ordered]@{loginId="m$($runId)_$actor";password=[guid]::NewGuid().ToString('N');accountId=$null;playerId=$null} }
        $script:state=[pscustomobject]@{runId=$runId;baseUrl=$BaseUrl;users=[pscustomobject]$users;designId=$null;versionId=$null;listingId=$null;licenseId=$null;targetId=$null;creatorEarnings=$null;platformFee=$null;rewardClaimed=$false}
        Save-State
    } else { throw '먼저 -Step Prepare 를 실행해 주세요.' }
    if($Step -eq 'All') { Prepare;Register;Submit;Approve;List;Purchase;Apply;Verify }
    elseif($Step -eq 'Status') {
        $script:state | Select-Object runId,baseUrl,designId,versionId,listingId,licenseId,targetId | Format-List | Out-Host
        Write-Host "계정과 비밀번호: $statePath"
    } else { & $Step }
} finally { foreach($session in $clients.Values) { $session.client.Dispose();$session.handler.Dispose() } }
