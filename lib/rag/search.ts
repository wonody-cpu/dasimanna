import { getDb } from "@/lib/db";
import { getOpenAI } from "@/lib/openai";

export type RecipeSearchInput = {
  query: string;
  maxMinutes?: number;
  excludedIngredients?: string[];
  limit?: number;
};

export async function searchRecipes(input: RecipeSearchInput) {
  const openai = getOpenAI();
  const db = getDb();
  const embedding = await openai.embeddings.create({ model: "text-embedding-3-small", input: input.query });
  const vector = `[${embedding.data[0].embedding.join(",")}]`;
  const excluded = input.excludedIngredients ?? [];

  return db`
    SELECT id, name, minutes, ingredients, steps, description,
           1 - (embedding <=> ${vector}::vector) AS similarity
    FROM recipes
    WHERE (${input.maxMinutes ?? null}::int IS NULL OR minutes <= ${input.maxMinutes ?? null})
      AND NOT (ingredients && ${excluded}::text[])
    ORDER BY embedding <=> ${vector}::vector
    LIMIT ${input.limit ?? 8}
  `;
}

