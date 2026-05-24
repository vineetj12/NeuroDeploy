import router from "express";
import { prisma } from "../PrismaClientManager/index.ts";
import { authMiddleware, type AuthenticatedRequest } from "../middleware/auth.middleware.ts";

export const fixHistoryRouter = router.Router();

// ── GET /api/jobs ───────────────────────────────────────────────────────────

fixHistoryRouter.get("/jobs", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
  const status = req.query.status as string | undefined;
  const projectId = req.query.projectId as string | undefined;
  const from = req.query.from as string | undefined;
  const to = req.query.to as string | undefined;
  const skip = (page - 1) * limit;

  const where: Record<string, any> = { userId };
  if (status) where.status = status;
  if (projectId) where.projectId = projectId;
  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = new Date(from);
    if (to) where.createdAt.lte = new Date(to);
  }

  try {
    const [jobs, total] = await Promise.all([
      prisma.fixJob.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true,
          status: true,
          errorCategory: true,
          projectId: true,
          deploymentId: true,
          bullmqJobId: true,
          prUrl: true,
          durationMs: true,
          confidenceScore: true,
          createdAt: true,
          completedAt: true,
        },
      }),
      prisma.fixJob.count({ where }),
    ]);

    res.json({
      jobs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("[fix-history] Error fetching jobs:", error);
    res.status(500).json({ error: "Failed to fetch jobs" });
  }
});

// ── GET /api/jobs/:jobId ────────────────────────────────────────────────────

fixHistoryRouter.get("/jobs/:jobId", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const jobId = req.params.jobId as string;

  try {
    const job = await prisma.fixJob.findFirst({
      where: { id: jobId, userId },
    });

    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }

    res.json(job);
  } catch (error) {
    console.error("[fix-history] Error fetching job:", error);
    res.status(500).json({ error: "Failed to fetch job" });
  }
});

// ── GET /api/jobs/:jobIdA/compare/:jobIdB ──────────────────────────────────

fixHistoryRouter.get(
  "/jobs/:jobIdA/compare/:jobIdB",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    const userId = req.userId!;
    const jobIdA = req.params.jobIdA as string;
    const jobIdB = req.params.jobIdB as string;

    try {
      const [jobA, jobB] = await Promise.all([
        prisma.fixJob.findFirst({ where: { id: jobIdA, userId } }),
        prisma.fixJob.findFirst({ where: { id: jobIdB, userId } }),
      ]);

      if (!jobA || !jobB) {
        res.status(404).json({ error: "One or both jobs not found" });
        return;
      }

      const patchesA = Array.isArray(jobA.patchJson) ? (jobA.patchJson as any[]) : [];
      const patchesB = Array.isArray(jobB.patchJson) ? (jobB.patchJson as any[]) : [];

      const sharedFiles = patchesA
        .filter((entry) => patchesB.some((other) => other?.path === entry?.path))
        .map((entry) => {
          const other = patchesB.find((item) => item?.path === entry?.path);
          return {
            filePath: entry?.path ?? "unknown",
            contentA: entry?.content ?? "",
            contentB: other?.content ?? "",
          };
        });

      res.json({
        jobA: { id: jobA.id, status: jobA.status, createdAt: jobA.createdAt },
        jobB: { id: jobB.id, status: jobB.status, createdAt: jobB.createdAt },
        sharedFiles,
        uniqueToA: patchesA.filter((entry) => !patchesB.some((other) => other?.path === entry?.path)),
        uniqueToB: patchesB.filter((entry) => !patchesA.some((other) => other?.path === entry?.path)),
      });
    } catch (error) {
      console.error("[fix-history] Error comparing jobs:", error);
      res.status(500).json({ error: "Failed to compare jobs" });
    }
  }
);
