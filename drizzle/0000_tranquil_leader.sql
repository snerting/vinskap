CREATE TABLE `bottles` (
	`id` text PRIMARY KEY NOT NULL,
	`cellar_id` text NOT NULL,
	`vintage_id` text NOT NULL,
	`status` text DEFAULT 'available' NOT NULL,
	`added_by` text NOT NULL,
	`added_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`consumed_by` text,
	`consumed_at` text,
	`consumption_id` text,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vintage_id`) REFERENCES `wine_vintages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`added_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`consumed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bottles_status_check" CHECK("bottles"."status" IN ('available', 'consumed'))
);
--> statement-breakpoint
CREATE INDEX `idx_bottles_cellar_status_vintage` ON `bottles` (`cellar_id`,`status`,`vintage_id`);--> statement-breakpoint
CREATE TABLE `cellars` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `consumptions` (
	`id` text PRIMARY KEY NOT NULL,
	`cellar_id` text NOT NULL,
	`bottle_id` text NOT NULL,
	`user_id` text NOT NULL,
	`consumed_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`rating` integer,
	`note` text,
	`food_tags_json` text DEFAULT '[]' NOT NULL,
	`occasion_tags_json` text DEFAULT '[]' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bottle_id`) REFERENCES `bottles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "consumptions_rating_check" CHECK("consumptions"."rating" IS NULL OR ("consumptions"."rating" BETWEEN 1 AND 5))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_consumptions_bottle` ON `consumptions` (`bottle_id`);--> statement-breakpoint
CREATE INDEX `idx_consumptions_cellar_date` ON `consumptions` (`cellar_id`,`consumed_at`);--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`cellar_id` text NOT NULL,
	`email` text,
	`token_hash` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` text NOT NULL,
	`created_by` text NOT NULL,
	`accepted_by` text,
	`accepted_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`accepted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_hash_unique` ON `invitations` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_invitations_cellar_status` ON `invitations` (`cellar_id`,`status`);--> statement-breakpoint
CREATE TABLE `memberships` (
	`cellar_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL,
	`joined_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`cellar_id`, `user_id`),
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_memberships_user_id` ON `memberships` (`user_id`);--> statement-breakpoint
CREATE TABLE `product_lookup_cache` (
	`barcode` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`status` text NOT NULL,
	`payload_json` text NOT NULL,
	`fetched_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`cellar_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text DEFAULT 'burgundy' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_tags_cellar_name` ON `tags` (`cellar_id`,`name`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`display_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `wine_products` (
	`id` text PRIMARY KEY NOT NULL,
	`cellar_id` text NOT NULL,
	`barcode` text NOT NULL,
	`name` text NOT NULL,
	`producer` text,
	`wine_type` text DEFAULT 'red' NOT NULL,
	`country` text,
	`region` text,
	`grapes_json` text DEFAULT '[]' NOT NULL,
	`image_url` text,
	`data_source` text DEFAULT 'manual' NOT NULL,
	`source_url` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wine_products_cellar_barcode` ON `wine_products` (`cellar_id`,`barcode`);--> statement-breakpoint
CREATE TABLE `wine_tags` (
	`vintage_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`vintage_id`, `tag_id`),
	FOREIGN KEY (`vintage_id`) REFERENCES `wine_vintages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `wine_vintages` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`vintage_label` text NOT NULL,
	`drink_start` text,
	`drink_end` text,
	`drink_source` text DEFAULT 'estimate' NOT NULL,
	`drink_confidence` text DEFAULT 'low' NOT NULL,
	`drink_explanation` text,
	`drink_window_manual` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `wine_products`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_wine_vintages_product_vintage` ON `wine_vintages` (`product_id`,`vintage_label`);--> statement-breakpoint
CREATE INDEX `idx_wine_vintages_drink_end` ON `wine_vintages` (`drink_end`);