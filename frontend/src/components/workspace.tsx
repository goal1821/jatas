"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  ApiError,
  isPublicDemo,
  type Candidate,
  type Page,
} from "@/lib/api";

type Workspace = {
  candidateId: string;
  candidates: Candidate[];
  selectCandidate: (id: string) => void;
  refreshCandidates: () => void;
};
const Context = createContext<Workspace | null>(null);

export function useWorkspace() {
  const value = useContext(Context);
  if (!value) throw new Error("Workspace provider missing");
  return value;
}

export function useRemote<T>(path: string | null, revision = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    if (!path) return;
    setLoading(true);
    api<T>(path, { signal: controller.signal })
      .then(setData)
      .catch((error) => {
        if (error.name !== "AbortError") setError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, revision]);
  return { data, error, loading };
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [error, setError] = useState("");
  const candidateId = params.get("candidate_id") || "";
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const page = await api<Page<Candidate>>("/candidates?page_size=100", {
        signal: controller.signal,
      });
      const rows = page.items;
      let selectionMissing = false;
      if (candidateId && !rows.some((row) => row.id === candidateId)) {
        try {
          const selected = await api<Candidate>(`/candidates/${candidateId}`, {
            signal: controller.signal,
          });
          rows.unshift(selected);
        } catch (error) {
          if (error instanceof ApiError && error.status === 404)
            selectionMissing = true;
          else throw error;
        }
      }
      setCandidates(rows);
      setError("");
      if ((!candidateId && rows.length) || selectionMissing) {
        const next = new URLSearchParams(params.toString());
        if (rows.length) next.set("candidate_id", rows[0].id);
        else next.delete("candidate_id");
        router.replace(`${pathname}?${next}`);
      }
    };
    load().catch((error) => {
      if (error.name !== "AbortError") setError(error.message);
    });
    return () => controller.abort();
  }, [candidateId, revision, pathname, params, router]);

  function selectCandidate(id: string) {
    const next = new URLSearchParams(params.toString());
    next.set("candidate_id", id);
    ["page", "q", "status", "company_id"].forEach((key) => next.delete(key));
    const destination =
      pathname.startsWith("/applications/") || pathname === "/application/"
        ? "/applications"
        : pathname;
    router.push(`${destination}?${next}`);
  }
  const navigation = [
    ["/dashboard", "Overview"],
    ["/applications", "Applications"],
    ["/jobs", "Job listings"],
    ["/companies", "Companies"],
    ["/candidates", "Candidates"],
  ];
  return (
    <Context.Provider
      value={{
        candidateId,
        candidates,
        selectCandidate,
        refreshCandidates: () => setRevision((value) => value + 1),
      }}
    >
      <div className="workspace">
        <aside className="sidebar">
          <Link
            className="brand"
            href={`/dashboard?candidate_id=${candidateId}`}
          >
            <span className="brand-mark">J</span>
            <span>
              JATAS<small>Application workspace</small>
            </span>
          </Link>
          <nav aria-label="Main navigation">
            {navigation.map(([href, label]) => (
              <Link
                key={href}
                className={pathname.startsWith(href) ? "active" : ""}
                href={`${href}?candidate_id=${candidateId}`}
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="sidebar-foot">
            <span>Hong Kong time · UTC+8</span>
          </div>
        </aside>
        <div className="main-shell">
          <header className="topbar">
            <span className="workspace-label">Job search workspace</span>
            <label className="candidate-switch">
              Candidate
              <select
                aria-label="Current candidate"
                value={candidateId}
                onChange={(event) => selectCandidate(event.target.value)}
              >
                <option value="">Select candidate</option>
                {candidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.full_name}
                  </option>
                ))}
              </select>
            </label>
          </header>
          {isPublicDemo && (
            <div className="demo-notice">
              <span>Interactive demo · changes are saved in this browser</span>
              <div>
                <a
                  href="https://github.com/goal1821/jatas"
                  target="_blank"
                  rel="noreferrer"
                >
                  Source code
                </a>
                <button
                  onClick={async () => {
                    if (
                      window.confirm(
                        "Reset this browser’s demo data to the original sample?",
                      )
                    ) {
                      const { resetDemo } = await import("@/lib/demo");
                      resetDemo();
                    }
                  }}
                >
                  Reset demo
                </button>
              </div>
            </div>
          )}
          <main>
            {error && (
              <div className="alert" role="alert">
                {error}{" "}
                <button onClick={() => setRevision((value) => value + 1)}>
                  Retry connection
                </button>
              </div>
            )}
            {children}
          </main>
        </div>
      </div>
    </Context.Provider>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`status status-${status.toLowerCase()}`}>{status}</span>
  );
}

export function ErrorNotice({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <div className="alert" role="alert">
      {message}
      {retry && <button onClick={retry}>Retry</button>}
    </div>
  );
}

export function PageHeading({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  );
}
