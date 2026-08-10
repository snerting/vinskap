INSERT OR IGNORE INTO `tags` (`id`, `cellar_id`, `name`, `color`)
SELECT lower(hex(randomblob(16))), `p`.`cellar_id`, 'Skrukork', 'burgundy'
FROM `wine_vintages` `v`
JOIN `wine_products` `p` ON `p`.`id` = `v`.`product_id`
WHERE `v`.`screw_cap` = 1
  AND NOT EXISTS (
    SELECT 1 FROM `tags` `t`
    WHERE `t`.`cellar_id` = `p`.`cellar_id`
      AND lower(`t`.`name`) = lower('Skrukork')
  )
GROUP BY `p`.`cellar_id`;--> statement-breakpoint
INSERT OR IGNORE INTO `wine_tags` (`vintage_id`, `tag_id`)
SELECT `v`.`id`, (
  SELECT `t`.`id` FROM `tags` `t`
  WHERE `t`.`cellar_id` = `p`.`cellar_id`
    AND lower(`t`.`name`) = lower('Skrukork')
  ORDER BY `t`.`created_at`, `t`.`id`
  LIMIT 1
)
FROM `wine_vintages` `v`
JOIN `wine_products` `p` ON `p`.`id` = `v`.`product_id`
WHERE `v`.`screw_cap` = 1;--> statement-breakpoint
ALTER TABLE `wine_vintages` DROP COLUMN `screw_cap`;
