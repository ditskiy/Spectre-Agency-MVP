import 'dotenv/config';
import { pool, query } from './db.js';
import { decryptSecret } from './security.js';
import { fetchAll } from './meta.js';

const shiftDate = (value, days) => { const d=new Date(value+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); };
const yesterdayInZone = zone => new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()-24*60*60*1000));
const run = await query(`INSERT INTO sync_runs(status) VALUES('running') RETURNING id`);
let accountsProcessed = 0, rowsUpserted = 0;
try {
  const accounts = await query(`SELECT a.ad_account_id,a.account_name,a.timezone_name,c.access_token_encrypted
    FROM meta_ad_accounts a JOIN meta_connections c ON c.id=a.connection_id
    WHERE a.is_active=true`);
  for (const account of accounts.rows) {
    const until = yesterdayInZone(account.timezone_name || 'Europe/Kyiv');
    const since = shiftDate(until,-6);
    const token = decryptSecret(account.access_token_encrypted);
    const rows = await fetchAll(`act_${String(account.ad_account_id).replace(/^act_/, '')}/insights`,token,{
      level:'campaign',
      time_increment:1,
      time_range:JSON.stringify({since,until}),
      fields:'account_id,campaign_id,campaign_name,date_start,date_stop,spend,impressions,clicks,reach,actions,action_values',
      limit:500
    });
    for (const row of rows) {
      await query(`INSERT INTO meta_daily_insights(ad_account_id,date_start,date_stop,campaign_id,campaign_name,spend,impressions,clicks,reach,actions,action_values,raw,synced_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,NOW())
        ON CONFLICT(ad_account_id,date_start,campaign_id) DO UPDATE SET
        date_stop=EXCLUDED.date_stop,campaign_name=EXCLUDED.campaign_name,spend=EXCLUDED.spend,
        impressions=EXCLUDED.impressions,clicks=EXCLUDED.clicks,reach=EXCLUDED.reach,
        actions=EXCLUDED.actions,action_values=EXCLUDED.action_values,raw=EXCLUDED.raw,synced_at=NOW()`,
        [account.ad_account_id,row.date_start,row.date_stop,row.campaign_id || null,row.campaign_name || null,
         Number(row.spend || 0),Number(row.impressions || 0),Number(row.clicks || 0),Number(row.reach || 0),
         JSON.stringify(row.actions || []),JSON.stringify(row.action_values || []),JSON.stringify(row)]);
      rowsUpserted++;
    }
    accountsProcessed++;
  }
  await query(`UPDATE sync_runs SET status='success',finished_at=NOW(),accounts_processed=$1,rows_upserted=$2 WHERE id=$3`,[accountsProcessed,rowsUpserted,run.rows[0].id]);
  console.log(`Meta sync complete: ${accountsProcessed} accounts, ${rowsUpserted} rows`);
} catch (error) {
  await query(`UPDATE sync_runs SET status='failed',finished_at=NOW(),accounts_processed=$1,rows_upserted=$2,error_message=$3 WHERE id=$4`,[accountsProcessed,rowsUpserted,String(error.message).slice(0,2000),run.rows[0].id]);
  console.error('Meta sync failed:',error);
  process.exitCode=1;
} finally {
  await pool.end();
}
