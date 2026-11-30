import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { query, pool } from './db.js';
import { encryptSecret } from './security.js';
import { fetchAll, getLongLivedToken, metaGet } from './meta.js';

const app = express();
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(express.json({ limit: '100kb' }));
app.use((req,res,next) => {
  const origin = req.headers.origin;
  if (origin && process.env.APP_ORIGIN && origin === process.env.APP_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.get('/', (_req,res) => res.json({ service:'Spectre Agency API', status:'online', docs:'/api/health' }));
const graphVersion = process.env.META_GRAPH_VERSION || 'v27.0';
function safeEqual(a,b) {
  const left=Buffer.from(String(a)); const right=Buffer.from(String(b));
  return left.length===right.length && crypto.timingSafeEqual(left,right);
}
function sessionSignature(expires) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET || '').update(String(expires)).digest('hex');
}
function validSession(req) {
  if (!process.env.SESSION_SECRET) return false;
  const raw=req.headers.cookie || '';
  const part=raw.split(';').map(v=>v.trim()).find(v=>v.startsWith('spectre_session='));
  if (!part) return false;
  const [expires,signature]=decodeURIComponent(part.slice('spectre_session='.length)).split('.');
  return Number(expires)>Date.now() && safeEqual(signature || '',sessionSignature(expires));
}
app.post('/api/admin/login', (req,res) => {
  const password=process.env.ADMIN_PASSWORD || '';
  if (!password || !process.env.SESSION_SECRET) return res.status(503).json({error:'Admin login is not configured'});
  if (!safeEqual(req.body?.password || '',password)) return res.status(401).json({error:'Invalid credentials'});
  const expires=Date.now()+12*60*60*1000;
  const value=expires+'.'+sessionSignature(expires);
  res.setHeader('Set-Cookie',`spectre_session=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`);
  res.json({authenticated:true,expiresAt:new Date(expires).toISOString()});
});
app.post('/api/admin/logout',(_req,res)=>{
  res.setHeader('Set-Cookie','spectre_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
  res.json({loggedOut:true});
});
app.get('/api/admin/session',(req,res)=>res.json({authenticated:validSession(req)}));
const adminOnly = (req, res, next) => {
  if (validSession(req)) return next();
  const expected = process.env.ADMIN_API_KEY;
  if (!expected) return res.status(503).json({ error: 'Admin API is not configured' });
  if (!expected || !safeEqual(req.get('x-admin-key') || '',expected)) return res.status(401).json({ error: 'Unauthorized' });
  next();
};
const required = ['META_APP_ID','META_APP_SECRET','META_REDIRECT_URI','TOKEN_ENCRYPTION_KEY','DATABASE_URL','ADMIN_API_KEY'];
function configReady() { return required.every(k => Boolean(process.env[k])); }
app.get('/api/health', (_req,res) => res.json({ ok:true, service:'spectre-agency-api', metaConfigured:configReady() }));
app.post('/api/meta/connect', adminOnly, async (_req,res) => {
  if (!configReady()) return res.status(503).json({ error:'Meta integration environment is incomplete' });
  const state = crypto.randomBytes(32).toString('hex');
  await query('DELETE FROM meta_oauth_states WHERE expires_at < NOW()');
  await query('INSERT INTO meta_oauth_states(state,expires_at) VALUES($1,NOW()+INTERVAL \'10 minutes\')',[state]);
  const url = new URL(`https://www.facebook.com/${graphVersion}/dialog/oauth`);
  url.searchParams.set('client_id', process.env.META_APP_ID);
  url.searchParams.set('redirect_uri', process.env.META_REDIRECT_URI);
  url.searchParams.set('state', state);
  url.searchParams.set('scope', process.env.META_SCOPES || 'ads_read');
  url.searchParams.set('response_type','code');
  res.json({ authorizationUrl:url.toString(), expiresInSeconds:600 });
});
app.get('/api/meta/callback', async (req,res) => {
  try {
    const { code, state, error } = req.query;
    if (!code || !state) return res.status(400).send('Missing authorization code or state.');
    if (error) return res.status(400).send('Meta authorization was cancelled or denied.');
    const validState = await query('DELETE FROM meta_oauth_states WHERE state=$1 AND expires_at>NOW() RETURNING state',[String(state)]);
    if (!validState.rowCount) return res.status(400).send('Authorization state is invalid or expired. Return to Spectre and try again.');
    const tokenUrl = new URL(`https://graph.facebook.com/${graphVersion}/oauth/access_token`);
    tokenUrl.searchParams.set('client_id', process.env.META_APP_ID);
    tokenUrl.searchParams.set('client_secret', process.env.META_APP_SECRET);
    tokenUrl.searchParams.set('redirect_uri', process.env.META_REDIRECT_URI);
    tokenUrl.searchParams.set('code', String(code));
    const tokenResponse = await fetch(tokenUrl);
    const tokenJson = await tokenResponse.json();
    if (!tokenResponse.ok || tokenJson.error) throw new Error(tokenJson.error?.message || 'OAuth code exchange failed');
    const longToken = await getLongLivedToken(tokenJson.access_token);
    const user = await metaGet('me', longToken.access_token, { fields:'id,name' });
    const accounts = await fetchAll('me/adaccounts', longToken.access_token, { fields:'id,name,account_id,currency,timezone_name,account_status', limit:100 });
    const saved = await query(
      `INSERT INTO meta_connections(provider_user_id,provider_user_name,access_token_encrypted,token_expires_at)
       VALUES($1,$2,$3,NOW() + ($4 || ' seconds')::interval)
       RETURNING id`,
      [user.id,user.name,encryptSecret(longToken.access_token),Number(longToken.expires_in || 5184000)]
    );
    for (const account of accounts) {
      await query(
        `INSERT INTO meta_ad_accounts(connection_id,ad_account_id,account_name,currency,timezone_name,is_active)
         VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(ad_account_id) DO UPDATE SET connection_id=EXCLUDED.connection_id,account_name=EXCLUDED.account_name,currency=EXCLUDED.currency,timezone_name=EXCLUDED.timezone_name,is_active=EXCLUDED.is_active`,
        [saved.rows[0].id,String(account.account_id || account.id).replace(/^act_/,'') ,account.name || account.account_id,account.currency,account.timezone_name,Number(account.account_status) === 1]
      );
    }
    const origin = process.env.APP_ORIGIN || '/';
    res.redirect(`${origin.replace(/\/$/,'')}/?meta_connected=1`);
  } catch (e) {
    console.error('Meta OAuth callback failed:', e.message);
    res.status(500).send('Meta connection failed. Check server logs and Meta app configuration.');
  }
});

// Project administration. Share tokens are shown once; only SHA-256 hashes are stored.
const publicProject = row => ({
  id: row.id, name: row.name, clientName: row.client_name, type: row.project_type,
  status: row.status, currency: row.currency, targetRoas: row.target_roas,
  monthlyBudget: row.monthly_budget, timezone: row.timezone_name, createdAt: row.created_at
});
app.get('/api/projects', adminOnly, async (_req,res) => {
  const result = await query('SELECT * FROM projects ORDER BY created_at DESC');
  res.json({ projects: result.rows.map(publicProject) });
});
app.post('/api/projects', adminOnly, async (req,res) => {
  const { name, clientName, type, targetRoas, monthlyBudget, currency='USD', timezone='Europe/Kyiv' } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || !['E-commerce','Lead Generation'].includes(type)) {
    return res.status(400).json({ error:'Project name and valid project type are required' });
  }
  if (type === 'E-commerce' && (!Number.isFinite(Number(targetRoas)) || Number(targetRoas) < 0)) return res.status(400).json({error:'Valid target ROAS is required'});
  if (type === 'Lead Generation' && (!Number.isFinite(Number(monthlyBudget)) || Number(monthlyBudget) < 0)) return res.status(400).json({error:'Valid monthly budget is required'});
  const result = await query(
    `INSERT INTO projects(name,client_name,project_type,target_roas,monthly_budget,currency,timezone_name)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [name.trim(),String(clientName || name).trim(),type,type==='E-commerce'?Number(targetRoas):null,type==='Lead Generation'?Number(monthlyBudget):null,String(currency),String(timezone)]
  );
  res.status(201).json({ project:publicProject(result.rows[0]) });
});
app.patch('/api/projects/:id', adminOnly, async (req,res) => {
  const { status, targetRoas, monthlyBudget, name, clientName } = req.body || {};
  if (status && !['Active','Paused'].includes(status)) return res.status(400).json({error:'Invalid status'});
  const result = await query(
    `UPDATE projects SET
      name=COALESCE($2,name), client_name=COALESCE($3,client_name), status=COALESCE($4,status),
      target_roas=CASE WHEN project_type='E-commerce' AND $5::numeric IS NOT NULL THEN $5 ELSE target_roas END,
      monthly_budget=CASE WHEN project_type='Lead Generation' AND $6::numeric IS NOT NULL THEN $6 ELSE monthly_budget END,
      updated_at=NOW()
     WHERE id=$1 RETURNING *`,
    [req.params.id,name ?? null,clientName ?? null,status ?? null,targetRoas ?? null,monthlyBudget ?? null]
  );
  if (!result.rowCount) return res.status(404).json({error:'Project not found'});
  res.json({project:publicProject(result.rows[0])});
});
app.post('/api/projects/:id/share-link', adminOnly, async (req,res) => {
  const project = await query('SELECT id FROM projects WHERE id=$1',[req.params.id]);
  if (!project.rowCount) return res.status(404).json({error:'Project not found'});
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await query('UPDATE client_share_links SET revoked_at=NOW() WHERE project_id=$1 AND revoked_at IS NULL',[req.params.id]);
  await query('INSERT INTO client_share_links(project_id,token_hash) VALUES($1,$2)',[req.params.id,tokenHash]);
  res.status(201).json({token, url:`${process.env.APP_ORIGIN || ''}/report/${token}`});
});
app.post('/api/projects/:id/share-link/revoke', adminOnly, async (req,res) => {
  await query('UPDATE client_share_links SET revoked_at=NOW() WHERE project_id=$1 AND revoked_at IS NULL',[req.params.id]);
  res.json({revoked:true});
});
app.get('/api/client/report/:token', async (req,res) => {
  const tokenHash = crypto.createHash('sha256').update(String(req.params.token)).digest('hex');
  const result = await query(
    `SELECT p.* FROM client_share_links l JOIN projects p ON p.id=l.project_id
     WHERE l.token_hash=$1 AND l.revoked_at IS NULL AND p.status='Active' LIMIT 1`,
    [tokenHash]
  );
  if (!result.rowCount) return res.status(404).json({error:'Report link is invalid or revoked'});
  res.set('Cache-Control','no-store');
  res.json({project:publicProject(result.rows[0])});
});
app.get('/api/meta/accounts', adminOnly, async (_req,res) => {
  const result = await query(`SELECT ad_account_id,account_name,currency,timezone_name,is_active FROM meta_ad_accounts ORDER BY account_name`);
  res.json({ accounts:result.rows });
});
app.get('/api/meta/status', adminOnly, async (_req,res) => {
  const [accounts,runs] = await Promise.all([
    query('SELECT COUNT(*)::int AS count FROM meta_ad_accounts WHERE is_active=true'),
    query('SELECT started_at,finished_at,status,accounts_processed,rows_upserted,error_message FROM sync_runs ORDER BY id DESC LIMIT 1')
  ]);
  res.json({ connectedAccounts:accounts.rows[0].count,lastSync:runs.rows[0] || null });
});
let syncChild = null;
app.post('/api/meta/sync', adminOnly, (_req,res) => {
  if (syncChild && !syncChild.killed) return res.status(409).json({accepted:false,error:'A Meta sync is already running'});
  syncChild = spawn(process.execPath,['server/sync.js'],{cwd:process.cwd(),stdio:'inherit'});
  const startedAt = new Date().toISOString();
  syncChild.on('exit',(code,signal)=>{ console.log('Meta sync worker exited',{code,signal,startedAt}); syncChild=null; });
  res.status(202).json({accepted:true,startedAt,message:'Meta sync worker started'});
});
const port = Number(process.env.PORT || 8080);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required; refusing to start without persistent storage');
await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
console.log('Spectre database schema is ready.');
app.listen(port, () => console.log(`Spectre API listening on ${port}`));
process.on('SIGTERM', async()=>{ await pool.end(); process.exit(0); });
