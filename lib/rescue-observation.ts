import { database, transaction } from "./search-room-db";
import { koreaDay } from "./rescue-feed";
import type { Notice } from "./rescue";

export async function observeNotices(scope: string, notices: Notice[], now = Date.now()) {
  const db = database();
  const key = `feed-observed:${scope}`;
  const timestamp = new Date(now).toISOString();
  const day = koreaDay(now);
  const result = new Map<string, string>();
  await transaction(async () => {
    const before = Number((await db.prepare("SELECT value FROM settings WHERE key=?").get(key))?.value ?? 0);
    const continuous = before > 0 && now - before <= 10 * 60_000;
    const writes = notices.map((notice) => ({
      sql: "INSERT OR IGNORE INTO notice_seen VALUES (?,?,?,?)",
      args: [scope, notice.sourceId || notice.id, continuous && (!notice.noticeStart || notice.noticeStart === day) ? timestamp : null, day],
    }));
    await db.batch([
      ...writes,
      { sql: "INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", args: [key, String(now)] },
      { sql: "DELETE FROM notice_seen WHERE day<?", args: [koreaDay(now - 100 * 86_400_000)] },
    ]);
    if (!notices.length) return;
    const ids = notices.map((item) => item.sourceId || item.id);
    const rows = await db.prepare(`SELECT id,first_seen FROM notice_seen WHERE scope=? AND id IN (${ids.map(() => "?").join(",")})`).all(scope, ...ids);
    for (const row of rows) if (typeof row.id === "string" && typeof row.first_seen === "string") result.set(row.id, row.first_seen);
  });
  return notices.map((item) => ({ ...item, firstSeen: result.get(item.sourceId || item.id) }));
}
