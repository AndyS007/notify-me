CREATE TABLE `shared_icons` (
	`package_name` text PRIMARY KEY NOT NULL,
	`uri` text,
	`expires_at` integer
);
--> statement-breakpoint
ALTER TABLE `notifications` DROP COLUMN `icon`;
--> statement-breakpoint
DELETE FROM debug_logs WHERE id IN (
  SELECT id FROM debug_logs ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET 1000
);
--> statement-breakpoint
UPDATE debug_logs
SET data = json_remove(data, '$.icon', '$.iconLarge', '$.image')
WHERE json_valid(data);
--> statement-breakpoint
CREATE TRIGGER limit_debug_logs AFTER INSERT ON debug_logs
BEGIN
  DELETE FROM debug_logs WHERE id IN (
    SELECT id FROM debug_logs ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET 1000
  );
END;
