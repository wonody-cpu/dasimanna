export const logoutSignal = "dasimanna.logout.v1";

// Remove only this app's device credentials and saved case, never server records.
export function clearDeviceSearch(local: Storage, session: Storage) {
  for (const storage of [local, session]) {
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (key?.startsWith("dasimanna.") && key !== logoutSignal) storage.removeItem(key);
    }
  }
}

export async function disconnectDeviceNotifications() {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return;
  if ("pushManager" in registration) await (await registration.pushManager.getSubscription())?.unsubscribe();
  for (const notification of await registration.getNotifications()) notification.close();
}
