/* Edit these literals after inspecting the local schema. */
WITH parameters(directory, term) AS (VALUES ('/work/main', 'deployment')),
texts AS (
  SELECT m.id AS message_id, m.session_id, m.seq, m.time_created,
         m.type AS role, -1 AS content_index,
         json_extract(m.data, '$.text') AS text
  FROM session_message m JOIN session_v2 s ON s.id = m.session_id, parameters p
  WHERE s.directory = p.directory AND m.type = 'user'
    AND json_type(m.data, '$.text') = 'text'
  UNION ALL
  SELECT m.id, m.session_id, m.seq, m.time_created,
         m.type, CAST(c.key AS INTEGER), json_extract(c.value, '$.text')
  FROM session_message m JOIN session_v2 s ON s.id = m.session_id,
       json_each(m.data, '$.content') c, parameters p
  WHERE s.directory = p.directory AND m.type = 'assistant'
    AND json_extract(c.value, '$.type') = 'text'
    AND json_type(c.value, '$.text') = 'text'
)
SELECT session_id, message_id, seq, time_created, content_index, role,
       substr(text, max(1, instr(lower(text), lower(p.term)) - 100), 320) AS text
FROM texts, parameters p
WHERE instr(lower(text), lower(p.term)) > 0
ORDER BY time_created, message_id, content_index
LIMIT 8;
