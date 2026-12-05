import { database } from "./search-room-db";
import { distanceKm, type Point } from "./community";
import { sendPushEndpoint } from "./rescue-push";

export async function notifyNeighborhood(point: Point, author: string) {
  const watches = await database().prepare("SELECT * FROM neighborhood_alerts WHERE account_id<>?").all(author);
  const nearby = watches.filter((watch) => distanceKm(point, [Number(watch.latitude), Number(watch.longitude)]) <= Number(watch.radius));
  const endpoints = new Map(nearby.map((watch) => [String(watch.endpoint), String(watch.id)]));
  await Promise.allSettled([...endpoints].map(async ([endpoint, id]) => {
    const status = await sendPushEndpoint(endpoint);
    if (status === 404 || status === 410) await database().prepare("DELETE FROM neighborhood_alerts WHERE id=?").run(id);
  }));
}
