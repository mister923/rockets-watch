-- 16 September 2026 field review: categories and pad layout.
-- Every row this changes or removes is copied to field_review_archive first.
CREATE TABLE IF NOT EXISTS field_review_archive (
  tableName TEXT NOT NULL,
  id TEXT NOT NULL,
  doc TEXT NOT NULL,
  archivedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tableName, id)
);

-- 1. PR3 imports stored the motor type ("Solid") as the category. Take the real
--    category from the PR3 division. Categories somebody chose are left alone.
INSERT OR IGNORE INTO field_review_archive(tableName,id,doc)
SELECT 'teams',id,doc FROM teams
WHERE lower(trim(json_extract(doc,'$.category'))) IN ('solid','solids','hybrid','hybrids','liquid','liquids');

UPDATE teams SET doc = json_set(doc,'$.category',
  CASE lower(trim(json_extract(doc,'$.division')))
    WHEN '10k cots' THEN '10k-cots'
    WHEN '30k cots' THEN '30k-cots'
    WHEN '10k srad solids' THEN '10k-srad-solid'
    WHEN '30k srad solids' THEN '30k-srad-solid'
    WHEN '10k srad hybrid' THEN '10k-srad-hybrid'
    WHEN '30k srad hybrid' THEN '30k-srad-hybrid'
    WHEN '30k 2-stage' THEN '30k-twostage'
    WHEN '45k 2-stage' THEN '45k-twostage'
    ELSE json_extract(doc,'$.category')
  END)
WHERE lower(trim(json_extract(doc,'$.category'))) IN ('solid','solids','hybrid','hybrids','liquid','liquids');

-- 2. Pads are A1-D5, MS1-MS4 and H1-H8.
INSERT OR IGNORE INTO field_review_archive(tableName,id,doc)
SELECT 'pads',id,doc FROM pads
WHERE label IN ('A6','B6','C6','D6','HA1','HA2','HA3','HA4','HB1','HB2','HB3','HB4') OR status='launched';

-- 2a. A launch left some pads marked "launched" for good, which locked MS1.
UPDATE pads SET status='open', currentTeamId=NULL,
  doc=json_remove(json_set(doc,'$.status','open'),'$.currentTeamId','$.currentRocketId','$.currentAssignmentId')
WHERE status='launched';

-- 2b. A team standing on (or planned for) a sixth pad goes back to FFSR COMPLETE.
INSERT OR IGNORE INTO field_review_archive(tableName,id,doc)
SELECT 'assignments',id,doc FROM assignments
WHERE status IN ('assigned_to_pad','loading','ready','hold','scrubbed','on_deck')
  AND padId IN (SELECT id FROM pads WHERE label IN ('A6','B6','C6','D6') AND json_extract(doc,'$.group')='solid');

UPDATE assignments SET
  status='queued', padId=NULL,
  queuePosition=(SELECT COALESCE(MAX(q.queuePosition),0)+1 FROM assignments q WHERE q.eventId=assignments.eventId),
  doc=json_remove(json_set(doc,'$.status','queued','$.opsStepKey','queue','$.queuePosition',
    (SELECT COALESCE(MAX(q.queuePosition),0)+1 FROM assignments q WHERE q.eventId=assignments.eventId)),'$.padId','$.lockConfirmedAt')
WHERE id IN (SELECT id FROM field_review_archive WHERE tableName='assignments')
  AND padId IN (SELECT id FROM pads WHERE label IN ('A6','B6','C6','D6') AND json_extract(doc,'$.group')='solid');

DELETE FROM pads WHERE label IN ('A6','B6','C6','D6') AND json_extract(doc,'$.group')='solid';

-- 2c. Hybrid pads keep their ids, so teams and flights stay attached.
UPDATE pads SET
  label='H'||(substr(label,3,1)+CASE substr(label,2,1) WHEN 'B' THEN 4 ELSE 0 END),
  doc=json_remove(json_set(doc,
    '$.label','H'||(substr(label,3,1)+CASE substr(label,2,1) WHEN 'B' THEN 4 ELSE 0 END),
    '$.displayName','Hybrid Pad '||(substr(label,3,1)+CASE substr(label,2,1) WHEN 'B' THEN 4 ELSE 0 END),
    '$.padNumber',substr(label,3,1)+CASE substr(label,2,1) WHEN 'B' THEN 4 ELSE 0 END),'$.bank')
WHERE label IN ('HA1','HA2','HA3','HA4','HB1','HB2','HB3','HB4') AND json_extract(doc,'$.group')='hybrid';

-- 2d. The fourth two-stage pad.
INSERT OR IGNORE INTO pads(id,label,status,currentTeamId,eventId,doc)
SELECT CASE WHEN instr(id,'MS3')>0 THEN replace(id,'MS3','MS4') ELSE id||'-ms4' END,'MS4','open',NULL,eventId,
  json_object('id',CASE WHEN instr(id,'MS3')>0 THEN replace(id,'MS3','MS4') ELSE id||'-ms4' END,
    'label','MS4','displayName','Two-Stage 4','status','open','group','multistage','padNumber',4,'eventId',eventId)
FROM pads p
WHERE label='MS3' AND json_extract(doc,'$.group')='multistage'
  AND NOT EXISTS (SELECT 1 FROM pads x WHERE x.label='MS4' AND x.eventId=p.eventId);

-- 3. Anyone holding an older copy must fetch this one.
UPDATE events SET doc=json_set(doc,'$.version',COALESCE(json_extract(doc,'$.version'),1)+1)
WHERE id IN (SELECT DISTINCT eventId FROM pads);
