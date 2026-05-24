import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { compareFixJobs, getFixJobById, getFixJobs, type FixJobListItem } from "../api/client";
import "./JobHistory.css";

const STATUS_COLORS: Record<string, string> = {
  PR_CREATED: "#22c55e",
  FAILED: "#ef4444",
  QUEUED: "#6366f1",
  ANALYZING: "#f59e0b",
  VALIDATING: "#f97316",
};

export default function JobHistory() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ status: "", page: 1, limit: 20 });
  const [data, setData] = useState<{ jobs: FixJobListItem[]; pagination: any } | null>(null);
  const [selectedJob, setSelectedJob] = useState<string | null>(null);
  const [compareJobs, setCompareJobs] = useState<[string, string] | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [jobDetail, setJobDetail] = useState<any>(null);
  const [comparison, setComparison] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const res = await getFixJobs(filters);
        setData(res);
        setError(null);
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

    load();
  }, [filters.page, filters.status, filters.limit]);

  useEffect(() => {
    if (!selectedJob) {
      setJobDetail(null);
      return;
    }
    const loadDetail = async () => {
      try {
        const detail = await getFixJobById(selectedJob);
        setJobDetail(detail);
      } catch (err: any) {
        setError(err.message || "Failed to load job detail");
      }
    };
    loadDetail();
  }, [selectedJob]);

  useEffect(() => {
    if (!compareJobs) {
      setComparison(null);
      return;
    }

    const loadCompare = async () => {
      try {
        const res = await compareFixJobs(compareJobs[0], compareJobs[1]);
        setComparison(res);
      } catch (err: any) {
        setError(err.message || "Failed to compare jobs");
      }
    };

    loadCompare();
  }, [compareJobs]);

  const selectedCount = compareJobs ? 2 : 0;

  const patches = useMemo(() => {
    if (!jobDetail?.patchJson || !Array.isArray(jobDetail.patchJson)) return [];
    return jobDetail.patchJson as any[];
  }, [jobDetail]);

  const sharedFiles = comparison?.sharedFiles ?? [];

  return (
    <div className="job-history">
      <div className="job-history-header">
        <div>
          <h1>Fix Job History</h1>
          <p>Review past fixes, inspect diffs, and compare alternative approaches.</p>
        </div>
        <div className="job-history-actions">
          <Button
            variant={compareMode ? "secondary" : "primary"}
            onClick={() => {
              setCompareMode(!compareMode);
              setCompareJobs(null);
            }}
          >
            {compareMode ? "Cancel Compare" : "Compare Two Fixes"}
          </Button>
        </div>
      </div>

      <div className="job-history-filters">
        <select
          value={filters.status}
          onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value, page: 1 }))}
        >
          <option value="">All Statuses</option>
          <option value="PR_CREATED">Fixed</option>
          <option value="FAILED">Failed</option>
          <option value="ANALYZING">Analyzing</option>
          <option value="VALIDATING">Validating</option>
          <option value="QUEUED">Queued</option>
        </select>
      </div>

      {error && <Badge variant="error">{error}</Badge>}

      <div className="job-history-grid">
        <Card className="job-list-card">
          {loading && <div className="job-list-empty">Loading jobs...</div>}
          {!loading && data?.jobs?.length === 0 && (
            <div className="job-list-empty">No fix jobs found yet.</div>
          )}
          {!loading && data?.jobs?.length > 0 && (
            <div className="job-list">
              {data.jobs.map((job) => {
                const dotColor = STATUS_COLORS[job.status] || "#6b7280";
                const isActive = selectedJob === job.id;
                return (
                  <div
                    key={job.id}
                    className={`job-row ${isActive ? "active" : ""}`}
                    onClick={() => setSelectedJob(job.id)}
                  >
                    <span className="status-dot" style={{ backgroundColor: dotColor }} />
                    <div className="job-info">
                      <span className="job-project">{job.projectId}</span>
                      <span className="job-category">{job.errorCategory ?? "UNKNOWN"}</span>
                      <span className="job-time">
                        {new Date(job.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="job-meta">
                      {job.durationMs && <span>{(job.durationMs / 1000).toFixed(1)}s</span>}
                      {job.prUrl && (
                        <a href={job.prUrl} target="_blank" rel="noreferrer">PR →</a>
                      )}
                      {compareMode && (
                        <input
                          type="checkbox"
                          checked={compareJobs?.includes(job.id) ?? false}
                          onChange={(event) => {
                            if (event.target.checked) {
                              setCompareJobs((prev) => {
                                if (!prev) return [job.id, job.id];
                                return [prev[0], job.id];
                              });
                            } else {
                              setCompareJobs(null);
                            }
                          }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {data?.pagination && (
            <div className="job-pagination">
              <Button
                size="sm"
                variant="secondary"
                disabled={filters.page === 1}
                onClick={() => setFilters((prev) => ({ ...prev, page: prev.page - 1 }))}
              >
                Prev
              </Button>
              <span>
                Page {data.pagination.page} of {data.pagination.totalPages}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={filters.page >= data.pagination.totalPages}
                onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
              >
                Next
              </Button>
            </div>
          )}
        </Card>

        <div className="job-detail-stack">
          {compareMode && compareJobs && comparison && (
            <Card className="job-detail-card">
              <div className="job-detail-header">
                <h3>Compare Fixes</h3>
                <Badge variant="pending">
                  {comparison.jobA.status} vs {comparison.jobB.status}
                </Badge>
              </div>

              {sharedFiles.length === 0 && (
                <div className="job-list-empty">No shared files between these fixes.</div>
              )}

              {sharedFiles.map((file: any) => (
                <div key={file.filePath} className="job-diff-block">
                  <div className="job-diff-title">{file.filePath}</div>
                  <div className="job-diff-grid">
                    <div>
                      <div className="job-diff-label">Approach A</div>
                      <pre>{file.contentA}</pre>
                    </div>
                    <div>
                      <div className="job-diff-label">Approach B</div>
                      <pre>{file.contentB}</pre>
                    </div>
                  </div>
                </div>
              ))}
            </Card>
          )}

          {!compareMode && jobDetail && (
            <Card className="job-detail-card">
              <div className="job-detail-header">
                <div>
                  <h3>Fix Details</h3>
                  <p>{jobDetail.status}</p>
                </div>
                {jobDetail.bullmqJobId && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => navigate(`/fixes?jobId=${jobDetail.bullmqJobId}`)}
                  >
                    View Live Logs
                  </Button>
                )}
              </div>

              {patches.length === 0 && (
                <div className="job-list-empty">No patch data stored for this job.</div>
              )}

              {patches.map((patch, index) => (
                <div key={`${patch.path}-${index}`} className="job-diff-block">
                  <div className="job-diff-title">{patch.path}</div>
                  <pre>{patch.content}</pre>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
