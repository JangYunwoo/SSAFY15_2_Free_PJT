ALTER TABLE main_story_progress
    ADD COLUMN max_reached_chapter SMALLINT NOT NULL DEFAULT 1;

UPDATE main_story_progress
   SET max_reached_chapter = current_chapter;

ALTER TABLE main_story_progress
    ADD CONSTRAINT ck_main_story_max_reached_chapter
    CHECK (max_reached_chapter BETWEEN 1 AND 6);
