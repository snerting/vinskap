CREATE TABLE `bottle_tags` (
	`bottle_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`bottle_id`, `tag_id`),
	FOREIGN KEY (`bottle_id`) REFERENCES `bottles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT OR IGNORE INTO `bottle_tags` (`bottle_id`, `tag_id`)
SELECT b.`id`, wt.`tag_id`
FROM `bottles` b
JOIN `wine_tags` wt ON wt.`vintage_id` = b.`vintage_id`;
--> statement-breakpoint
CREATE INDEX `idx_bottle_tags_tag_id` ON `bottle_tags` (`tag_id`);
