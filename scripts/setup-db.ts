import { neon } from "@neondatabase/serverless";
import { requireEnv } from "./load-env";

const sql = neon(requireEnv("DATABASE_URL"));

await sql`CREATE EXTENSION IF NOT EXISTS vector`;
await sql`
  CREATE TABLE IF NOT EXISTS recipes (
    id bigint PRIMARY KEY,
    name text NOT NULL,
    minutes integer,
    contributor_id bigint,
    submitted date,
    tags text[] NOT NULL DEFAULT '{}',
    nutrition real[] NOT NULL DEFAULT '{}',
    n_steps integer,
    steps text[] NOT NULL DEFAULT '{}',
    description text,
    ingredients text[] NOT NULL DEFAULT '{}',
    n_ingredients integer,
    search_text text NOT NULL,
    embedding vector(1536),
    created_at timestamptz NOT NULL DEFAULT now()
  )
`;
await sql`CREATE INDEX IF NOT EXISTS recipes_minutes_idx ON recipes (minutes)`;
await sql`CREATE INDEX IF NOT EXISTS recipes_ingredients_idx ON recipes USING gin (ingredients)`;

console.log("Database schema is ready.");

