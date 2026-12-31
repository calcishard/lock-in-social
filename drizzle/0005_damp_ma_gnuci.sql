CREATE TABLE `photo_writes` (
	`owner` text NOT NULL,
	`operation` text NOT NULL,
	`expires` integer NOT NULL,
	PRIMARY KEY(`owner`, `operation`)
);
