# NeuroDeploy

NeuroDeploy is an automated deployment-fix platform that monitors your Vercel deployments, analyzes build logs with AI, generates code fixes, validates them in an isolated Docker environment, and automatically opens Pull Requests on GitHub.

## 🚀 What Is Built

### Full-Stack Architecture
- **Frontend (React + Vite + TS)**: A beautiful, modern interface built with the Obsidian Flux design system. Features real-time job status polling, live AI diffs, and project management.
- **Backend (Express + Node + TS)**: A modular API service handling authentication, webhook ingestion, and job queuing.
- **Background Worker**: A BullMQ worker that executes the entire fix pipeline asynchronously.

### Features
- **JWT Authentication**: Secure user registration, login, and protected routes via middleware.
- **Credential Vault**: Secure storage for Vercel tokens, GitHub PATs, and AI Provider API keys.
- **Multiple AI Providers**: Seamless integration with Google Gemini, OpenAI, and Anthropic. Allows dynamic model switching from the dashboard.
- **Real-Time Tracking**: Polling endpoints allow the frontend to display live logs, repair status timelines, and AI-generated code diffs as the worker runs.
- **Automated Validation**: Spawns isolated Docker containers to test the AI-generated code patches before pushing to GitHub.

## 🏗️ Architecture

```mermaid
graph TB
    subgraph CLIENT_LAYER["🖥️ CLIENT LAYER"]
        Browser["📱 Browser Client<br/>React + Vite"]
        VercelWH["🔔 Vercel Webhooks<br/>Deployment Events"]
    end

    subgraph BACKEND["⚙️ BACKEND LAYER - Express.js"]
        Auth["🔐 Auth Service<br/>JWT + User Management"]
        UserAPI["👤 /api/user<br/>Credentials Vault"]
        VercelAPI["📊 /api/vercel<br/>Projects & Trigger"]
        JobStatus["📈 /api/jobs<br/>Progress & Logs"]
        SessionMgr["🔒 Session Manager<br/>Aggregator"]
    end

    subgraph QUEUE["📦 QUEUE LAYER - BullMQ + Redis"]
        RedisQueue["🔴 Redis Queue<br/>fix-project-queue"]
        DistLock["🔐 Distributed Lock<br/>neurodeploy:lock:repo<br/>Prevents concurrent workers"]
        Channel1["📡 Channel 1: Logs<br/>Redis Pub/Sub + RPUSH<br/>job:id:log (pub/sub)<br/>job:id:logs (history)"]
        Channel2["📊 Channel 2: Progress<br/>BullMQ Job Progress<br/>job.updateProgress()<br/>Structured state snapshot"]
    end

    subgraph WORKER["⚡ WORKER PROCESS - fixProjectWorker.ts"]
        WLoad["1️⃣ Load Credentials<br/>GitHub PAT, Vercel Token, AI Keys"]
        WClone["2️⃣ Clone Repository<br/>+ Acquire Distributed Lock"]
        WLogs["3️⃣ Fetch Build Logs<br/>from Vercel API"]
        WAI["4️⃣ Analyze with AI<br/>Gemini/OpenAI/Anthropic<br/>Root cause analysis"]
        WDiff["5️⃣ Generate Diff<br/>Create code patch"]
        WValidate["6️⃣ Docker Validation<br/>Isolated container test"]
        WPush["7️⃣ Push & Create PR<br/>GitHub automated fix"]
    end

    subgraph PERSISTENCE["💾 DATA LAYER - PostgreSQL"]
        Users["👥 Users Table<br/>auth_credentials"]
        Projects["📂 Projects Table<br/>vercel_project_info"]
        Jobs["📋 Jobs Table<br/>job_history, status"]
        Sessions["💬 Sessions Table<br/>chat_history, interview_data"]
    end

    subgraph EXTERNAL["🌐 EXTERNAL APIS"]
        Gemini["🤖 Google Gemini 2.5<br/>AI Fix Generation"]
        Github["🐙 GitHub API<br/>Clone, Push, PR Create"]
        Vercel["▲ Vercel API<br/>Deployment Logs"]
        Stripe["💳 Stripe<br/>Optional: Billing"]
    end

    subgraph VALIDATION["🧪 VALIDATION LAYER"]
        Docker["🐳 Docker Engine<br/>Build & Test Isolation"]
        BuildLog["📝 Build Output<br/>Test Result Capture"]
    end

    %% Data Flow - Request Path
    Browser -->|HTTP GET/POST| VercelAPI
    VercelWH -->|HTTP POST| VercelAPI
    VercelAPI -->|Authenticate| Auth
    VercelAPI -->|Enqueue Job| RedisQueue

    %% Worker Acquisition & Lock
    RedisQueue -->|Dequeue| WLoad
    WLoad -->|Acquire Lock| DistLock
    DistLock -->|Success or Conflict| WClone

    %% Worker Processing
    WLoad -->|Query| Projects
    WClone -->|Acquire Lock| DistLock
    WClone -->|Clone Repo| Github
    WLogs -->|Fetch Logs| Vercel
    
    %% Channel 1: Streaming Logs
    WLogs -->|publishLog() → PUBLISH + RPUSH| Channel1
    Channel1 -->|SUBSCRIBE + LRANGE| SessionMgr
    SessionMgr -->|SSE Stream| JobStatus
    JobStatus -->|Live Log Lines| Browser

    %% Channel 2: Progress & Results
    WAI -->|updateProgress()| Channel2
    WDiff -->|updateProgress() with diff| Channel2
    Channel2 -->|QueueEvents or job.progress| SessionMgr
    SessionMgr -->|Structured State| JobStatus
    JobStatus -->|Step, Diff, Reasoning, PR URL| Browser

    %% AI Analysis
    WAI -->|Prompt + Error Context| Gemini
    Gemini -->|Analysis & Fix Strategy| WDiff

    %% Validation
    WValidate -->|Build & Test| Docker
    Docker -->|Logs| BuildLog
    BuildLog -->|Results| WPush

    %% Push to GitHub
    WPush -->|Push Branch + PR| Github
    WPush -->|updateProgress(prUrl)| Channel2

    %% Persistence
    Auth -->|Write/Read| Users
    VercelAPI -->|Query| Projects
    WLoad -->|Write Progress| Jobs
    SessionMgr -->|Write History| Sessions

    %% Lock Release
    WPush -->|Release Lock| DistLock

    %% Styling
    classDef client fill:#6366f1,stroke:#4f46e5,color:#fff
    classDef backend fill:#0ea5e9,stroke:#0284c7,color:#fff
    classDef queue fill:#f59e0b,stroke:#d97706,color:#fff
    classDef worker fill:#10b981,stroke:#059669,color:#fff
    classDef db fill:#8b5cf6,stroke:#7c3aed,color:#fff
    classDef external fill:#ef4444,stroke:#dc2626,color:#fff
    classDef validation fill:#ec4899,stroke:#db2777,color:#fff

    class Browser,VercelWH client
    class Auth,UserAPI,VercelAPI,JobStatus,SessionMgr backend
    class RedisQueue,DistLock,Channel1,Channel2 queue
    class WLoad,WClone,WLogs,WAI,WDiff,WValidate,WPush worker
    class Users,Projects,Jobs,Sessions db
    class Gemini,Github,Vercel,Stripe external
    class Docker,BuildLog validation
```

### Data Channels Explained

**Channel 1: Real-Time Logs (Streaming)**
- **Mechanism**: Redis Pub/Sub + Redis List persistence
- **Purpose**: Stream live build/execution logs to frontend
- **Flow**: Worker publishes via `PUBLISH job:<id>:log` + `RPUSH job:<id>:logs` → Backend subscribes & replays → SSE to browser
- **Granularity**: Every log line (dozens per job)

**Channel 2: Job Progress & Results (State Snapshot)**
- **Mechanism**: BullMQ's built-in job progress tracking
- **Purpose**: Track job stage (cloning → analyzing → validating → PR created) + rich payloads (diff, AI reasoning, PR URL)
- **Flow**: Worker calls `job.updateProgress({step, diff, aiReasoning, prUrl})` → BullMQ stores & emits → Backend relays via QueueEvents or polling → Frontend UI stepper/diff viewer
- **Granularity**: Major stage transitions only (handful per job)

**Channel 3: Distributed Lock (Consensus)**
- **Mechanism**: Redis atomic SET with NX flag + Lua scripts for compare-and-set
- **Purpose**: Ensure only one worker processes a repo simultaneously (prevents clone/build race conditions)
- **Flow**: Worker acquires `neurodeploy:lock:repo:<owner>/<repo>` with TTL 5m → heartbeat renews every 30s → release with UUID verification
- **Key Detail**: UUID ensures a crashed/slow worker doesn't accidentally delete another worker's lock

## 📂 Repository Structure

```text
NeuroDeploy/
  backend/           (Express API, Prisma DB, BullMQ Worker)
    prisma/          (Postgres Schema)
    src/
    package.json
  frontend/          (React Vite App)
    src/
      components/    (UI Library)
      pages/         (Dashboard, Settings, FixDetails, Auth)
      api/           (JWT Client)
    package.json
```

## ⚡ Quick Start

### 1. Database & Services
Ensure you have **PostgreSQL** and **Redis** running locally.

### 2. Backend Setup
```bash
cd backend
npm install
npx prisma generate
npx prisma db push
```

Start the API Server:
```bash
npm run dev
```

Start the Worker Process:
```bash
npm run dev:worker
```

### 3. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
Navigate to `http://localhost:5173`. Register an account, go to **Settings**, and add your API keys to get started!

## 🔐 Environment Variables

### Backend (`backend/.env`)
- `PORT` (default 4000)
- `REDIS_URL` (default redis://127.0.0.1:6379)
- `DATABASE_URL` (PostgreSQL connection string)
- `JWT_SECRET` (For authentication signatures)

## 📌 Notes
- The worker uses Docker internally. The Docker daemon must be running on the host machine to validate builds.
- Vercel Webhook integration requires exposing your local server to the internet (e.g., via ngrok) or deploying to production.
