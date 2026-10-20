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
            @RequestPart MultipartFile file,@RequestHeader("Idempotency-Key") String key) throws IOException {
        if(!templateId.matches("[a-zA-Z0-9_-]{1,60}") || file.isEmpty()) throw new ApiProblem(400,"INVALID_REQUEST","템플릿과 GLB 파일을 확인해 주세요.");
        return result(market.uploadVersion(account(auth),id,templateId,file.getBytes(),key));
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
}
