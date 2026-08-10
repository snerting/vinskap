ALTER TABLE `wine_vintages` ADD `storage_advice` text;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `storage_temperature_min_c` real;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `storage_temperature_max_c` real;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `serving_temperature_min_c` real;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `serving_temperature_max_c` real;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `profile_source` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
UPDATE `wine_vintages`
SET `profile_source` = 'openai'
WHERE `product_id` IN (
  SELECT `id` FROM `wine_products` WHERE `data_source` IN ('openai_label', 'openai_cache')
)
AND (
  `serving_style` != 'unknown'
  OR `serving_advice` IS NOT NULL
  OR `tasting_note` IS NOT NULL
  OR `food_pairings_json` != '[]'
  OR `aromas_json` != '[]'
  OR `flavors_json` != '[]'
);
