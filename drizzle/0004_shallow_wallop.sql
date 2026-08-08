ALTER TABLE `wine_vintages` ADD `food_pairings_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `serving_style` text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `serving_advice` text;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `aromas_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `flavors_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `tasting_note` text;