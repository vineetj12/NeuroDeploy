import router from "express";
export const userRouter = router.Router();
import {
  CheckUserAndPassword,
  CreateUser,
  FindUserByEmail,
  UpdateUser,
  DeleteUser,
  AddUserCredential,
  UpdateUserModelKey,
  DeleteUserModelKey,
  CreateUserCredential,
  UpdateUserCredential,
  DeleteUserCredential,
  CreateAIModel,
  UpdateAIModel,
  DeleteAIModel,
} from "../controller/user/user.controller.ts";
import { GenerateToken, authMiddleware, type AuthenticatedRequest } from "../middleware/auth.middleware.ts";
import { prisma } from "../PrismaClientManager/index.ts";

// ── Auth (public) ───────────────────────────────────────────────────────────

userRouter.post("/create", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    res.status(400).json({ error: "Email and password required" });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters" });
    return;
  }
  try {
    const existing = await FindUserByEmail(email);
    if (existing) {
      res.status(409).json({ error: "Email already registered" });
      return;
    }
    const user = await CreateUser(email, password);
    const token = GenerateToken(user.id);
    res.status(201).json({ token });
  } catch (error) {
    console.error("[user] Error creating user:", error);
    res.status(500).json({ error: "Failed to create user" });
  }
});

userRouter.post("/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await CheckUserAndPassword(email, password);
    if (!user) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }
    const token = GenerateToken(user.id);
    res.status(200).json({ token });
  } catch (error) {
    console.error("[user] Error logging in:", error);
    res.status(500).json({ error: "Failed to log in" });
  }
});

// ── User (protected) ────────────────────────────────────────────────────────

userRouter.put("/update", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { email, password, selectedModelId } = req.body;
  if (password && password.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters" });
    return;
  }
  try {
    const user = await UpdateUser(userId, { email, password, selectedModelId });
    const { passwordHash, ...safeUser } = user as { passwordHash?: string };
    res.json(safeUser);
  } catch (error) {
    console.error("[user] Error updating user:", error);
    res.status(500).json({ error: "Failed to update user" });
  }
});

userRouter.delete("/delete", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  try {
    await DeleteUser(userId);
    res.json({ message: "User deleted successfully" });
  } catch (error) {
    console.error("[user] Error deleting user:", error);
    res.status(500).json({ error: "Failed to delete user" });
  }
});

// ── UserModelKey (protected) ────────────────────────────────────────────────

userRouter.post("/model-keys", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { modelId, apiKey } = req.body;
  try {
    const key = await AddUserCredential(userId, modelId, apiKey);
    res.status(201).json({ ...key, apiKey: "[ENCRYPTED]" });
  } catch (error) {
    console.error("[user] Error adding model key:", error);
    res.status(500).json({ error: "Failed to add model key" });
  }
});

userRouter.put("/model-keys", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { modelId, apiKey } = req.body;
  try {
    const key = await UpdateUserModelKey(userId, modelId, apiKey);
    res.json({ ...key, apiKey: "[ENCRYPTED]" });
  } catch (error) {
    console.error("[user] Error updating model key:", error);
    res.status(500).json({ error: "Failed to update model key" });
  }
});

userRouter.delete("/model-keys/:modelId", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const modelId = req.params.modelId as string;
  try {
    await DeleteUserModelKey(userId, modelId);
    res.json({ message: "Model key deleted successfully" });
  } catch (error) {
    console.error("[user] Error deleting model key:", error);
    res.status(500).json({ error: "Failed to delete model key" });
  }
});

// ── UserCredential (protected) ──────────────────────────────────────────────

userRouter.post("/credentials", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { provider, name, secret } = req.body;
  try {
    const credential = await CreateUserCredential(userId, provider, name, secret);
    res.status(201).json({ ...credential, secret: "[ENCRYPTED]" });
  } catch (error) {
    console.error("[user] Error creating credential:", error);
    res.status(500).json({ error: "Failed to create credential" });
  }
});

userRouter.put("/credentials", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { provider, name, secret } = req.body;
  try {
    const credential = await UpdateUserCredential(userId, provider, name, secret);
    res.json({ ...credential, secret: "[ENCRYPTED]" });
  } catch (error) {
    console.error("[user] Error updating credential:", error);
    res.status(500).json({ error: "Failed to update credential" });
  }
});

userRouter.delete(
  "/credentials/:provider/:name",
  authMiddleware,
  async (req: AuthenticatedRequest, res) => {
    const userId = req.userId!;
    const provider = req.params.provider as "GITHUB" | "VERCEL" | "CUSTOM";
    const name = req.params.name as string;
    try {
      await DeleteUserCredential(userId, provider, name);
      res.json({ message: "Credential deleted successfully" });
    } catch (error) {
      console.error("[user] Error deleting credential:", error);
      res.status(500).json({ error: "Failed to delete credential" });
    }
  }
);

// ── UserCredential List (protected) ────────────────────────────────────────

userRouter.get("/credentials", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  try {
    const creds = await prisma.userCredential.findMany({
      where: { userId },
      select: {
        id: true,
        provider: true,
        name: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(creds);
  } catch (error) {
    console.error("[user] Error listing credentials:", error);
    res.status(500).json({ error: "Failed to list credentials" });
  }
});

// ── AIModel (protected) ─────────────────────────────────────────────────────

userRouter.post("/models", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const { name, provider } = req.body;
  try {
    const model = await CreateAIModel(name, provider);
    res.status(201).json(model);
  } catch (error) {
    console.error("[user] Error creating AI model:", error);
    const isDev = process.env.NODE_ENV !== "production";
    const message = isDev && error instanceof Error ? error.message : "Failed to create AI model";
    res.status(500).json({ error: message });
  }
});

userRouter.put("/models/:id", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const id = req.params.id as string;
  const { name, provider, isActive, isSelected } = req.body;
  try {
    const model = await UpdateAIModel(id, { name, provider, isActive, isSelected });
    res.json(model);
  } catch (error) {
    console.error("[user] Error updating AI model:", error);
    res.status(500).json({ error: "Failed to update AI model" });
  }
});

userRouter.delete("/models/:id", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const id = req.params.id as string;
  try {
    await DeleteAIModel(id);
    res.json({ message: "AI model deleted successfully" });
  } catch (error) {
    console.error("[user] Error deleting AI model:", error);
    res.status(500).json({ error: "Failed to delete AI model" });
  }
});

// ── AIModel List (protected) ───────────────────────────────────────────────

userRouter.get("/models", authMiddleware, async (_req: AuthenticatedRequest, res) => {
  try {
    const models = await prisma.aIModel.findMany({
      orderBy: { createdAt: "desc" },
    });
    res.json(models);
  } catch (error) {
    console.error("[user] Error listing AI models:", error);
    res.status(500).json({ error: "Failed to list AI models" });
  }
});

// ── UserModelKey List (protected) ──────────────────────────────────────────

userRouter.get("/model-keys", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  try {
    const keys = await prisma.userModelKey.findMany({
      where: { userId },
      select: {
        id: true,
        modelId: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(keys);
  } catch (error) {
    console.error("[user] Error listing model keys:", error);
    res.status(500).json({ error: "Failed to list model keys" });
  }
});

// ── Active Model (protected) ───────────────────────────────────────────────

userRouter.get("/active-model", authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { selectedModelId: true },
    });

    if (!user?.selectedModelId) {
      res.json({ activeModel: null, hasApiKey: false });
      return;
    }

    const model = await prisma.aIModel.findFirst({
      where: { id: user.selectedModelId },
    });

    const hasApiKey = (await prisma.userModelKey.count({
      where: { userId, modelId: user.selectedModelId },
    })) > 0;

    res.json({ activeModel: model, hasApiKey });
  } catch (error) {
    console.error("[user] Error fetching active model:", error);
    res.status(500).json({ error: "Failed to fetch active model" });
  }
});