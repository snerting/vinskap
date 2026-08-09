CREATE TABLE `storage_cleanup_queue` (
	`r2_key` text PRIMARY KEY NOT NULL,
	`queued_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
INSERT OR IGNORE INTO `storage_cleanup_queue` (`r2_key`)
SELECT `r2_key` FROM `label_images`;
--> statement-breakpoint
DELETE FROM `identification_confirmations`;
--> statement-breakpoint
DELETE FROM `label_images`;
--> statement-breakpoint
DELETE FROM `identification_candidates`;
--> statement-breakpoint
DELETE FROM `identification_sources`;
--> statement-breakpoint
DELETE FROM `identification_runs`;
--> statement-breakpoint
DELETE FROM `product_lookup_feedback`;
--> statement-breakpoint
DELETE FROM `product_lookup_cache`;
--> statement-breakpoint
DELETE FROM `consumptions`;
--> statement-breakpoint
DELETE FROM `bottles`;
--> statement-breakpoint
DELETE FROM `wine_tags`;
--> statement-breakpoint
DELETE FROM `tags`;
--> statement-breakpoint
DELETE FROM `wine_vintages`;
--> statement-breakpoint
DELETE FROM `wine_products`;
--> statement-breakpoint
DELETE FROM `invitations`;
--> statement-breakpoint
DELETE FROM `memberships`;
--> statement-breakpoint
DELETE FROM `cellars`;
