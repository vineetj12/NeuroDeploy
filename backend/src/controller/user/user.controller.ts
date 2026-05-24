import { prisma } from "../../PrismaClientManager/index.ts";
import { decryptSecretSafe, encryptSecret, hashPassword, verifyPassword } from "../../lib/security.ts";

export const CreateUser = async (email: string, password: string) => {
    try {
        const passwordHash = await hashPassword(password);
        return await prisma.user.create({
            data: {
                email,
                passwordHash,
            },
        });
    } catch (error) {
        console.error("Error creating user:", error);
        throw error;
    }
};


export const UpdateUser = async (
    id: string,
    data: {
        email?: string;
        password?: string;
        selectedModelId?: string | null;
    }
) => {
    const updateData: { email?: string; passwordHash?: string; selectedModelId?: string | null } = {
        ...(data.email ? { email: data.email } : {}),
        ...(data.selectedModelId !== undefined ? { selectedModelId: data.selectedModelId } : {}),
    };

    if (data.password) {
        updateData.passwordHash = await hashPassword(data.password);
    }

    return prisma.user.update({
        where: { id },
        data: updateData,
    });
};
export const CheckUserAndPassword = async (email: string, password: string) => {
    const user = await prisma.user.findUnique({
        where: { email },
    });
    if (!user) return null;
    const stored = user.passwordHash;
    if (!stored) return null;
    if (stored.startsWith("$2")) {
        const valid = await verifyPassword(password, stored);
        return valid ? user : null;
    }

    if (password !== stored) return null;
    const passwordHash = await hashPassword(password);
    await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
    });
    return user;
}

export const FindUserByEmail = async (email: string) => {
    return prisma.user.findUnique({ where: { email } });
}
export const AddUserCredential = async (userId: string, modelId: string, apiKey: string) => {
    if (!userId || !modelId || !apiKey) {
        throw new Error("Missing required fields");
    }
    return await prisma.userModelKey.upsert({
        where: { userId_modelId: { userId, modelId } },
        create: {
            userId,
            modelId,
            apiKey: encryptSecret(apiKey),
        },
        update: { apiKey: encryptSecret(apiKey) },
    });
}

export const UpdateUserModelKey = async (
    userId: string,
    modelId: string,
    apiKey: string
) => {
    return await prisma.userModelKey.update({
        where: { userId_modelId: { userId, modelId } },
        data: { apiKey: encryptSecret(apiKey) },
    });
};

export const DeleteUserModelKey = async (userId: string, modelId: string) => {
    return await prisma.userModelKey.delete({
        where: { userId_modelId: { userId, modelId } },
    });
};

// ── UserCredential ──────────────────────────────────────────────

export const CreateUserCredential = async (
    userId: string,
    provider: "GITHUB" | "VERCEL" | "CUSTOM",
    name: string,
    secret: string
) => {
    if (!userId || !provider || !name || !secret) {
        throw new Error("Missing required fields");
    }
    return await prisma.userCredential.upsert({
        where: { userId_provider_name: { userId, provider, name } },
        create: { userId, provider, name, secret: encryptSecret(secret) },
        update: { secret: encryptSecret(secret) },
    });
};

export const UpdateUserCredential = async (
    userId: string,
    provider: "GITHUB" | "VERCEL" | "CUSTOM",
    name: string,
    secret: string
) => {
    return await prisma.userCredential.update({
        where: { userId_provider_name: { userId, provider, name } },
        data: { secret: encryptSecret(secret) },
    });
};

export const DeleteUserCredential = async (
    userId: string,
    provider: "GITHUB" | "VERCEL" | "CUSTOM",
    name: string
) => {
    return await prisma.userCredential.delete({
        where: { userId_provider_name: { userId, provider, name } },
    });
};

// ── AIModel ─────────────────────────────────────────────────────

export const CreateAIModel = async (
    name: string,
    provider: "GEMINI" | "ANTHROPIC" | "OPENAI" | "DEEPSEEK" | "OTHER"
) => {
    return await prisma.aIModel.upsert({
        where: { name },
        create: { name, provider },
        update: { provider },
    });
};

export const UpdateAIModel = async (
    id: string,
    data: {
        name?: string;
        provider?: "GEMINI" | "ANTHROPIC" | "OPENAI" | "DEEPSEEK" | "OTHER";
        isActive?: boolean;
        isSelected?: boolean;
    }
) => {
    return await prisma.aIModel.update({
        where: { id },
        data,
    });
};

export const DeleteAIModel = async (id: string) => {
    return await prisma.aIModel.delete({
        where: { id },
    });
};

// ── User (delete) ───────────────────────────────────────────────

export const DeleteUser = async (id: string) => {
    return await prisma.user.delete({
        where: { id },
    });
};