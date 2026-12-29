CREATE INDEX `idx_notifications_active_pkg_ts_id` ON `notifications` (`package_name`,`timestamp`,`id`) WHERE "notifications"."deleted_at" is null;
