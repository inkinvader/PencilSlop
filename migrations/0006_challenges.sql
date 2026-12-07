-- PENCILSLOP migration 6: challenge links.
-- A finished solo run saved so a friend can play the same pairs in the same order
-- (link: /?challenge=<id>). The pairs come from the run's answered rounds on the
-- server, so they can't be made up; the speed bonus is the browser's figure,
-- capped at 2 per correct answer.
CREATE TABLE challenges (
  id         TEXT PRIMARY KEY,          -- short random code in the link
  pairs      TEXT NOT NULL,             -- JSON [[left_id, right_id], ...] in play order
  streak     INTEGER NOT NULL,          -- correct answers before the run ended
  bonus      INTEGER NOT NULL,          -- speed bonus points
  name       TEXT NOT NULL DEFAULT '',  -- the sharer's nickname ('' = none given)
  topic      INTEGER NOT NULL DEFAULT 0,-- 1 = made from a topic run (doesn't count toward Best)
  created_at INTEGER NOT NULL
);
