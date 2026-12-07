-- PENCILSLOP migration 5: topic search.
-- Each image's title as a meaning vector (Workers AI embedding, 384 dimensions,
-- 8-bit, base64), filled in by the Worker on the first topic search after the
-- image is added (src/topics.js). NULL = not embedded yet; '' = the title has no
-- usable words once generator names are removed.
ALTER TABLE images ADD COLUMN topic_vec TEXT;
