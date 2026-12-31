CREATE TABLE `account_deletions` (
	`owner` text PRIMARY KEY NOT NULL,
	`handle` text NOT NULL,
	`phase` text NOT NULL,
	`photos` integer NOT NULL,
	`requested` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `companion_devices` (
	`owner` text NOT NULL,
	`device` text NOT NULL,
	`paired` integer NOT NULL,
	`token` text,
	`expires` integer,
	`semester_id` text,
	PRIMARY KEY(`owner`, `device`)
);
--> statement-breakpoint
CREATE TABLE `push_registrations` (
	`endpoint` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`subscription` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `push_owner` ON `push_registrations` (`owner`);--> statement-breakpoint
ALTER TABLE `table_sessions` ADD `semester_id` text;--> statement-breakpoint
ALTER TABLE `table_sessions` ADD `course_id` text;
--> statement-breakpoint
INSERT OR IGNORE INTO companion_devices(owner,device,paired)
SELECT substr(p.id,length('companion-devices:')+1),j.value,0
FROM private_state p,json_each(CASE WHEN json_valid(p.value) THEN p.value ELSE '[]' END) j
WHERE p.id LIKE 'companion-devices:%' AND j.type='text';
--> statement-breakpoint
DELETE FROM private_state WHERE id LIKE 'companion-devices:%';
--> statement-breakpoint
INSERT OR IGNORE INTO push_registrations(endpoint,owner,subscription)
SELECT json_extract(j.value,'$.endpoint'),substr(p.id,6),j.value
FROM private_state p,json_each(CASE WHEN json_valid(p.value) THEN p.value ELSE '[]' END) j
WHERE p.id LIKE 'push:%' AND j.type='object' AND typeof(json_extract(j.value,'$.endpoint'))='text'
AND json_extract(j.value,'$.endpoint') NOT IN (
  SELECT json_extract(k.value,'$.endpoint') FROM private_state q,json_each(CASE WHEN json_valid(q.value) THEN q.value ELSE '[]' END) k
  WHERE q.id LIKE 'push:%' AND k.type='object' AND typeof(json_extract(k.value,'$.endpoint'))='text' GROUP BY json_extract(k.value,'$.endpoint')
  HAVING COUNT(DISTINCT q.id)>1
);
--> statement-breakpoint
DELETE FROM private_state WHERE id LIKE 'push:%';
--> statement-breakpoint
CREATE TRIGGER freeze_private_insert BEFORE INSERT ON private_state
WHEN EXISTS (SELECT 1 FROM account_deletions WHERE owner=substr(NEW.id,instr(NEW.id,':')+1))
BEGIN SELECT RAISE(ABORT,'account deletion pending'); END;
--> statement-breakpoint
CREATE TRIGGER freeze_private_update BEFORE UPDATE ON private_state
WHEN EXISTS (SELECT 1 FROM account_deletions WHERE owner=substr(NEW.id,instr(NEW.id,':')+1))
BEGIN SELECT RAISE(ABORT,'account deletion pending'); END;
--> statement-breakpoint
CREATE TRIGGER freeze_member_insert BEFORE INSERT ON members
WHEN EXISTS (SELECT 1 FROM account_deletions WHERE owner=NEW.id)
BEGIN SELECT RAISE(ABORT,'account deletion pending'); END;
--> statement-breakpoint
CREATE TRIGGER freeze_member_update BEFORE UPDATE ON members
WHEN EXISTS (SELECT 1 FROM account_deletions WHERE owner=NEW.id)
BEGIN SELECT RAISE(ABORT,'account deletion pending'); END;
