import router from "express";
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Redis } from "ioredis";
import { encode } from "gpt-tokenizer";
import { prisma } from "../PrismaClientManager/index.ts";
import { authMiddleware, type AuthenticatedRequest } from "../middleware/auth.middleware.ts";
import { REDIS_URL } from "../envdata/data.ts";
import { getUserGithubToken, getUserVercelToken } from "../services/credential.service.ts";
import { decryptSecretSafe } from "../lib/security.ts";
import { fetchProjectById } from "../controller/vercel/vercel.ts";
import { cloneProjectRepository } from "../worker/lib/git.ts";
import { buildContextBudget, type DeploymentDiff } from "../worker/contextBudget.ts";
import { askSelectedModelForFix } from "../worker/lib/ai.ts";
import { applyGeminiChanges } from "../worker/lib/repo.ts";
import { validateWithBuildPlan } from "../worker/lib/buildValidation.ts";
import type { SelectedModelRuntime, WorkerRuntimeCredentials } from "../worker/lib/types.ts";

const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null });

export type BenchmarkResult = {
  model: string;
  provider: string;
  patches: unknown[] | null;
  dockerPassed: boolean | null;
  syntaxValid: boolean;
  tokensUsed: number;
  latencyMs: number;
  costUsd: number;
  critiqueScore: number | null;
  errorReason: string | null;
};

export const benchmarkRouter = router.Router();

benchmarkRouter.post("/benchmark/run", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const jobId = req.body?.jobId as string | undefined;

  if (!jobId) {
    res.status(400).json({ error: "jobId is required" });
    return;
  }

  const job = await prisma.fixJob.findFirst({ where: { id: jobId, userId } });
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }

  const modelKeys = await prisma.userModelKey.findMany({
    where: { userId },
    include: { model: true },
  });

  const models = modelKeys
    .filter((entry) => entry.model && entry.model.isActive)
    .map((entry) => ({
      id: entry.modelId,
      name: entry.model?.name ?? "unknown",
      provider: entry.model?.provider ?? "OTHER",
      apiKey: decryptSecretSafe(entry.apiKey),
    }))
    .filter((entry) => !!entry.apiKey);

  if (models.length < 2) {
    res.status(400).json({ error: "Configure at least 2 AI models to benchmark" });
    return;
  }

  const benchmarkId = randomUUID();

  await prisma.benchmarkRun.create({
    data: {
      id: benchmarkId,
      userId,
      jobId,
      modelIds: models.map((model) => model.id),
      status: "RUNNING",
    },
  });

  res.json({ benchmarkId, modelCount: models.length });

  setImmediate(() => {
    void runBenchmarkAsync(benchmarkId, job, models, userId).catch((error) => {
      console.error("[benchmark] failed run:", error);
    });
  });
});

benchmarkRouter.get("/benchmark/:benchmarkId", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const benchmarkId = req.params.benchmarkId as string;

  const run = await prisma.benchmarkRun.findFirst({ where: { id: benchmarkId, userId } });
  if (!run) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  res.json({
    ...run,
    results: Array.isArray(run.resultsJson) ? run.resultsJson : [],
  });
});

benchmarkRouter.get("/benchmark/:benchmarkId/stream", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const benchmarkId = req.params.benchmarkId as string;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders?.();

  const sub = redis.duplicate();
  await sub.subscribe(`benchmark:${benchmarkId}:done`);

  sub.on("message", (_channel, msg) => {
    res.write(`data: ${msg}\n\n`);
    sub.unsubscribe();
    res.end();
  });

  req.on("close", () => {
    sub.unsubscribe();
    sub.quit();
  });
});

async function runBenchmarkAsync(
  benchmarkId: string,
  job: any,
  models: Array<{ id: string; name: string; provider: string; apiKey: string | null }>,
  userId: string
): Promise<void> {
  const [vercelToken, githubToken] = await Promise.all([
    getUserVercelToken(userId),
    getUserGithubToken(userId),
  ]);

  const project = await fetchProjectById(job.projectId, vercelToken);
  const cloneResult = await cloneProjectRepository(`benchmark-${benchmarkId}`, project, githubToken);
  const baseRepoDir = cloneResult.repoDir;

  const patches = Array.isArray(job.patchJson) ? (job.patchJson as any[]) : [];
  const diff: DeploymentDiff = {
    changedFiles: patches
      .map((entry: any) => (entry?.path ? { filename: String(entry.path) } : null))
      .filter((entry): entry is { filename: string } => !!entry),
  };

  const snapshotCache = new Map<string, string>();
  const buildSnapshot = async (modelName: string): Promise<string> => {
    const cached = snapshotCache.get(modelName);
    if (cached) return cached;
    const ranked = await buildContextBudget(baseRepoDir, job.errorMessage ?? "", diff, modelName);
    const snapshot = ranked.map((file) => `\n--- FILE: ${file.path} ---\n${file.content}\n`).join("\n");
    snapshotCache.set(modelName, snapshot);
    return snapshot;
  };

  const results = await Promise.allSettled(
    models.map(async (model): Promise<BenchmarkResult> => {
      const start = Date.now();
      let patchesResult: unknown[] | null = null;
      let dockerPassed: boolean | null = null;
      let critiqueScore: number | null = null;
      let errorReason: string | null = null;
      let syntaxValid = false;
      let tokensUsed = 0;

      try {
        const repoSnapshot = await buildSnapshot(model.name);
        const runtime: WorkerRuntimeCredentials = {
          githubToken,
          vercelToken,
          model: {
            provider: model.provider as SelectedModelRuntime["provider"],
            modelName: model.name,
            apiKey: model.apiKey || "",
          },
        };

        const aiFix = await askSelectedModelForFix({
          repoSnapshot,
          deploymenterrro: job.errorMessage ?? "",
          project,
          runtime,
        });

        patchesResult = aiFix.files ?? [];
        syntaxValid = Array.isArray(patchesResult) && patchesResult.length > 0;
        tokensUsed = estimateTokens(repoSnapshot) + estimateTokens(JSON.stringify(aiFix));

        if (Array.isArray(patchesResult) && patchesResult.length > 0) {
          const tempDir = await mkdtemp(join(tmpdir(), `benchmark-${benchmarkId}-${model.id}-`));
          await cp(baseRepoDir, tempDir, { recursive: true });
          await applyGeminiChanges(tempDir, patchesResult as any);
          const validation = await validateWithBuildPlan({
            repoDir: tempDir,
            project,
            repoSnapshot,
            runtime,
          });
          dockerPassed = validation.ok;
          await rm(tempDir, { recursive: true, force: true });
        } else {
          dockerPassed = false;
        }
      } catch (error: any) {
        errorReason = error?.message ?? "Benchmark run failed";
      }

      const latencyMs = Date.now() - start;
      const costUsd = estimateCostUsd(model.provider, tokensUsed);

      return {
        model: model.name,
        provider: model.provider,
        patches: patchesResult,
        dockerPassed,
        syntaxValid,
        tokensUsed,
        latencyMs,
        costUsd,
        critiqueScore,
        errorReason,
      };
    })
  );

  const finalResults: BenchmarkResult[] = results.map((result, index) => {
    if (result.status === "fulfilled") return result.value;
    return {
      model: models[index]?.name ?? "unknown",
      provider: models[index]?.provider ?? "OTHER",
      patches: null,
      dockerPassed: false,
      syntaxValid: false,
      tokensUsed: 0,
      latencyMs: 0,
      costUsd: 0,
      critiqueScore: null,
      errorReason: (result as PromiseRejectedResult).reason?.message ?? "Benchmark failed",
    };
  });

  const scored = finalResults.map((entry) => ({
    ...entry,
    totalScore:
      (entry.dockerPassed ? 40 : 0) +
      (entry.syntaxValid ? 20 : 0) +
      ((entry.critiqueScore ?? 0) * 30) +
      Math.max(0, 10 - entry.latencyMs / 5000) +
      Math.max(0, 5 - entry.costUsd / 0.01),
  }));

  const winner = scored.sort((a, b) => b.totalScore - a.totalScore)[0];

  await prisma.benchmarkRun.update({
    where: { id: benchmarkId },
    data: {
      status: "COMPLETED",
      resultsJson: finalResults as any,
      winnerModel: winner?.model ?? null,
      completedAt: new Date(),
    },
  });

  await redis.publish(
    `benchmark:${benchmarkId}:done`,
    JSON.stringify({ winner: winner?.model ?? null, results: finalResults })
  );

  await rm(baseRepoDir, { recursive: true, force: true });
}

function estimateTokens(text: string): number {
  return encode(text).length;
}

function estimateCostUsd(provider: string, tokens: number): number {
  const per1k = provider === "OPENAI"
    ? 0.005
    : provider === "ANTHROPIC"
      ? 0.008
      : provider === "DEEPSEEK"
        ? 0.0015
        : 0.0005;
  return (tokens / 1000) * per1k;
}
