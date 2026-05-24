import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { VercelProject } from "../../types.ts";
import { runShellCommand } from "../../lib/shell.ts";
import type { BuildPlan, BuildValidationResult, WorkerRuntimeCredentials } from "./types.ts";
import { askSelectedModelForBuildPlan } from "./ai.ts";

const COMMAND_TIMEOUT_MS = 120_000;
const OUTPUT_LIMIT = 2000;
const SAFE_PREFIXES = [
  "npm ",
  "npm",
  "pnpm ",
  "pnpm",
  "yarn ",
  "yarn",
  "npx ",
  "npx",
  "node ",
  "node",
  "mvn ",
  "mvn",
  "./mvnw",
  "./gradlew",
  "gradle ",
  "gradle",
  "python ",
  "python",
  "python3 ",
  "python3",
  "pip ",
  "pip",
  "pip3 ",
  "pip3",
  "go ",
  "go",
];
const FORBIDDEN_TOKENS = ["&&", ";", "|", ">", "<", "sudo", "rm -", "rm "];

function trimOutput(output: string): string {
  if (!output) return "";
  if (output.length <= OUTPUT_LIMIT) return output;
  return output.slice(-OUTPUT_LIMIT);
}

function isSafeCommand(command: string): boolean {
  const trimmed = command.trim();
  if (trimmed.length === 0) return false;
  if (!SAFE_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) return false;
  return !FORBIDDEN_TOKENS.some((token) => trimmed.includes(token));
}

function sanitizeCommands(commands: string[]): string[] {
  return commands.map((cmd) => cmd.trim()).filter((cmd) => isSafeCommand(cmd));
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function hasTestScript(scriptValue: string | undefined): boolean {
  if (!scriptValue) return false;
  return !scriptValue.toLowerCase().includes("no test specified");
}

function detectPackageManager(repoDir: string): "pnpm" | "yarn" | "npm" {
  if (existsSync(join(repoDir, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(repoDir, "yarn.lock"))) return "yarn";
  return "npm";
}

function buildNodeCommands(pm: "pnpm" | "yarn" | "npm", script: string): string {
  if (pm === "pnpm") return `pnpm run ${script}`;
  if (pm === "yarn") return `yarn ${script}`;
  return `npm run ${script}`;
}

async function detectBuildPlanHeuristic(
  repoDir: string,
  project?: VercelProject
): Promise<BuildPlan> {
  const plan: BuildPlan = {
    language: "unknown",
    installCommands: [],
    buildCommands: [],
    testCommands: [],
    notes: [],
  };

  const packageJsonPath = join(repoDir, "package.json");
  const pomXmlPath = join(repoDir, "pom.xml");
  const gradlePath = join(repoDir, "build.gradle");
  const gradleKtsPath = join(repoDir, "build.gradle.kts");
  const pyprojectPath = join(repoDir, "pyproject.toml");
  const requirementsPath = join(repoDir, "requirements.txt");
  const goModPath = join(repoDir, "go.mod");

  if (existsSync(packageJsonPath)) {
    plan.language = "node";
    const pkgJson = await readJsonFile<{ scripts?: Record<string, string> }>(packageJsonPath);
    const scripts = pkgJson?.scripts ?? {};
    const pm = detectPackageManager(repoDir);

    plan.installCommands.push(pm === "npm" ? "npm install" : `${pm} install`);

    if (project?.installCommand) {
      plan.installCommands.unshift(project.installCommand);
      plan.notes?.push("Using Vercel installCommand override.");
    }

    if (project?.buildCommand) {
      plan.buildCommands.push(project.buildCommand);
      plan.notes?.push("Using Vercel buildCommand override.");
    }

    if (scripts.build) {
      plan.buildCommands.push(buildNodeCommands(pm, "build"));
    } else if (existsSync(join(repoDir, "tsconfig.json"))) {
      plan.buildCommands.push("npx tsc --noEmit");
    } else if (scripts.lint) {
      plan.buildCommands.push(buildNodeCommands(pm, "lint"));
    }

    if (hasTestScript(scripts.test)) {
      plan.testCommands.push(pm === "yarn" ? "yarn test" : `${pm} test`);
    }

    return plan;
  }

  if (existsSync(pomXmlPath)) {
    plan.language = "java-maven";
    plan.buildCommands.push(existsSync(join(repoDir, "mvnw"))
      ? "./mvnw -q -DskipTests compile"
      : "mvn -q -DskipTests compile");
    return plan;
  }

  if (existsSync(gradlePath) || existsSync(gradleKtsPath)) {
    plan.language = "java-gradle";
    plan.buildCommands.push(existsSync(join(repoDir, "gradlew"))
      ? "./gradlew build -x test"
      : "gradle build -x test");
    return plan;
  }

  if (existsSync(pyprojectPath) || existsSync(requirementsPath)) {
    plan.language = "python";
    if (existsSync(requirementsPath)) {
      plan.installCommands.push("python -m pip install -r requirements.txt");
    }
    plan.buildCommands.push("python -m compileall -q .");
    return plan;
  }

  if (existsSync(goModPath)) {
    plan.language = "go";
    plan.buildCommands.push("go test ./...");
    return plan;
  }

  return plan;
}

function normalizePlan(plan: BuildPlan | null | undefined): BuildPlan | null {
  if (!plan) return null;
  const normalized: BuildPlan = {
    language: plan.language ?? "unknown",
    installCommands: Array.isArray(plan.installCommands) ? plan.installCommands : [],
    buildCommands: Array.isArray(plan.buildCommands) ? plan.buildCommands : [],
    testCommands: Array.isArray(plan.testCommands) ? plan.testCommands : [],
    notes: Array.isArray(plan.notes) ? plan.notes : [],
  };

  normalized.installCommands = sanitizeCommands(normalized.installCommands);
  normalized.buildCommands = sanitizeCommands(normalized.buildCommands);
  normalized.testCommands = sanitizeCommands(normalized.testCommands);

  return normalized;
}

async function resolveBuildPlan(input: {
  repoDir: string;
  project?: VercelProject;
  repoSnapshot?: string;
  runtime?: WorkerRuntimeCredentials;
}): Promise<BuildPlan> {
  let modelPlan: BuildPlan | null = null;
  if (input.repoSnapshot && input.runtime) {
    try {
      const aiPlan = await askSelectedModelForBuildPlan({
        repoSnapshot: input.repoSnapshot,
        runtime: input.runtime,
        ...(input.project ? { project: input.project } : {}),
      });
      modelPlan = normalizePlan(aiPlan);
    } catch (error) {
      console.warn("[buildValidation] AI build plan failed, falling back to heuristic.", error);
    }
  }

  if (modelPlan && (modelPlan.buildCommands.length > 0 || modelPlan.installCommands.length > 0)) {
    return modelPlan;
  }

  const heuristicPlan = await detectBuildPlanHeuristic(input.repoDir, input.project);
  return normalizePlan(heuristicPlan) ?? heuristicPlan;
}

async function runCommands(
  label: string,
  commands: string[],
  repoDir: string,
  timeoutMs = COMMAND_TIMEOUT_MS
): Promise<{ ok: boolean; output: string; failedCommand?: string }> {
  const logs: string[] = [];
  for (const command of commands) {
    console.log(`[buildValidation] Running ${label}: ${command}`);
    const result = await runShellCommand(command, repoDir, timeoutMs);
    logs.push(`$ ${command}\n${trimOutput(result.output)}`);
    if (!result.ok) {
      return { ok: false, output: logs.join("\n\n"), failedCommand: command };
    }
  }
  return { ok: true, output: logs.join("\n\n") };
}

export async function validateWithBuildPlan(input: {
  repoDir: string;
  project?: VercelProject;
  repoSnapshot?: string;
  runtime?: WorkerRuntimeCredentials;
}): Promise<BuildValidationResult> {
  const plan = await resolveBuildPlan(input);
  console.log(
    `[buildValidation] repo=${input.repoDir} language=${plan.language} install=${plan.installCommands.length} build=${plan.buildCommands.length} test=${plan.testCommands.length}`
  );
  if (plan.installCommands.length > 0) {
    console.log(`[buildValidation] install commands: ${plan.installCommands.join(" | ")}`);
  }
  if (plan.buildCommands.length > 0) {
    console.log(`[buildValidation] build commands: ${plan.buildCommands.join(" | ")}`);
  }
  if (plan.testCommands.length > 0) {
    console.log(`[buildValidation] test commands: ${plan.testCommands.join(" | ")}`);
  }

  if (
    plan.installCommands.length === 0 &&
    plan.buildCommands.length === 0 &&
    plan.testCommands.length === 0
  ) {
    return {
      ok: true,
      skipped: true,
      details: "No build steps detected. Skipping validation.",
      plan,
    };
  }

  const installResult = await runCommands("install", plan.installCommands, input.repoDir);
  if (!installResult.ok) {
    return {
      ok: false,
      details: `Install failed (${installResult.failedCommand ?? "unknown"})\n${installResult.output}`,
      plan,
    };
  }

  const buildResult = await runCommands("build", plan.buildCommands, input.repoDir);
  if (!buildResult.ok) {
    return {
      ok: false,
      details: `Build failed (${buildResult.failedCommand ?? "unknown"})\n${buildResult.output}`,
      plan,
    };
  }

  const testResult = await runCommands("test", plan.testCommands, input.repoDir);
  if (!testResult.ok) {
    return {
      ok: false,
      details: `Test failed (${testResult.failedCommand ?? "unknown"})\n${testResult.output}`,
      plan,
    };
  }

  return {
    ok: true,
    details: "Build validation passed.",
    plan,
  };
}
