PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_app_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`package_name` text NOT NULL,
	`app_name` text DEFAULT '' NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`is_system_app` integer DEFAULT 0 NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_app_settings`("id", "package_name", "app_name", "enabled", "is_system_app", "updated_at") SELECT "id", "package_name", "app_name", "enabled", "is_system_app", "updated_at" FROM `app_settings`;--> statement-breakpoint
DROP TABLE `app_settings`;--> statement-breakpoint
ALTER TABLE `__new_app_settings` RENAME TO `app_settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_app_settings_pkg` ON `app_settings` (`package_name`);--> statement-breakpoint
CREATE INDEX `idx_app_settings_system` ON `app_settings` (`is_system_app`);--> statement-breakpoint
-- One-time policy change: old enabled rows may have been automatically seeded.
-- Leave notification history and app metadata intact; later toggles are preserved.
UPDATE `app_settings` SET `enabled` = 0, `updated_at` = MAX(`updated_at` + 1, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE `enabled` <> 0;
