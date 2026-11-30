# Spectre Agency

Agency reporting workspace MVP for Meta Ads reporting.

## Current implementation
- React + TypeScript + Vite dashboard.
- Portfolio overview with spend, purchase, revenue and ROAS cards.
- E-commerce and Lead Generation project types.
- Project creation with target ROAS or monthly Lead Gen budget.
- Client-link management interface (demo only).
- Responsive layout and performance trend visualization.
- GitHub Actions build workflow.
- Express API service with Meta OAuth endpoints, encrypted token storage helpers, account discovery and sync runner.
- PostgreSQL schema and migration runner.

## Run locally
```bash
npm install
npm run dev
```

## Important status
The current deployment is an **early-stage prototype**. The API service is deployed, but the product is not yet production-ready:
- Meta Marketing API OAuth is not connected and the database is not yet wired into the running service.
- Project records and client links are still demo-only.
- Client report links are demo placeholders and are not access-controlled. Do not share them with clients.
- Date filters and charts are currently presentation-level demo UI, not backed by queried historical data.

## Configuration required for live Meta integration
A Meta Developer App must be created and configured by the account owner. The following secrets will be required in the deployment environment (never commit real values):
- `META_APP_ID`
- `META_APP_SECRET`
- `META_REDIRECT_URI`
- `DATABASE_URL`
- `TOKEN_ENCRYPTION_KEY` (64 hex characters)
- `ADMIN_API_KEY`
- `APP_ORIGIN`
- `SESSION_SECRET`

The Meta account owner must complete OAuth consent for the relevant ad accounts. The app should request read-only permissions such as `ads_read`, subject to Meta App Review and account eligibility.

## Planned backend milestones
1. Add server-side authentication and PostgreSQL persistence.
2. Store client share tokens as hashes; support revocation and regeneration.
3. Implement Meta OAuth, account selection and encrypted token storage.
4. Sync daily insights at 06:00 and refresh the rolling last 7 days to accommodate attribution revisions.
5. Store daily campaign/ad set/ad insights and sync logs.
6. Add client-scoped report pages, date comparisons and exports.
7. Add deployment, migrations, tests and monitoring.

## Data and KPI rules
- E-commerce: spend, purchases, purchase value, ROAS, CPA and average order value.
- Lead Generation: monthly budget, actual month-to-date spend, remaining budget and utilization.
- Lead Gen monthly budget is a project setting. It rolls over on the first calendar day in the project's timezone; historical spend remains stored by date.
- Website funnel events such as ViewContent, AddToCart and InitiateCheckout are not guaranteed by Ads Insights alone; they require suitable Pixel/CAPI or analytics instrumentation.
