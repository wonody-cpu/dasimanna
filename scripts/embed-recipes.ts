import { neon } from "@neondatabase/serverless";
import OpenAI from "openai";
import { requireEnv } from "./load-env";

const db = neon(requireEnv("DATABASE_URL"));
const openai = new OpenAI({ apiKey: requireEnv("OPENAI_API_KEY") });
const batchSize = 100;

while (true) {
  const rows = await db`SELECT id, search_text FROM recipes WHERE embedding IS NULL LIMIT ${batchSize}`;
  if (rows.length === 0) break;

  const result = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: rows.map((row) => String(row.search_text)),
  });

  for (const [index, row] of rows.entries()) {
    const vector = `[${result.data[index].embedding.join(",")}]`;
    await db`UPDATE recipes SET embedding = ${vector}::vector WHERE id = ${row.id}`;
  }
  console.log(`Embedded ${rows.length} recipes.`);
}

