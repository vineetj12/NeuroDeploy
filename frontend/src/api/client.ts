// API Client — all requests use JWT token from localStorage

export const API_BASE = (import.meta.env.VITE_API_BASE as string) || '/api';
const BASE = API_BASE;

function getToken(): string | null {
  return localStorage.getItem('neurodeploy_token');
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

// ── Auth ─────────────────────────────────────────────────────────────────────

export const register = async (email: string, password: string): Promise<string> => {
  const res = await fetch(`${BASE}/user/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Registration failed');
  }
  const data = await res.json();
  return data.token as string;
};

export const login = async (email: string, password: string): Promise<string> => {
  const res = await fetch(`${BASE}/user/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Login failed');
  }
  const data = await res.json();
  return data.token as string;
};

// ── Vercel Projects ───────────────────────────────────────────────────────────

export const getVercelProjects = async (): Promise<any[]> => {
  const res = await fetch(`${BASE}/vercel/projects`, {
    headers: authHeaders(),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (res.status === 403) throw new Error('NO_CREDENTIALS');
  if (!res.ok) throw new Error('Failed to fetch projects');
  const data = await res.json();
  return data as any[];
};

// ── Fix Job ───────────────────────────────────────────────────────────────────

export const triggerFixJob = async (projectId: string): Promise<string> => {
  const res = await fetch(`${BASE}/vercel/projects/${projectId}/fix`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({}),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to trigger fix');
  const data = await res.json();
  return data.jobId as string;
};

// ── Job Status ────────────────────────────────────────────────────────────────

export interface AIPatchReasoning {
  filePath: string;
  rootCause: string;
  fixStrategy: string;
  confidenceScore: number;
  alternativesConsidered: string[];
}

export interface AIReasoning {
  overallSummary?: string;
  estimatedRiskLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  patches?: AIPatchReasoning[];
}

export interface JobProgress {
  step: 'error_detected' | 'ai_analyzing' | 'validating' | 'pr_created' | 'failed' | 'no_error';
  logs: string[];
  diff: string | null;
  prUrl: string | null;
  aiReasoning?: AIReasoning;
}

export interface JobStatus {
  jobId: string;
  state: 'waiting' | 'active' | 'completed' | 'failed' | 'delayed' | 'unknown';
  progress: JobProgress | number | null;
}

export const getJobStatus = async (jobId: string): Promise<JobStatus> => {
  const res = await fetch(`${BASE}/vercel/jobs/${jobId}/status`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch job status');
  return res.json();
};

// ── Credentials (save API keys) ───────────────────────────────────────────────

export const saveCredential = async (
  provider: 'VERCEL' | 'GITHUB' | 'CUSTOM',
  name: string,
  secret: string
): Promise<void> => {
  const res = await fetch(`${BASE}/user/credentials`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ provider, name, secret }),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error(`Failed to save ${provider} credential`);
};

export const saveAIModel = async (name: string, provider: string): Promise<any> => {
  const res = await fetch(`${BASE}/user/models`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ name, provider }),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to save AI model');
  return res.json();
};

export const saveModelKey = async (modelId: string, apiKey: string): Promise<void> => {
  const res = await fetch(`${BASE}/user/model-keys`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ modelId, apiKey }),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to save AI model key');
};

export const updateUser = async (data: { selectedModelId?: string }): Promise<void> => {
  const res = await fetch(`${BASE}/user/update`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(data),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to update user');
};

// ── ANALYTICS ───────────────────────────────────────────────────────────────

export const getAnalyticsSummary = async () => {
  const res = await fetch(`${BASE}/analytics/summary`, { headers: authHeaders() });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error("Failed to fetch analytics summary");
  return res.json();
};

export const getAnalyticsTimeline = async (days = 30) => {
  const res = await fetch(`${BASE}/analytics/timeline?days=${days}`, { headers: authHeaders() });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error("Failed to fetch analytics timeline");
  return res.json();
};

export const getAnalyticsFiles = async (limit = 20) => {
  const res = await fetch(`${BASE}/analytics/files?limit=${limit}`, { headers: authHeaders() });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error("Failed to fetch analytics files");
  return res.json();
};

// ── Fix Job History ───────────────────────────────────────────────────────

export interface FixJobListItem {
  id: string;
  status: string;
  errorCategory?: string | null;
  projectId: string;
  deploymentId?: string | null;
  bullmqJobId?: string | null;
  prUrl?: string | null;
  durationMs?: number | null;
  confidenceScore?: number | null;
  createdAt: string;
  completedAt?: string | null;
}

export interface FixJobListResponse {
  jobs: FixJobListItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export const getFixJobs = async (params: {
  page?: number;
  limit?: number;
  status?: string;
  projectId?: string;
  from?: string;
  to?: string;
}): Promise<FixJobListResponse> => {
  const search = new URLSearchParams();
  if (params.page) search.set('page', String(params.page));
  if (params.limit) search.set('limit', String(params.limit));
  if (params.status) search.set('status', params.status);
  if (params.projectId) search.set('projectId', params.projectId);
  if (params.from) search.set('from', params.from);
  if (params.to) search.set('to', params.to);

  const res = await fetch(`${BASE}/jobs?${search.toString()}`, { headers: authHeaders() });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to fetch jobs');
  return res.json();
};

export const getFixJobById = async (jobId: string): Promise<any> => {
  const res = await fetch(`${BASE}/jobs/${jobId}`, { headers: authHeaders() });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to fetch job detail');
  return res.json();
};

export const compareFixJobs = async (jobIdA: string, jobIdB: string): Promise<any> => {
  const res = await fetch(`${BASE}/jobs/${jobIdA}/compare/${jobIdB}`, { headers: authHeaders() });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to compare jobs');
  return res.json();
};

// ── Benchmarking ──────────────────────────────────────────────────────────

export type BenchmarkResult = {
  model: string;
  provider: string;
  patches: any[] | null;
  dockerPassed: boolean | null;
  syntaxValid: boolean;
  tokensUsed: number;
  latencyMs: number;
  costUsd: number;
  critiqueScore: number | null;
  errorReason: string | null;
};

export const runBenchmark = async (jobId: string): Promise<{ benchmarkId: string; modelCount: number }> => {
  const res = await fetch(`${BASE}/benchmark/run`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ jobId }),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to run benchmark');
  }
  return res.json();
};

export const getBenchmark = async (benchmarkId: string) => {
  const res = await fetch(`${BASE}/benchmark/${benchmarkId}`, { headers: authHeaders() });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to fetch benchmark');
  return res.json();
};

// ── Dead Letter Queue ─────────────────────────────────────────────────────

export interface DeadLetterEntry {
  id: string;
  originalJobId: string;
  webhookPayload: Record<string, unknown>;
  failureReason: string;
  failureStack?: string | null;
  attemptCount: number;
  firstFailedAt: string;
  lastFailedAt: string;
  canReplay: boolean;
  replayedAt?: string | null;
  replayJobId?: string | null;
}

export const getDeadLetterEntries = async (): Promise<DeadLetterEntry[]> => {
  const res = await fetch(`${BASE}/dead-letter`, { headers: authHeaders() });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to fetch dead letter entries');
  return res.json();
};

export const replayDeadLetterEntry = async (id: string): Promise<string> => {
  const res = await fetch(`${BASE}/dead-letter/${id}/replay`, {
    method: 'POST',
    headers: authHeaders(),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to replay dead letter job');
  }
  const data = await res.json();
  return data.newJobId as string;
};

export const dismissDeadLetterEntry = async (id: string): Promise<void> => {
  const res = await fetch(`${BASE}/dead-letter/${id}/dismiss`, {
    method: 'POST',
    headers: authHeaders(),
  });
  if (res.status === 401) throw new Error('UNAUTHORIZED');
  if (!res.ok) throw new Error('Failed to dismiss dead letter entry');
};
