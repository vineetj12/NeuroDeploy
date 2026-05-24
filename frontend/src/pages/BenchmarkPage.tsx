import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { getFixJobs, runBenchmark, type BenchmarkResult } from "../api/client";
import "./BenchmarkPage.css";

function getToken(): string | null {
  return localStorage.getItem("neurodeploy_token");
}

export default function BenchmarkPage() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [benchmarkId, setBenchmarkId] = useState<string | null>(null);
  const [results, setResults] = useState<BenchmarkResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadJobs = async () => {
      try {
        const data = await getFixJobs({ limit: 10, status: "FAILED" });
        setJobs(data.jobs);
      } catch (err: any) {
        if (err.message === "UNAUTHORIZED") {
          localStorage.removeItem("neurodeploy_token");
          navigate("/login");
        } else {
          setError(err.message || "Failed to load jobs");
        }
      } finally {
        setLoading(false);
      }
    };

    loadJobs();
  }, [navigate]);

  const run = async (jobId: string) => {
    try {
      setError(null);
      const res = await runBenchmark(jobId);
      setBenchmarkId(res.benchmarkId);

      const es = new EventSource(`/api/benchmark/${res.benchmarkId}/stream?token=${getToken()}`);
      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          setResults(payload.results);
        } catch (err) {
          setError("Failed to parse benchmark results");
        } finally {
          es.close();
        }
      };

      es.onerror = () => {
        setError("Benchmark stream failed");
        es.close();
      };
    } catch (err: any) {
      setError(err.message || "Failed to start benchmark");
    }
  };

  return (
    <div className="benchmark-page">
      <div className="benchmark-header">
        <div>
          <h1>AI Model Benchmark</h1>
          <p>Run the same failure through every configured model and compare the results.</p>
        </div>
      </div>

      {error && <Badge variant="error">{error}</Badge>}

      {!benchmarkId && (
        <Card className="benchmark-card">
          <h3>Pick a failed job to benchmark</h3>
          {loading && <div className="benchmark-empty">Loading failed jobs...</div>}
          {!loading && jobs.length === 0 && (
            <div className="benchmark-empty">No failed jobs available.</div>
          )}
          {!loading && jobs.length > 0 && (
            <div className="benchmark-job-list">
              {jobs.map((job) => (
                <div key={job.id} className="benchmark-job">
                  <div>
                    <div className="benchmark-job-title">{job.projectId}</div>
                    <div className="benchmark-job-meta">{job.errorCategory ?? "UNKNOWN"}</div>
                  </div>
                  <Button size="sm" onClick={() => run(job.id)}>
                    Benchmark This
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {benchmarkId && !results && (
        <Card className="benchmark-card">
          <div className="benchmark-running">
            <div className="benchmark-spinner" />
            <div>
              <h3>Benchmark running...</h3>
              <p>Running all models in parallel. This can take 30–90 seconds.</p>
            </div>
          </div>
        </Card>
      )}

      {results && (
        <Card className="benchmark-card">
          <div className="benchmark-results-header">
            <h3>Results</h3>
            <span className="benchmark-winner">
              Winner: {results.find((r) => r.dockerPassed)?.model ?? results[0]?.model ?? "—"}
            </span>
          </div>
          <div className="benchmark-results-table">
            {results.map((result) => (
              <div key={result.model} className={`benchmark-row ${result.dockerPassed ? "passed" : "failed"}`}>
                <div>
                  <div className="benchmark-model">{result.model}</div>
                  <div className="benchmark-provider">{result.provider}</div>
                </div>
                <div>{result.dockerPassed ? "✅" : "❌"}</div>
                <div>{result.syntaxValid ? "✅" : "❌"}</div>
                <div>{result.critiqueScore ? `${Math.round(result.critiqueScore * 100)}%` : "—"}</div>
                <div>{(result.latencyMs / 1000).toFixed(1)}s</div>
                <div>${result.costUsd.toFixed(4)}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
