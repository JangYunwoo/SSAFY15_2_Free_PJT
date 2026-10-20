package com.ssafy.seoulisland.market;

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
    public MarketController(MarketService market) { this.market=market; }
    private UUID account(Authentication auth) { return ((com.ssafy.seoulisland.identity.auth.PlayerPrincipal)auth.getPrincipal()).accountId(); }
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
            @RequestHeader("Idempotency-Key") String key) throws IOException {
        if(!templateId.matches("[a-zA-Z0-9_-]{1,60}") || file.isEmpty()) throw new ApiProblem(400,"INVALID_REQUEST","템플릿과 GLB 파일을 확인해 주세요.");
        return result(market.uploadVersion(account(auth),id,templateId,file.getBytes(),preview==null||preview.isEmpty()?null:preview.getBytes(),key));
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
    @PostMapping("/reports") ResponseEntity<?> report(Authentication auth,@Valid @RequestBody Report body,@RequestHeader("Idempotency-Key") String key) {
        return result(market.report(account(auth),body,key));
    }
    @GetMapping("/admin/content-reports") Object reports(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.reports(account(auth),cursor,size);
    }
    @GetMapping("/admin/design-versions") Object queue(Authentication auth,@RequestParam(required=false) String cursor,@RequestParam(defaultValue="20") int size) {
        return market.reviewQueue(account(auth),cursor,size);
    }
    @PostMapping("/admin/design-versions/{id}/moderation") ResponseEntity<?> moderate(Authentication auth,@PathVariable UUID id,@Valid @RequestBody Moderate body,
            @RequestHeader("Idempotency-Key") String key) {
        return result(market.moderate(account(auth),id,body,key));
    }
    @PostMapping("/admin/players/{id}/design-targets") ResponseEntity<?> provision(Authentication auth,@PathVariable UUID id,@Valid @RequestBody ProvisionTarget body,
            @RequestHeader("Idempotency-Key") String key) {
        return result(market.provision(account(auth),id,body.templateId(),key));
    }
    @GetMapping("/admin/market/metrics") Object metrics(Authentication auth) { return market.metrics(account(auth)); }
}
