ALTER TABLE `push_registrations` ADD `cleanup_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `push_registrations_cleanup_token_unique` ON `push_registrations` (`cleanup_token`);