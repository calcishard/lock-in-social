CREATE TABLE `group_seats` (
	`team` text NOT NULL,
	`handle` text NOT NULL,
	`status` text NOT NULL,
	`changed` integer NOT NULL,
	PRIMARY KEY(`team`, `handle`),
	FOREIGN KEY (`team`) REFERENCES `study_groups`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `group_member` ON `group_seats` (`handle`,`status`);--> statement-breakpoint
CREATE TABLE `study_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`host` text NOT NULL,
	`created` integer NOT NULL
);
