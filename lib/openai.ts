import OpenAI from "openai";
import { getServerEnv } from "@/lib/env";

export function getOpenAI() {
  return new OpenAI({ apiKey: getServerEnv().OPENAI_API_KEY });
}

