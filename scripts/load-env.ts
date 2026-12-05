import path from "node:path";
import { config } from "dotenv";

const result = config({ path: path.resolve(process.cwd(), ".env") });

if (result.error) {
  throw new Error(".env 파일을 불러오지 못했습니다. .env.example을 참고해 생성해 주세요.");
}

export function requireEnv(name: "DATABASE_URL" | "OPENAI_API_KEY") {
  const value = process.env[name];
  if (!value) throw new Error(`필수 환경 변수 ${name}이(가) 없습니다.`);
  return value;
}

