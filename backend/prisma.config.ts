import { defineConfig } from "prisma/config";
import { useDataDir } from "./src/lib/paths";

// The database lives in the data folder (see src/lib/paths.ts). Docker doesn't ship
// this file; its entrypoint sets DATABASE_URL from DATA_DIR instead.
// schema.prisma reads DATABASE_URL, so set it here for the CLI.
useDataDir();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  engine: "classic",
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
