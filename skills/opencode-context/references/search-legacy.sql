WITH parameters(directory, term) AS (VALUES ('/work/main', 'semantic renderer'))
SELECT p.session_id, p.message_id, p.id AS part_id, p.time_created,
       json_extract(m.data, '$.role') AS role,
       substr(json_extract(p.data, '$.text'),
         max(1, instr(lower(json_extract(p.data, '$.text')), lower(q.term)) - 100), 320) AS text
FROM part p JOIN message m ON m.id = p.message_id
JOIN session s ON s.id = p.session_id, parameters q
WHERE s.directory = q.directory
  AND json_extract(m.data, '$.role') IN ('user', 'assistant')
  AND json_extract(p.data, '$.type') = 'text'
  AND instr(lower(json_extract(p.data, '$.text')), lower(q.term)) > 0
ORDER BY p.time_created, p.id
LIMIT 8;
