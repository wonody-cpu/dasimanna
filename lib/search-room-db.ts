import { randomBytes } from "node:crypto";
import { createSqliteDriver } from "./sqlite-driver";
import type { Pet } from "./rescue";
import type { z } from "zod";
import type { roomAction } from "./search-room";

type Action = z.infer<typeof roomAction>;
export type Room = { owner: string; family: string; reporter: string; pet: string; ai: number; revision: string; synced: string | null; error: string | null };
export const token = () => randomBytes(32).toString("base64url");
export const { database, transaction } = createSqliteDriver(`
    CREATE TABLE IF NOT EXISTS rooms (
      owner TEXT PRIMARY KEY, family TEXT UNIQUE NOT NULL, reporter TEXT UNIQUE NOT NULL,
      pet TEXT NOT NULL, ai INTEGER NOT NULL, revision TEXT NOT NULL, synced TEXT, error TEXT
    );
    CREATE TABLE IF NOT EXISTS records (
      owner TEXT REFERENCES rooms(owner) ON DELETE CASCADE, kind TEXT NOT NULL,
      id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(owner,kind,id)
    );
    CREATE TABLE IF NOT EXISTS job_lock (id INTEGER PRIMARY KEY, until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS notice_seen (scope TEXT, id TEXT, first_seen TEXT, day TEXT NOT NULL, PRIMARY KEY(scope,id));
    CREATE TABLE IF NOT EXISTS community (
      id TEXT PRIMARY KEY, parent TEXT REFERENCES community(id) ON DELETE CASCADE, kind TEXT NOT NULL,
      author TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL, author_hash TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS community_parent_date ON community(parent,created);
    CREATE TABLE IF NOT EXISTS community_accounts (
      id TEXT PRIMARY KEY, handle TEXT UNIQUE NOT NULL, nickname TEXT NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_rooms (
      owner TEXT PRIMARY KEY REFERENCES rooms(owner) ON DELETE CASCADE,
      account_id TEXT NOT NULL REFERENCES community_accounts(id) ON DELETE CASCADE,
      linked_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS neighborhood_alerts (
      account_id TEXT REFERENCES community_accounts(id) ON DELETE CASCADE, id TEXT,
      endpoint TEXT NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL, radius INTEGER NOT NULL,
      PRIMARY KEY(account_id,id)
    );
    CREATE TABLE IF NOT EXISTS community_sessions (
      token_hash TEXT PRIMARY KEY, account_id TEXT REFERENCES community_accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS community_login_limits (bucket TEXT PRIMARY KEY, window INTEGER NOT NULL, total INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS community_pets (
      id TEXT PRIMARY KEY, account_id TEXT REFERENCES community_accounts(id) ON DELETE CASCADE,
      name TEXT NOT NULL, species TEXT NOT NULL, breed TEXT NOT NULL, bio TEXT NOT NULL, photo TEXT NOT NULL, created TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS community_pet_details (
      pet_id TEXT PRIMARY KEY REFERENCES community_pets(id) ON DELETE CASCADE,
      profile TEXT NOT NULL, public INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS community_details (
      id TEXT PRIMARY KEY REFERENCES community(id) ON DELETE CASCADE,
      pet_id TEXT REFERENCES community_pets(id) ON DELETE SET NULL,
      room_owner TEXT REFERENCES rooms(owner) ON DELETE SET NULL,
      photo TEXT NOT NULL, region TEXT NOT NULL, observed TEXT NOT NULL, direction TEXT NOT NULL,
      latitude REAL, longitude REAL
    );
    CREATE TABLE IF NOT EXISTS community_flyers (
      post_id TEXT PRIMARY KEY REFERENCES community(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS community_post_meta (
      id TEXT PRIMARY KEY REFERENCES community(id) ON DELETE CASCADE,
      demo INTEGER NOT NULL DEFAULT 0, editorial INTEGER NOT NULL DEFAULT 0,
      price INTEGER, source_url TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS community_reactions (
      post_id TEXT REFERENCES community(id) ON DELETE CASCADE,
      account_id TEXT REFERENCES community_accounts(id) ON DELETE CASCADE,
      PRIMARY KEY(post_id, account_id)
    );
`);

export async function findRoom(key: string) {
  return await database().prepare("SELECT * FROM rooms WHERE owner=? OR family=? OR reporter=?")
    .get(key, key, key) as Room | undefined;
}

export async function createRoom(pet: Pet, ai: boolean) {
  const owner = token();
  await database().prepare("INSERT INTO rooms (owner,family,reporter,pet,ai,revision) VALUES (?,?,?,?,?,?)")
    .run(owner, token(), token(), JSON.stringify(pet), Number(ai), token());
  return owner;
}

export async function records<T>(owner: string, kind: string): Promise<Record<string, T>> {
  const rows = await database().prepare("SELECT id,value FROM records WHERE owner=? AND kind=?")
    .all(owner, kind) as { id: string; value: string }[];
  return Object.fromEntries(rows.map(({ id, value }) => [id, JSON.parse(value) as T]));
}

export const recordStatement = (owner: string, kind: string, id: string, value: unknown) => ({
  sql: "INSERT INTO records VALUES (?,?,?,?) ON CONFLICT(owner,kind,id) DO UPDATE SET value=excluded.value",
  args: [owner, kind, id, JSON.stringify(value)],
});

export async function put(owner: string, kind: string, id: string, value: unknown) {
  await database().batch([recordStatement(owner, kind, id, value)]);
}

export async function updateRoom(room: Room, input: Extract<Action, { action: "edit" }>) {
  const db = database();
  await transaction(async () => {
    const current = await findRoom(room.owner);
    if (!current) throw new Error("Room no longer exists.");
    const previous = JSON.parse(current.pet) as Pet;
    if (previous.species !== input.pet.species) {
      await db.prepare("DELETE FROM records WHERE owner=? AND kind IN ('notice','assessment','assessment-retry','alert','review','sighting')").run(room.owner);
    } else if (JSON.stringify(previous.photos) !== JSON.stringify(input.pet.photos)) {
      await db.prepare("DELETE FROM records WHERE owner=? AND kind IN ('assessment','assessment-retry')").run(room.owner);
    }
    if (previous.species !== input.pet.species || previous.breed !== input.pet.breed || previous.date !== input.pet.date || previous.time !== input.pet.time) {
      await db.prepare("DELETE FROM records WHERE owner=? AND kind='search-info'").run(room.owner);
    }
    await db.prepare("UPDATE rooms SET pet=?,ai=?,revision=?,synced=NULL,error=NULL WHERE owner=?")
      .run(JSON.stringify(input.pet), Number(input.ai), token(), room.owner);
  });
}
