-- seed_soddandji_agent
INSERT INTO agent_cards(login_id, nickname, card) VALUES
('soddandji', '소딴지', '{"loginId":"soddandji","nickname":"소딴지","gender":"f","summary":"호기심 많은 장난꾸러기","talk":65,"speech":"짧은 반말, 농담 가끔","risk":45,"saving":55,"stats":{"life":50,"story":55,"minigame":45,"social":60,"explore":70},"likes":["explore","fishing","minigame"],"casino":"rarely","wish":"서울섬 맛집 도장깨기","spot":{"x":5.5,"z":48.5},"look":{"skin":"#e8b48a","hair":"#432818","shirt":"#f4a261","pants":"#2a9d8f"}}')
ON CONFLICT (login_id) DO NOTHING;
