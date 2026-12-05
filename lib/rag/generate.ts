import { getOpenAI } from "@/lib/openai";

export async function generateRecommendation(userRequest: string, recipes: unknown[]) {
  const openai = getOpenAI();
  return openai.responses.create({
    model: "gpt-5-mini",
    instructions: "주어진 실제 레시피만 근거로 한국어 맞춤 추천을 작성하세요. 레시피에 없는 사실은 만들지 마세요.",
    input: `사용자 요청:\n${userRequest}\n\n검색된 레시피:\n${JSON.stringify(recipes)}`,
  });
}

