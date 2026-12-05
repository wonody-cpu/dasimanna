import { database } from "@/lib/search-room-db";

export async function GET() {
  try {
    await database().prepare("SELECT 1").get();
    return Response.json({ ready: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ready: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
