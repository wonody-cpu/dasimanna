import { timingSafeEqual } from "node:crypto";
import { runRescueWorker } from "@/lib/rescue-worker";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const candidate = request.headers.get("authorization") ?? "";
  if (!secret) return new Response(null, { status: 503 });
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(candidate);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return new Response(null, { status: 401 });
  await runRescueWorker();
  return Response.json({ completed: true }, { headers: { "Cache-Control": "no-store" } });
}
