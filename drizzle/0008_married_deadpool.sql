CREATE TABLE `academic_calendars` (
	`university` text PRIMARY KEY NOT NULL,
	`generation` integer NOT NULL,
	`revision` integer NOT NULL,
	`payload` text NOT NULL,
	`status` text NOT NULL,
	`attempted_at` integer NOT NULL,
	`verified_at` integer
);
