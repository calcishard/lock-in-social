CREATE TABLE `table_sessions` (
	`handle` text PRIMARY KEY NOT NULL,
	`session` text NOT NULL,
	`room` text NOT NULL,
	`course` integer NOT NULL,
	`day` text NOT NULL,
	`started` integer NOT NULL,
	`elapsed` integer NOT NULL,
	`seen` integer NOT NULL,
	`cheer` integer DEFAULT 0 NOT NULL,
	`shared` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `room_sessions` ON `table_sessions` (`room`,`seen`);