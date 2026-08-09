CREATE TABLE `product_lookup_feedback` (
	`barcode` text NOT NULL,
	`cache_version` integer NOT NULL,
	`user_id` text NOT NULL,
	`verdict` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`barcode`, `cache_version`, `user_id`),
	FOREIGN KEY (`barcode`) REFERENCES `product_lookup_cache`(`barcode`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "product_lookup_feedback_verdict_check" CHECK("product_lookup_feedback"."verdict" IN ('correct', 'incorrect'))
);
--> statement-breakpoint
CREATE INDEX `idx_product_lookup_feedback_tally` ON `product_lookup_feedback` (`barcode`,`cache_version`,`verdict`);--> statement-breakpoint
ALTER TABLE `product_lookup_cache` ADD `last_enrichment_attempt_at` text;--> statement-breakpoint
ALTER TABLE `product_lookup_cache` ADD `ai_enrichment_json` text;--> statement-breakpoint
ALTER TABLE `product_lookup_cache` ADD `cache_version` integer DEFAULT 1 NOT NULL;