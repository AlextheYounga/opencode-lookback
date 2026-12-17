/* Use session_id and seq returned by search; seq need not be contiguous. */
WITH parameters(session_id, anchor_seq) AS (VALUES ('v2_main', 20)),
numbered AS (
  SELECT m.*, row_number() OVER (ORDER BY m.seq, m.id) AS position
  FROM session_message m, parameters p
  WHERE m.session_id = p.session_id AND m.type IN ('user', 'assistant')
), anchor AS (
  SELECT position FROM numbered, parameters p WHERE seq = p.anchor_seq
), neighbors AS (
  SELECT n.* FROM numbered n, anchor a
  WHERE n.position BETWEEN a.position - 1 AND a.position + 1
), texts AS (
  SELECT id AS message_id, seq, type AS role, -1 AS content_index,
         json_extract(data, '$.text') AS text
  FROM neighbors WHERE type = 'user' AND json_type(data, '$.text') = 'text'
  UNION ALL
  SELECT n.id, n.seq, n.type, CAST(c.key AS INTEGER), json_extract(c.value, '$.text')
  FROM neighbors n, json_each(n.data, '$.content') c
  WHERE n.type = 'assistant' AND json_extract(c.value, '$.type') = 'text'
    AND json_type(c.value, '$.text') = 'text'
)
SELECT message_id, seq, content_index, role, substr(text, 1, 1200) AS text
FROM texts ORDER BY seq, message_id, content_index;
