CREATE TABLE story_discoverable_places (
    place_code VARCHAR(80) PRIMARY KEY,
    display_name VARCHAR(100) NOT NULL,
    center_x DOUBLE PRECISION NOT NULL,
    center_z DOUBLE PRECISION NOT NULL,
    discovery_radius DOUBLE PRECISION NOT NULL,
    CONSTRAINT ck_story_place_radius CHECK (discovery_radius > 0)
);

INSERT INTO story_discoverable_places(place_code,display_name,center_x,center_z,discovery_radius) VALUES
 ('gwanghwamun','광화문광장',0.5,-3,12),
 ('gyeongbok','경복궁',1,-23,13),
 ('cheonggye','청계광장',13,-1,8),
 ('namsan','남산',4.5,19,12),
 ('license','운전면허시험장',54,-120,10),
 ('cardealer','자동차 매장',60,-91.5,10);
