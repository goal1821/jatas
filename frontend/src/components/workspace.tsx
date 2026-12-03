"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  isPublicDemo,
  type Candidate,
  type Page,
} from "@/lib/api";

type Workspace = {
  candidateId: string;
  profile: Candidate | null;
  profileLoading: boolean;
  refreshProfile: () => void;
};
const Context = createContext<Workspace | null>(null);

type IconName =
  | "overview"
  | "applications"
  | "jobs"
  | "companies"
  | "candidates"
  | "plus"
  | "sparkles"
  | "arrow"
  | "table"
  | "board";

export function Icon({
  name,
  size = 18,
}: {
  name: IconName;
  size?: number;
}) {
  const icon: Record<IconName, ReactNode> = {
    overview: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="5" rx="1.5" /><rect x="13" y="10" width="8" height="11" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /></>,
    applications: <><rect x="3" y="7" width="18" height="14" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2" /></>,
    jobs: <><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M9 4V2h6v2M8 9h8M8 13h8M8 17h5" /></>,
    companies: <><path d="M3 21h18M5 21V5l8-3v19M13 8h6v13M8 7h2M8 11h2M8 15h2M16 12h1M16 16h1" /></>,
    candidates: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    sparkles: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1 2.5 2.5 1-2.5 1L19 21l-1-2.5-2.5-1 2.5-1L19 14Z" /></>,
    arrow: <><path d="M5 12h14M12 5l7 7-7 7" /></>,
    table: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 10v10M15 10v10" /></>,
    board: <><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="10" rx="1.5" /><rect x="17" y="4" width="5" height="13" rx="1.5" /></>,
  };
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="ui-icon"
    >
      {icon[name]}
    </svg>
  );
}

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
  const [revision, setRevision] = useState(0);
  const [profile, setProfile] = useState<Candidate | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [error, setError] = useState("");
  // candidate_id is the existing local workspace reference, not authentication.
  const requestedId = params.get("candidate_id") || "";
  const candidateId = profile?.id || "";
  useEffect(() => {
    const controller = new AbortController();
    setProfileLoading(true);
    const load = async () => {
      const options = { signal: controller.signal };
      const selected = requestedId
        ? await api<Candidate>(`/candidates/${requestedId}`, options)
        : (await api<Page<Candidate>>("/candidates?page_size=1", options)).items[0] || null;
      if (controller.signal.aborted) return;
      setProfile(selected);
      setError("");
    };
    load()
      .catch((error) => {
        if (!controller.signal.aborted) {
          setProfile(null);
          setError(error.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setProfileLoading(false);
      });
    return () => controller.abort();
  }, [requestedId, revision]);
  const navigation: Array<[string, string, IconName]> = [
    ["/dashboard", "Overview", "overview"],
    ["/applications", "Applications", "applications"],
    ["/jobs", "Job listings", "jobs"],
    ["/companies", "Companies", "companies"],
    ["/profile", "My profile", "candidates"],
  ];
  return (
    <Context.Provider
      value={{
        candidateId,
        profile,
        profileLoading,
        refreshProfile: () => setRevision((value) => value + 1),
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
            {navigation.map(([href, label, icon]) => (
              <Link
                key={href}
                className={pathname.startsWith(href) ? "active" : ""}
                aria-current={pathname.startsWith(href) ? "page" : undefined}
                href={`${href}?candidate_id=${candidateId}`}
              >
                <Icon name={icon} size={17} />
                <span>{label}</span>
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
            <Link className="profile-link" href={`/profile?candidate_id=${candidateId}`} aria-label="Open my profile">
              <span className="profile-avatar" aria-hidden="true">{profile?.full_name?.charAt(0).toUpperCase() || "J"}</span>
              <span>{profile?.full_name || (profileLoading ? "Loading profile…" : "Set up my profile")}</span>
            </Link>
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
