package com.ssafy.seoulisland.market;

import com.ssafy.seoulisland.admin.AdminWrite;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import static com.ssafy.seoulisland.market.MarketDtos.*;

@RestController
@RequestMapping("/api/v1")
public class MarketController {
    private final MarketService market;
    private final jakarta.servlet.http.HttpServletRequest request;
    private final com.ssafy.seoulisland.admin.AdminGuard admins;
    public MarketController(MarketService market,jakarta.servlet.http.HttpServletRequest request,com.ssafy.seoulisland.admin.AdminGuard admins) {
        this.market=market; this.request=request; this.admins=admins;
    }
    /** 관리자 API: 세션 계정이 관리자가 아니면 403 NOT_OWNER (경로 안전망 AdminPathInterceptor 와 이중) */
    private UUID admin(Authentication auth) { UUID account=account(auth); admins.require(account); return account; }
    private UUID account(Authentication auth) {
        var principal=(com.ssafy.seoulisland.identity.auth.PlayerPrincipal)auth.getPrincipal();
        String expected=request.getHeader("X-Player-ID");
        // 다른 탭에서 쿠키가 바뀌어도 화면 A의 요청으로 계정 B의 재화를 변경할 수 없다.
        // 기존 직접 API 도구는 헤더가 없으므로 세션만 사용한다. 프론트는 모든 거래소 요청에 전송한다.
        if(expected!=null && !principal.playerId().toString().equals(expected))
            throw new ApiProblem(409,"SESSION_CHANGED","로그인 계정이 바뀌었습니다. 다시 로그인 상태를 확인해 주세요.");
        return principal.accountId();
    }
    private ResponseEntity<?> result(Result r) { return ResponseEntity.status(r.status()).body(r.body()); }
    private void empty(String body) {
        if(body!=null && !body.isBlank()) throw new ApiProblem(400,"INVALID_REQUEST","요청 본문이 없는 API입니다.");
    }

    @GetMapping("/design-templates") Object templates() { return market.templates(); }
    @PostMapping("/designs") ResponseEntity<?> create(Authentication auth,@Valid @RequestBody CreateDesign body,@RequestHeader("Idempotency-Key") String key) {
        return result(market.createDesign(account(auth),body,key));
    }
    @PostMapping(value="/designs/{id}/versions",consumes="multipart/form-data")
    ResponseEntity<?> upload(Authentication auth,@PathVariable UUID id,@RequestParam String templateId,
            @RequestPart MultipartFile file,@RequestPart(required=false) MultipartFile preview,
            @RequestParam(required=false) String hairStyle,@RequestHeader("Idempotency-Key") String key) throws IOException {
        if(!templateId.matches("[a-zA-Z0-9_-]{1,60}") || file.isEmpty()) throw new ApiProblem(400,"INVALID_REQUEST","템플릿과 GLB 파일을 확인해 주세요.");
        if(hairStyle!=null && !hairStyle.matches("[a-zA-Z0-9_-]{1,40}")) throw new ApiProblem(400,"INVALID_REQUEST","머리 모양을 확인해 주세요.");
        return result(market.uploadVersion(account(auth),id,templateId,file.getBytes(),preview==null||preview.isEmpty()?null:preview.getBytes(),hairStyle,key));
    }
    @GetMapping("/me/designs") Object designs(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.designs(account(auth),cursor,size);
    }
    @GetMapping("/me/design-drafts") Object drafts(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.designDrafts(account(auth),cursor,size);
    }
    @PostMapping("/designs/{designId}/submit")
    ResponseEntity<?> submit(Authentication auth,@PathVariable UUID designId,@RequestParam(required=false) UUID versionId,
            @RequestHeader("Idempotency-Key") String key,@RequestBody(required=false) String body) {
        empty(body); return result(market.submit(account(auth),designId,versionId,key));
    }
    @GetMapping("/design-versions/{id}/artifact")
    ResponseEntity<byte[]> artifact(Authentication auth,@PathVariable UUID id) {
        return ResponseEntity.ok().header("Content-Type","model/gltf-binary").header("X-Content-Type-Options","nosniff")
            .header("Cache-Control","private, no-store").header("Content-Disposition","attachment; filename=\""+id+".glb\"")
            .body(market.artifact(account(auth),id));
    }
    // 상점 목록에 보여 줄 원본 그림 (판매 중이면 누구나, 아니면 제작자·관리자·사용권 보유자)
    @GetMapping("/design-versions/{id}/preview")
    ResponseEntity<byte[]> preview(Authentication auth,@PathVariable UUID id) {
        return ResponseEntity.ok().header("Content-Type","image/png").header("X-Content-Type-Options","nosniff")
            .header("Cache-Control","private, max-age=3600").body(market.preview(account(auth),id));
    }
    @GetMapping("/appearance/design-versions/{id}/preview")
    ResponseEntity<byte[]> runtimePreview(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Content-Type","image/png").header("X-Content-Type-Options","nosniff")
            .header("Cache-Control","public, max-age=60, must-revalidate").body(market.runtimePreview(id));
    }
    @GetMapping("/market/listings")
    Object listings(@RequestParam(required=false) String q,@RequestParam(required=false) Category category,
            @RequestParam(required=false) String templateId,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.listings(q,category,templateId,cursor,size);
    }
    @GetMapping("/market/listings/{id}") ResponseEntity<?> listing(Authentication auth,@PathVariable UUID id) {
        var body=market.listingDetail(account(auth),id);
        return ResponseEntity.ok().eTag(MarketService.etag(((Number)body.get("listingVersion")).longValue())).body(body);
    }
    @PostMapping("/market/listings") ResponseEntity<?> list(Authentication auth,@Valid @RequestBody CreateListing body,@RequestHeader("Idempotency-Key") String key) {
        return result(market.list(account(auth),body,key));
    }
    @PatchMapping("/market/listings/{id}") ResponseEntity<?> price(Authentication auth,@PathVariable UUID id,@Valid @RequestBody ChangePrice body,
            @RequestHeader("Idempotency-Key") String key,@RequestHeader(value="If-Match",required=false) String match) {
        return result(market.changeListing(account(auth),id,body.price(),match,key));
    }
    @DeleteMapping("/market/listings/{id}") ResponseEntity<?> cancel(Authentication auth,@PathVariable UUID id,
            @RequestHeader("Idempotency-Key") String key,@RequestHeader(value="If-Match",required=false) String match,@RequestBody(required=false) String body) {
        empty(body); return result(market.changeListing(account(auth),id,null,match,key));
    }
    @PostMapping("/market/listings/{id}/purchase") ResponseEntity<?> buy(Authentication auth,@PathVariable UUID id,
            @RequestHeader("Idempotency-Key") String key,@RequestHeader(value="If-Match",required=false) String match,@RequestBody(required=false) String body) {
        empty(body); return result(market.purchase(account(auth),id,match,key));
    }
    @GetMapping("/me/market/purchases") Object purchases(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.trades(account(auth),false,cursor,size);
    }
    @GetMapping("/me/market/sales") Object sales(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.trades(account(auth),true,cursor,size);
    }
    @GetMapping("/me/market/earnings") Object earnings(Authentication auth) { return market.earnings(account(auth)); }
    @GetMapping("/me/licenses") Object licenses(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.licenses(account(auth),cursor,size);
    }
    @GetMapping("/me/design-targets") Object targets(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.targets(account(auth),cursor,size);
    }
    @PutMapping("/me/design-applications/{targetType}/{targetId}") ResponseEntity<?> apply(Authentication auth,@PathVariable Category targetType,@PathVariable UUID targetId,
            @Valid @RequestBody ApplyDesign body,@RequestHeader("Idempotency-Key") String key) {
        return result(market.apply(account(auth),targetType.name(),targetId,body.designVersionId(),key));
    }
    @DeleteMapping("/me/design-applications/{targetType}/{targetId}") ResponseEntity<?> unapply(Authentication auth,@PathVariable Category targetType,@PathVariable UUID targetId,
            @RequestHeader("Idempotency-Key") String key,@RequestBody(required=false) String body) {
        empty(body); return result(market.apply(account(auth),targetType.name(),targetId,null,key));
    }
    @PutMapping("/me/design-targets/{slot}/application")
    ResponseEntity<?> applySlot(Authentication auth,@PathVariable String slot,@Valid @RequestBody SlotApplication body,
            @RequestHeader("Idempotency-Key") String key) {
        if(body.designVersionId()==null) throw new ApiProblem(400,"INVALID_REQUEST","designVersionId가 필요합니다.");
        return result(market.applySlot(account(auth),slot,body.designVersionId(),body.expectedCustomizationRevision(),body.shirt(),key));
    }
    @DeleteMapping("/me/design-targets/{slot}/application")
    ResponseEntity<?> unapplySlot(Authentication auth,@PathVariable String slot,@Valid @RequestBody SlotApplication body,
            @RequestHeader("Idempotency-Key") String key) {
        return result(market.applySlot(account(auth),slot,null,body.expectedCustomizationRevision(),null,key));
    }
    @PostMapping("/reports") ResponseEntity<?> report(Authentication auth,@Valid @RequestBody Report body,@RequestHeader("Idempotency-Key") String key) {
        return result(market.report(account(auth),body,key));
    }
    @GetMapping("/admin/content-reports") Object reports(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.reports(admin(auth),cursor,size);
    }
    @GetMapping("/admin/design-versions") Object queue(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.reviewQueue(admin(auth),cursor,size);
    }
    @AdminWrite("DESIGN_MODERATE")
    @PostMapping("/admin/design-versions/{id}/moderation") ResponseEntity<?> moderate(Authentication auth,@PathVariable UUID id,@Valid @RequestBody Moderate body,
            @RequestHeader("Idempotency-Key") String key) {
        return result(market.moderate(admin(auth),id,body,key));
    }
    @AdminWrite("DESIGN_TARGET_PROVISION")
    @PostMapping("/admin/players/{id}/design-targets") ResponseEntity<?> provision(Authentication auth,@PathVariable UUID id,@Valid @RequestBody ProvisionTarget body,
            @RequestHeader("Idempotency-Key") String key) {
        return result(market.provision(admin(auth),id,body.templateId(),body.reason(),key));
    }
    @GetMapping("/admin/market/metrics") Object metrics(Authentication auth) { return market.metrics(admin(auth)); }
}
