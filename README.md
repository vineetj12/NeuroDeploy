# NeuroDeploy

NeuroDeploy helps diagnose and repair failed Vercel deployments. It retrieves deployment logs, asks a configured AI model to propose a fix, validates the changes, and can open a pull request on GitHub.

## Features

- Connect Vercel projects and trigger a repair for a failed deployment.
- Analyze errors with Gemini, Anthropic, OpenAI, or DeepSeek models.
- Track repair progress, logs, proposed changes, and pull requests.
- Review repair history and analytics, compare AI models, and replay eligible failed jobs.
- Receive deployment events through a signed webhook.

## How it works

1. The React dashboard calls the Express API to list projects or start a repair.
2. The API adds work to a BullMQ queue backed by Redis.
3. A background worker fetches deployment details, analyzes the failure with the selected model, and validates its proposed changes.
4. On success, the worker can push a fix branch and create a GitHub pull request. The dashboard displays job progress and results.

PostgreSQL stores user, integration, and job data. Redis provides the worker queue and job updates.

## Requirements

- Node.js 20 or later and npm
- PostgreSQL
- Redis
- Git (used by the worker to access project repositories)

The worker's build-validation commands may require project-specific tools and dependencies. Docker is not required by the current validation pipeline.

## Run locally

### 1. Configure the backend

Create `backend/.env`:

```dotenv
DATABASE_URL=postgresql://postgres:password@localhost:5432/neurodeploy
REDIS_URL=redis://127.0.0.1:6379
JWT_SECRET=replace-this-with-a-long-random-secret

# Optional: fallback AI model for repair jobs
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash

# Optional: enables the AI fix-chat endpoint
ANTHROPIC_API_KEY=
FIX_CHAT_MODEL=claude-sonnet-4-20250514

# Optional: webhook verification secrets and deployed frontend origins
VERCEL_WEBHOOK_SECRET=
GITHUB_WEBHOOK_SECRET=
FRONTEND_ORIGIN=
```

Keep the same `JWT_SECRET` between restarts and deployments: it signs login tokens and is also used to encrypt saved integration and model credentials. Never commit `.env` files or real credentials.

Install dependencies, generate the Prisma client, and apply the database schema:

```bash
cd backend
npm install
npx prisma generate
npx prisma db push
```

Run the API and worker in separate terminals:

```bash
# Terminal 1 — from backend/
npm run dev
```

```bash
# Terminal 2 — from backend/
npm run dev:worker
```

The API listens on port `4000` by default. Its health endpoint is `http://localhost:4000/health`.

### 2. Run the frontend

```bash
cd frontend
npm install
npm run dev
```

Open the Vite URL shown in the terminal (normally `http://localhost:5173`). In the dashboard, register an account, then open **Settings** to add your Vercel and GitHub credentials and configure an AI model and its API key. The frontend proxies `/api` requests to `http://localhost:4000` during development.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string used by Prisma. |
| `REDIS_URL` | Yes | Redis connection for the API and worker; defaults to `redis://127.0.0.1:6379`. |
| `JWT_SECRET` | Yes | Secret for authentication tokens and encryption of saved credentials. Set a strong value and keep it stable. |
| `PORT` | No | API port; defaults to `4000`. |
| `GEMINI_API_KEY` | No | Fallback Gemini key for repair jobs when no user model key is available. |
| `GEMINI_MODEL` | No | Fallback Gemini model; defaults to `gemini-2.5-flash`. |
| `ANTHROPIC_API_KEY` | No | Anthropic key used by the fix-chat endpoint. |
| `FIX_CHAT_MODEL` | No | Fix-chat model; defaults to `claude-sonnet-4-20250514`. |
| `VERCEL_WEBHOOK_SECRET` | No | Secret used to verify Vercel webhook signatures. |
| `GITHUB_WEBHOOK_SECRET` | No | Secret used to verify GitHub webhook signatures. |
| `FRONTEND_ORIGIN` | No | Comma-separated allowed browser origins for a deployed frontend. |
| `VITE_API_BASE` | No | Frontend API base URL; defaults to `/api`. |

Integration credentials and per-user AI model keys can be managed in **Settings** instead of using the server-side fallback keys. Configure webhook secrets either in the environment or in Settings before enabling webhooks.

## Docker Compose

The provided `docker-compose.yml` runs the API, worker, and frontend containers, but does not include PostgreSQL or Redis. Provide those services and configure the backend's database, Redis, and authentication environment variables before using Compose; the checked-in Compose file is a starting point, not a complete standalone stack.

## Repository layout

```text
backend/     Express API, Prisma schema, BullMQ queue and worker
frontend/    React + TypeScript dashboard built with Vite
docker-compose.yml
```

## Development commands

| Directory | Command | Description |
| --- | --- | --- |
| `backend/` | `npm run dev` | Start the API with watch mode. |
| `backend/` | `npm run dev:worker` | Start the background worker with watch mode. |
| `frontend/` | `npm run dev` | Start the Vite development server. |
| `frontend/` | `npm run build` | Type-check and build the frontend. |
| `frontend/` | `npm run lint` | Run ESLint on the frontend. |
