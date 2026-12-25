-- Progression rules: one live rule per (user, exercise)
CREATE TABLE `progression_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text,
	`exercise_id` integer NOT NULL,
	`rep_min` integer NOT NULL,
	`rep_max` integer NOT NULL,
	`increment` real NOT NULL,
	`deload_after` integer DEFAULT 3,
	`deload_percent` integer DEFAULT 10,
	`created_at` integer NOT NULL,
	`uuid` text,
	`updated_at` integer,
	`deleted_at` integer,
	FOREIGN KEY (`exercise_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `progression_rules_uuid_idx` ON `progression_rules` (`uuid`);
