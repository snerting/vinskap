PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_bottles` (
	`id` text PRIMARY KEY NOT NULL,
	`cellar_id` text NOT NULL,
	`vintage_id` text NOT NULL,
	`status` text DEFAULT 'available' NOT NULL,
	`added_by` text NOT NULL,
	`added_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`purchase_date` text DEFAULT CURRENT_DATE NOT NULL,
	`price_nok_ore` integer DEFAULT 0 NOT NULL,
	`consumed_by` text,
	`consumed_at` text,
	`consumption_id` text,
	`removed_by` text,
	`removed_at` text,
	`removal_reason` text,
	FOREIGN KEY (`cellar_id`) REFERENCES `cellars`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vintage_id`) REFERENCES `wine_vintages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`added_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`consumed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`removed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bottles_status_check" CHECK("__new_bottles"."status" IN ('available', 'consumed', 'removed')),
	CONSTRAINT "bottles_removal_reason_check" CHECK("__new_bottles"."removal_reason" IS NULL OR "__new_bottles"."removal_reason" IN ('given_away', 'broken', 'other')),
	CONSTRAINT "bottles_removal_state_check" CHECK((
        "__new_bottles"."status" = 'removed'
        AND "__new_bottles"."removed_by" IS NOT NULL
        AND "__new_bottles"."removed_at" IS NOT NULL
        AND "__new_bottles"."removal_reason" IS NOT NULL
      ) OR (
        "__new_bottles"."status" <> 'removed'
        AND "__new_bottles"."removed_by" IS NULL
        AND "__new_bottles"."removed_at" IS NULL
        AND "__new_bottles"."removal_reason" IS NULL
      )),
	CONSTRAINT "bottles_purchase_date_check" CHECK(date("__new_bottles"."purchase_date") = "__new_bottles"."purchase_date"),
	CONSTRAINT "bottles_price_nok_ore_check" CHECK(typeof("__new_bottles"."price_nok_ore") = 'integer' AND "__new_bottles"."price_nok_ore" BETWEEN 0 AND 9999999)
);
--> statement-breakpoint
INSERT INTO `__new_bottles`("id", "cellar_id", "vintage_id", "status", "added_by", "added_at", "purchase_date", "price_nok_ore", "consumed_by", "consumed_at", "consumption_id") SELECT "id", "cellar_id", "vintage_id", "status", "added_by", "added_at", "purchase_date", "price_nok_ore", "consumed_by", "consumed_at", "consumption_id" FROM `bottles`;--> statement-breakpoint
DROP TABLE `bottles`;--> statement-breakpoint
ALTER TABLE `__new_bottles` RENAME TO `bottles`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_bottles_cellar_status_vintage` ON `bottles` (`cellar_id`,`status`,`vintage_id`);
