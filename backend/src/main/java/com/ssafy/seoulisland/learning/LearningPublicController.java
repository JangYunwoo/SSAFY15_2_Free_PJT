package com.ssafy.seoulisland.learning;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/learning/public")
public class LearningPublicController {
    private final LearningService learning;

    public LearningPublicController(LearningService learning) { this.learning = learning; }

    @GetMapping("/titles")
    List<LearningService.PublicTitle> titles() { return learning.publicTitles(); }
}
