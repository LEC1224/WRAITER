import { providerStorage } from '../provider-storage.js';

let requestUser = null, requestSession = null, providerEnabled = false;
const transport = providerStorage(rawRequest,(...args)=>fetch(...args));
export function setProviderStorage(enabled) { providerEnabled = enabled === true; }
export function manageProviderStorage(action,input) {
  return transport.manage(action,input,requestUser,{expectedUser:requestUser,expectedSession:requestSession});
}
export function setRequestSession(tag) { requestSession = typeof tag === 'string' && tag ? tag : null; }
export const getRequestSession = () => requestSession;
export function setRequestUser(userId) { requestUser = typeof userId === 'string' && userId ? userId : null; }
export function request(path,options={}) {
  const expectedUser = options.expectedUser === undefined ? requestUser : options.expectedUser;
  const expectedSession = options.expectedSession === undefined ? requestSession : options.expectedSession;
  return transport.dispatch(path,{...options,expectedUser,expectedSession},expectedUser,providerEnabled);
}
async function rawRequest(path, { method = 'GET', body, signal, storageId, checkPlain = false, expectedUser = requestUser, expectedSession = requestSession } = {}) {
  if (checkPlain && body?.sealed && method !== 'GET') {
    // A tab can outlive a storage change on another device. Check the current
    // mode before transmitting even a transport-wrapped unencrypted draft.
    await request('/api/storage/check', { storageId, signal, expectedUser, expectedSession });
  }
  const response = await fetch(path, { method, credentials: 'same-origin', headers: { 'X-Wraiter-Request': '1', 'X-Wraiter-Vault-Version': '3', 'X-Wraiter-Storage-Version': '1', 'X-Wraiter-Provider-Storage': '1', ...(storageId && { 'X-Wraiter-Storage': storageId }), ...(expectedUser ? { 'X-Wraiter-User': expectedUser } : {}), ...(expectedSession ? { 'X-Wraiter-Session': expectedSession } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal });
  let value;
  try { value = await response.json(); } catch { value = {}; }
  if (!response.ok) { const error = new Error(typeof value.error === 'string' ? value.error : value.error?.message || value.message || `Request failed (${response.status}).`); error.status = response.status; error.details = value; error.code = value.code; if (response.status === 409 && value.code === 'ACCOUNT_CHANGED' && expectedUser === requestUser && expectedSession === requestSession) window.dispatchEvent(new CustomEvent('wraiter-account-changed', { detail: error.message })); if (response.status === 401 && expectedUser === requestUser && expectedSession === requestSession && (!path.startsWith('/api/auth/') || /\/auth\/(me|logout)$/.test(path))) window.dispatchEvent(new CustomEvent('wraiter-session-expired', { detail: 'Your sign-in expired. Sign in again.' })); throw error; }
  return value;
}
export function formatBytes(bytes) {
  if (bytes >= 1e9) return `${Number((bytes / 1e9).toFixed(2))} GB`;
  if (bytes >= 1e6) return `${Number((bytes / 1e6).toFixed(1))} MB`;
  if (bytes >= 1e3) return `${Math.ceil(bytes / 1e3)} KB`;
  return `${bytes} B`;
}
export function download(data, name, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([data], { type })), anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export const filename = title => String(title || 'Untitled manuscript').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 160);
