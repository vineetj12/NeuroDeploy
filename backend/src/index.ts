import express from 'express';
import { FRONTEND_ORIGIN, port } from './envdata/data.js';
import {vercelRouter} from './router/vercel.js';
import {userRouter} from './router/user.js';
import {analyticsRouter} from './router/analytics.js';
import {deadLetterRouter} from './router/deadLetter.js';
import {fixChatRouter} from './router/fixChat.js';
import {fixHistoryRouter} from './router/fixHistory.js';
import {benchmarkRouter} from './router/benchmark.js';
import { handleVercelWebhook } from './controller/vercel/webhook/handler.js';
import { verifyGitHubSignature, verifyVercelSignature } from './lib/webhookAuth.js';
import { GITHUB_WEBHOOK_SECRET, VERCEL_WEBHOOK_SECRET } from './envdata/data.js';
import { getWebhookSecrets } from './services/credential.service.js';
const app = express();

const allowedOrigins = new Set(
  FRONTEND_ORIGIN
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)
);

app.use((req, res, next) => {
  const origin = req.headers.origin as string | undefined;
  if (allowedOrigins.size === 0) {
    res.setHeader("Access-Control-Allow-Origin", "*");
  } else if (origin && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }

  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  next();
});

// Global request logger
app.use((req, res, next) => {
  const start = Date.now();
  console.log(`[REQ] ${req.method} ${req.originalUrl}`);
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`[RES] ${req.method} ${req.originalUrl} → ${res.statusCode} (${duration}ms)`);
  });
  next();
});

app.post("/api/vercel/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const rawBody = req.body as Buffer;
  if (!rawBody || !Buffer.isBuffer(rawBody)) {
    res.status(400).json({ ok: false, error: "Missing raw body" });
    return;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    res.status(400).json({ ok: false, error: "Invalid JSON payload" });
    return;
  }

  const githubSig = req.headers["x-hub-signature-256"] as string | undefined;
  const vercelSig = req.headers["x-vercel-signature"] as string | undefined;

  if (githubSig) {
    let verified = false;
    if (GITHUB_WEBHOOK_SECRET) {
      verified = verifyGitHubSignature(rawBody, githubSig, GITHUB_WEBHOOK_SECRET);
    } else {
      const secrets = await getWebhookSecrets("GITHUB");
      verified = secrets.some((secret) => verifyGitHubSignature(rawBody, githubSig, secret));
    }

    if (!verified) {
      res.status(401).json({ ok: false, error: "Invalid GitHub signature" });
      return;
    }
  }

  if (vercelSig) {
    let verified = false;
    if (VERCEL_WEBHOOK_SECRET) {
      verified = verifyVercelSignature(rawBody, vercelSig, VERCEL_WEBHOOK_SECRET);
    } else {
      const secrets = await getWebhookSecrets("VERCEL");
      verified = secrets.some((secret) => verifyVercelSignature(rawBody, vercelSig, secret));
    }

    if (!verified) {
      res.status(401).json({ ok: false, error: "Invalid Vercel signature" });
      return;
    }
  }

  if (!githubSig && !vercelSig) {
    res.status(401).json({ ok: false, error: "Missing webhook signature" });
    return;
  }

  try {
    req.body = payload as any;
    await handleVercelWebhook(req, res);
  } catch (error) {
    console.error("[vercel] Error handling webhook:", error);
    res.status(500).json({ error: "Failed to handle webhook" });
  }
});

app.use(express.json());

app.use("/api/user", userRouter);
app.use("/api/vercel",vercelRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/dead-letter", deadLetterRouter);
app.use("/api", fixChatRouter);
app.use("/api", fixHistoryRouter);
app.use("/api", benchmarkRouter);
app.get("/api/health",(req,res)=>{res.send("server is running");})
app.get("/health",(req,res)=>{res.send("server is running");})
app.listen(port, () => {
  console.log(`app listening at ${port}`);
});