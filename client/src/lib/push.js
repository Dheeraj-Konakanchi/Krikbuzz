import { api } from './api.js';

export const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const toBytes = (base64) => Uint8Array.from(atob(base64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Browsers can wait forever for their push service, so give up and say so. */
const within = (ms, promise) => Promise.race([promise, new Promise((resolve, reject) => {
  setTimeout(() => reject(new Error('Your browser’s notification service did not answer. Try again in a minute.')), ms);
})]);

export async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration?.pushManager.getSubscription() ?? null;
}

export async function enableAlerts(matchId) {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Notifications are blocked. Allow them for this site in your browser settings.');
  }
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) throw new Error('Alerts are not ready yet. Reload the page and try again.');
  const { publicKey } = await api(`/matches/${matchId}/push`);
  const subscription = await within(15_000, registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) }));
  const { endpoint, keys } = subscription.toJSON();
  await api(`/matches/${matchId}/push`, { method: 'POST', body: { endpoint, keys } });
}

export async function disableAlerts(matchId) {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await subscription.unsubscribe();
  await api(`/matches/${matchId}/push`, { method: 'DELETE', body: { endpoint: subscription.endpoint } });
}
