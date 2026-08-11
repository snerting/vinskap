ALTER TABLE `wine_products` ADD `ai_manual_fields_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `wine_vintages` ADD `ai_manual_fields_json` text DEFAULT '[]' NOT NULL;