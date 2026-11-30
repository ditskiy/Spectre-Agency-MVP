# Spectre Agency MVP

Agency reporting workspace prototype built with React, TypeScript, Vite and Recharts.

## Included
- Agency overview with spend, purchases, revenue and ROAS KPIs.
- E-commerce and Lead Generation project types.
- Project creation and monthly Lead Gen budget settings.
- Client report-link management UI (demo only).
- Performance trend chart and responsive layout.

## Important
This is a frontend prototype with illustrative data. Meta Ads is not connected. Client links are not yet protected by a backend and must not be shared with customers.

## Run
```bash
npm install
npm run dev
```

## Production roadmap
1. PostgreSQL persistence and admin authentication.
2. Meta OAuth with least-privilege `ads_read`, encrypted token storage.
3. Daily insights sync plus rolling 7-day refresh and retry logs.
4. Revocable opaque client share tokens, stored as hashes.
5. Client dashboard with date comparison, campaign tables and exports.
6. Tests, deployment configuration and monitoring.
