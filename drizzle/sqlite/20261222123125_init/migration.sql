-- Edited: IF NOT EXISTS makes this the baseline for ui.db files created before Drizzle.
CREATE TABLE IF NOT EXISTS `config` (
	`key` text PRIMARY KEY,
	`json` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `labels` (
	`namespace` text NOT NULL,
	`scope` text NOT NULL,
	`ref` text NOT NULL,
	`label` text,
	`description` text,
	`color` text,
	`env_group` text,
	`updated_at` integer NOT NULL,
	CONSTRAINT `labels_pk` PRIMARY KEY(`namespace`, `scope`, `ref`)
);
