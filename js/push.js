import * as api from './api.js';
export const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
const sub = async () => supported ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;
const register = s => { const j = s.toJSON(); return api.rpc('push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth }); };
export const active = async () => supported && Notification.permission === 'granted' && !!await sub();

export async function enable() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Nachrichten sind für diese Seite blockiert. Erlaube sie in den Einstellungen deines Browsers oder Handys.');
  const { key } = await api.fn('nachrichten', { action: 'key' });
  if (!key) throw new Error('Nachrichten sind auf dem Server noch nicht eingerichtet.');
  const reg = await navigator.serviceWorker.ready;
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  await register(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) }));
}
export async function disable() {
  const s = await sub(); if (!s) return;
  await api.rpc('push_unsubscribe', { p_endpoint: s.endpoint }).catch(() => {});
  await s.unsubscribe();
}
// Einmal pro Start: Gerät dem angemeldeten Konto zuordnen (z. B. nach einer Wiederherstellung)
let done = false;
export async function refresh() { if (done) return; done = true; if (await active()) await register(await sub()); }
export const kick = () => { api.fn('nachrichten', {}).catch(() => {}); };
