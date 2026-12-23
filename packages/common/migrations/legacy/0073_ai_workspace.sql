CREATE TABLE projects (
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL,
 profile_id TEXT REFERENCES candidate_profiles(id) ON DELETE SET NULL,
 profile_project_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 UNIQUE(profile_id,profile_project_id)
);
--> statement-breakpoint
CREATE TABLE project_roots (
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 position INTEGER NOT NULL, path TEXT NOT NULL,
 PRIMARY KEY(project_id, position), UNIQUE(project_id,path)
);
--> statement-breakpoint
CREATE TRIGGER project_initial_path AFTER INSERT ON projects WHEN NEW.profile_id IS NOT NULL
BEGIN
 INSERT INTO project_roots SELECT NEW.id,0,json_extract(j.value,'$.local_path')
 FROM profile_versions v,json_each(v.projects_json) j WHERE v.is_current=1 AND v.profile_id=NEW.profile_id
 AND json_extract(j.value,'$.id')=NEW.profile_project_id AND trim(json_extract(j.value,'$.local_path'))<>'';
END;
--> statement-breakpoint
INSERT INTO projects(id,name,profile_id,profile_project_id,created_at,updated_at)
SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',(random() & 3)+1,1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
json_extract(j.value,'$.name'),v.profile_id,json_extract(j.value,'$.id'),v.created_at,v.created_at
FROM profile_versions v,json_each(v.projects_json) j WHERE v.is_current=1
AND json_extract(j.value,'$.id') IS NOT NULL ON CONFLICT(profile_id,profile_project_id) DO NOTHING;
--> statement-breakpoint
CREATE TRIGGER project_profile_updated AFTER INSERT ON profile_versions WHEN NEW.is_current=1
BEGIN
 UPDATE projects SET profile_id=NULL,profile_project_id=NULL WHERE profile_id=NEW.profile_id
 AND NOT EXISTS (SELECT 1 FROM json_each(NEW.projects_json) WHERE json_extract(value,'$.id')=profile_project_id);
 -- 手动删除的工作区项目不随同一画像的普通编辑重新出现。
 INSERT INTO projects(id,name,profile_id,profile_project_id,created_at,updated_at)
SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',(random() & 3)+1,1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
json_extract(j.value,'$.name'),v.profile_id,json_extract(j.value,'$.id'),v.created_at,v.created_at
FROM profile_versions v,json_each(v.projects_json) j WHERE v.is_current=1 AND v.id=NEW.id AND NOT EXISTS (
 SELECT 1 FROM json_each((SELECT projects_json FROM profile_versions WHERE profile_id=NEW.profile_id
 AND version_no<NEW.version_no AND is_candidate=0 ORDER BY version_no DESC LIMIT 1)) prev
 WHERE json_extract(prev.value,'$.id')=json_extract(j.value,'$.id'))
AND json_extract(j.value,'$.id') IS NOT NULL ON CONFLICT(profile_id,profile_project_id) DO NOTHING;
END;
--> statement-breakpoint
CREATE TRIGGER project_profile_removed AFTER DELETE ON profile_versions WHEN OLD.is_current=1
BEGIN
 UPDATE projects SET profile_id=NULL,profile_project_id=NULL WHERE profile_id=OLD.profile_id;
END;
--> statement-breakpoint
ALTER TABLE ai_sessions ADD COLUMN prompt_id TEXT NOT NULL DEFAULT 'cd58e83d-63a2-41c1-ab40-bcefa29cd1b1';
--> statement-breakpoint
UPDATE ai_sessions SET prompt_id='3304c54d-a586-4e93-a6d5-f9051822c5c7' WHERE type='chat';
--> statement-breakpoint
ALTER TABLE ai_sessions DROP COLUMN type;
--> statement-breakpoint
ALTER TABLE ai_sessions ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ai_sessions ADD COLUMN pinned_at INTEGER;
--> statement-breakpoint
ALTER TABLE ai_sessions ADD COLUMN archived_at INTEGER;
--> statement-breakpoint
ALTER TABLE ai_sessions ADD COLUMN last_message_at INTEGER;
--> statement-breakpoint
UPDATE ai_sessions SET project_id=(SELECT p.id FROM projects p
 JOIN ai_session_metadata a ON a.name='profile_id' AND a.value=p.profile_id
 JOIN ai_session_metadata b ON b.name='project_id' AND b.value=p.profile_project_id
 WHERE a.session_id=ai_sessions.id AND b.session_id=ai_sessions.id),
 last_message_at=(SELECT max(created_at) FROM ai_messages WHERE session_id=ai_sessions.id);
--> statement-breakpoint
CREATE INDEX ai_sessions_recent ON ai_sessions((archived_at IS NOT NULL), pinned_at DESC, coalesce(last_message_at,created_at) DESC,id);
--> statement-breakpoint
CREATE INDEX ai_sessions_project ON ai_sessions(project_id);
--> statement-breakpoint
CREATE INDEX ai_sessions_prompt ON ai_sessions(prompt_id);
--> statement-breakpoint
DROP TRIGGER ai_profile_deleted;
--> statement-breakpoint
DROP TRIGGER ai_project_removed;
--> statement-breakpoint
DROP TRIGGER ai_current_profile_removed;
--> statement-breakpoint
DROP TABLE ai_session_metadata;
