import { neon } from "@neondatabase/serverless";
import { getServerEnv } from "@/lib/env";

export function getDb() {
  return neon(getServerEnv().DATABASE_URL);
}

