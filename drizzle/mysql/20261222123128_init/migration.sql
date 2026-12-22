-- Edited: utf8mb4_bin keeps keys case-sensitive, as in SQLite.
CREATE TABLE `openbao_ui_config` (
	`key` varchar(700) PRIMARY KEY,
	`json` mediumtext NOT NULL,
	`updated_at` bigint NOT NULL
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
--> statement-breakpoint
CREATE TABLE `openbao_ui_labels` (
	`namespace` varchar(255) NOT NULL,
	`scope` varchar(32) NOT NULL,
	`ref` varchar(400) NOT NULL,
	`label` text,
	`description` text,
	`color` text,
	`env_group` text,
	`updated_at` bigint NOT NULL,
	CONSTRAINT PRIMARY KEY(`namespace`,`scope`,`ref`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
