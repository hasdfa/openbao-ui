import { defineConfig } from "drizzle-kit";

// One schema and migrations folder per dialect: `pnpm db:generate` runs this for each.
const configs = {
  sqlite: defineConfig({ dialect: "sqlite", schema: "./lib/schema/sqlite.ts", out: "./drizzle/sqlite" }),
  postgresql: defineConfig({ dialect: "postgresql", schema: "./lib/schema/pg.ts", out: "./drizzle/pg" }),
  mysql: defineConfig({ dialect: "mysql", schema: "./lib/schema/mysql.ts", out: "./drizzle/mysql" }),
};

const dialect = process.env.DRIZZLE_DIALECT as keyof typeof configs;
if (!configs[dialect]) throw new Error("set DRIZZLE_DIALECT to sqlite, postgresql or mysql");

export default configs[dialect];
