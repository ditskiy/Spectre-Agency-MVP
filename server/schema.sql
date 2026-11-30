CREATE TABLE IF NOT EXISTS meta_connections (
  id BIGSERIAL PRIMARY KEY,
  provider_user_id TEXT,
  provider_user_name TEXT,
  access_token_encrypted TEXT NOT NULL,
  token_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS meta_ad_accounts (
  id BIGSERIAL PRIMARY KEY,
  connection_id BIGINT NOT NULL REFERENCES meta_connections(id) ON DELETE CASCADE,
  ad_account_id TEXT NOT NULL UNIQUE,
  account_name TEXT NOT NULL,
  currency TEXT,
  timezone_name TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS meta_daily_insights (
  id BIGSERIAL PRIMARY KEY,
  ad_account_id TEXT NOT NULL,
  date_start DATE NOT NULL,
  date_stop DATE NOT NULL,
  campaign_id TEXT,
  campaign_name TEXT,
  spend NUMERIC(18, 4) NOT NULL DEFAULT 0,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  reach BIGINT NOT NULL DEFAULT 0,
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  action_values JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE NULLS NOT DISTINCT(ad_account_id, date_start, campaign_id)
);
CREATE INDEX IF NOT EXISTS idx_meta_insights_date ON meta_daily_insights(date_start);
CREATE INDEX IF NOT EXISTS idx_meta_insights_account_date ON meta_daily_insights(ad_account_id, date_start);
CREATE TABLE IF NOT EXISTS sync_runs (
  id BIGSERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running',
  accounts_processed INTEGER NOT NULL DEFAULT 0,
  rows_upserted INTEGER NOT NULL DEFAULT 0,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS projects (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  client_name TEXT NOT NULL,
  project_type TEXT NOT NULL CHECK (project_type IN ('E-commerce','Lead Generation')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Paused')),
  currency TEXT NOT NULL DEFAULT 'USD',
  target_roas NUMERIC(10,3),
  monthly_budget NUMERIC(18,2),
  timezone_name TEXT NOT NULL DEFAULT 'Europe/Kyiv',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS project_ad_accounts (
  project_id BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  ad_account_id TEXT NOT NULL REFERENCES meta_ad_accounts(ad_account_id) ON DELETE CASCADE,
  PRIMARY KEY(project_id, ad_account_id)
);
CREATE TABLE IF NOT EXISTS client_share_links (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS meta_oauth_states (
  state TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
