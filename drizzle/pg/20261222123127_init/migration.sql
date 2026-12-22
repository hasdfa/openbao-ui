CREATE TABLE "openbao_ui_config" (
	"key" text PRIMARY KEY,
	"json" text NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "openbao_ui_labels" (
	"namespace" text,
	"scope" text,
	"ref" text,
	"label" text,
	"description" text,
	"color" text,
	"env_group" text,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "openbao_ui_labels_pkey" PRIMARY KEY("namespace","scope","ref")
);
