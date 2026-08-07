CREATE TABLE `identification_candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`candidate_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`producer` text,
	`name` text,
	`vintage_year` integer,
	`confidence` text NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `identification_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_identification_candidates_run_candidate` ON `identification_candidates` (`run_id`,`candidate_id`);--> statement-breakpoint
CREATE INDEX `idx_identification_candidates_run_ordinal` ON `identification_candidates` (`run_id`,`ordinal`);--> statement-breakpoint
CREATE TABLE `identification_confirmations` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`candidate_id` text NOT NULL,
	`cellar_id` text NOT NULL,
	`confirmed_by` text NOT NULL,
	`product_id` text NOT NULL,
	`vintage_id` text NOT NULL,
	`confirmed_payload_json` text NOT NULL,
	`was_edited` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `identification_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`confirmed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `wine_products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`vintage_id`) REFERENCES `wine_vintages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_identification_confirmations_cellar_created` ON `identification_confirmations` (`cellar_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_identification_confirmations_run` ON `identification_confirmations` (`run_id`);--> statement-breakpoint
CREATE TABLE `identification_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`cellar_id` text NOT NULL,
	`requested_by` text NOT NULL,
	`barcode` text NOT NULL,
	`image_set_hash` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`model` text,
	`fallback_model` text,
	`used_fallback` integer DEFAULT false NOT NULL,
	`prompt_version` text NOT NULL,
	`schema_version` text NOT NULL,
	`response_json` text,
	`error_code` text,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_identification_runs_dedupe` ON `identification_runs` (`cellar_id`,`barcode`,`image_set_hash`,`prompt_version`,`schema_version`);--> statement-breakpoint
CREATE INDEX `idx_identification_runs_cellar_barcode_status` ON `identification_runs` (`cellar_id`,`barcode`,`status`);--> statement-breakpoint
CREATE INDEX `idx_identification_runs_status_expires` ON `identification_runs` (`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_identification_runs_cellar_created` ON `identification_runs` (`cellar_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `identification_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`source_id` text NOT NULL,
	`url` text NOT NULL,
	`title` text NOT NULL,
	`publisher` text,
	`retrieved_at` text NOT NULL,
	`source_type` text NOT NULL,
	`supports_fields_json` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `identification_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_identification_sources_run_source` ON `identification_sources` (`run_id`,`source_id`);--> statement-breakpoint
CREATE INDEX `idx_identification_sources_run` ON `identification_sources` (`run_id`);--> statement-breakpoint
CREATE TABLE `label_images` (
	`id` text PRIMARY KEY NOT NULL,
	`cellar_id` text NOT NULL,
	`uploaded_by` text NOT NULL,
	`analysis_run_id` text,
	`barcode` text NOT NULL,
	`r2_key` text NOT NULL,
	`label_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`mime_type` text NOT NULL,
	`sha256` text NOT NULL,
	`width` integer,
	`height` integer,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`analysis_run_id`) REFERENCES `identification_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `label_images_r2_key_unique` ON `label_images` (`r2_key`);--> statement-breakpoint
CREATE INDEX `idx_label_images_cellar_barcode_created` ON `label_images` (`cellar_id`,`barcode`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_label_images_run` ON `label_images` (`analysis_run_id`);--> statement-breakpoint
CREATE INDEX `idx_label_images_cellar_hash` ON `label_images` (`cellar_id`,`sha256`);