import { appSecretProof } from './security.js';
const graphVersion = process.env.META_GRAPH_VERSION || 'v27.0';
const graph = `https://graph.facebook.com/${graphVersion}`;
export async function metaGet(path, token, params = {}) {
  const url = new URL(`${graph}/${path.replace(/^\//, '')}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  url.searchParams.set('access_token', token);
  if (process.env.META_APP_SECRET) url.searchParams.set('appsecret_proof', appSecretProof(token));
  const response = await fetch(url);
  const json = await response.json();
  if (!response.ok || json.error) {
    const error = new Error(json.error?.message || `Meta API error ${response.status}`);
    error.status = response.status;
    error.meta = json.error;
    throw error;
  }
  return json;
}
export async function fetchAll(path, token, params = {}) {
  let page = await metaGet(path, token, params);
  const rows = [...(page.data || [])];
  while (page.paging?.next) {
    const response = await fetch(page.paging.next);
    page = await response.json();
    if (!response.ok || page.error) throw new Error(page.error?.message || 'Meta pagination failed');
    rows.push(...(page.data || []));
  }
  return rows;
}
export async function getLongLivedToken(shortToken) {
  const url = new URL(`${graph}/oauth/access_token`);
  url.searchParams.set('grant_type', 'fb_exchange_token');
  url.searchParams.set('client_id', process.env.META_APP_ID);
  url.searchParams.set('client_secret', process.env.META_APP_SECRET);
  url.searchParams.set('fb_exchange_token', shortToken);
  const response = await fetch(url);
  const json = await response.json();
  if (!response.ok || json.error) throw new Error(json.error?.message || 'Meta token exchange failed');
  return json;
}
