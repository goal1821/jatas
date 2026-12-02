"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, applicationHref, dateTime, type Page } from "@/lib/api";
import { RecordForm, CompanyFilter, type Field, type Row } from "./forms";
import {
  ErrorNotice,
  Icon,
  PageHeading,
  StatusBadge,
  useRemote,
  useWorkspace,
} from "./workspace";

const fields: Record<string, Field[]> = {
  candidates: [
    { key: "full_name", label: "Full name", required: true },
    { key: "email", label: "Email", type: "email", required: true },
    { key: "undergraduate_major", label: "Undergraduate major" },
  ],
  companies: [
    { key: "name", label: "Company name", required: true },
    { key: "industry", label: "Industry" },
    { key: "website", label: "Website", type: "url" },
    { key: "location", label: "Location" },
  ],
  jobs: [
    {
      key: "company_id",
      label: "Company",
      resource: "companies",
      required: true,
    },
    { key: "title", label: "Job title", required: true },
    { key: "location", label: "Location" },
    {
      key: "employment_type",
      label: "Employment type",
      options: ["FullTime", "PartTime", "Internship", "Contract"],
      required: true,
    },
    { key: "source_url", label: "Job link", type: "url" },
    { key: "deadline", label: "Deadline", type: "date" },
    { key: "description", label: "Description", type: "textarea" },
  ],
  applications: [
    { key: "job_id", label: "Job listing", resource: "jobs", required: true },
    { key: "source", label: "Application source" },
    { key: "notes", label: "Notes", type: "textarea" },
  ],
};
function createdApplicationHref(id: string, candidateId: string) {
  const [path, query = ""] = applicationHref(id, candidateId).split("?");
  const params = new URLSearchParams(query);
  params.set("created", "1");
  return `${path}?${params}`;
}

const info: Record<string, [string, string, string]> = {
  applications: [
    "Applications",
    "A clear view of every opportunity and its next step.",
    "New application",
  ],
  companies: [
    "Companies",
    "Keep the organizations behind your opportunities organized.",
    "Add company",
  ],
  jobs: [
    "Job listings",
    "Save the roles you want to explore and apply for.",
    "Add job",
  ],
  candidates: [
    "Candidates",
    "Manage profiles and choose whose job search to explore.",
    "Add candidate",
  ],
};

export function ResourceManager({ resource }: { resource: string }) {
  const { candidateId, selectCandidate, refreshCandidates } = useWorkspace();
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Row | "new" | null>(() => search.get("new") === "1" ? "new" : null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"table" | "board">("table");
  const request = new URLSearchParams();
  for (const key of [
    "q",
    "page",
    "status",
    "company_id",
    "created_from",
    "created_to",
    "sort_by",
    "sort_order",
  ]) {
    const value = search.get(key);
    if (value) request.set(key, value);
  }
  if (resource === "applications") request.set("candidate_id", candidateId);
  const {
    data,
    loading,
    error: loadError,
  } = useRemote<Page<Row>>(
    resource === "applications" && !candidateId
      ? null
      : `/${resource}?${request}`,
    revision,
  );
  const [title, description, createLabel] = info[resource];
  function updateFilters(form: FormData) {
    const next = new URLSearchParams(search.toString());
    for (const [key, value] of form.entries()) {
      if (String(value)) next.set(key, String(value));
      else next.delete(key);
    }
    next.delete("page");
    router.replace(`${pathname}?${next}`);
  }
  function changePage(page: number) {
    const next = new URLSearchParams(search.toString());
    next.set("page", String(page));
    router.push(`${pathname}?${next}`);
  }
  async function remove(row: Row) {
    const details =
      resource === "applications"
        ? `This removes ${row.interview_count} interviews, ${row.history_count} history entries and ${row.has_offer_details ? 1 : 0} offer details.`
        : "Referenced records must be removed first.";
    if (
      !window.confirm(
        `Delete this ${resource === "companies" ? "company" : resource.slice(0, -1)}? ${details}`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await api(`/${resource}/${row.id}?expected_version=${row.version}`, {
        method: "DELETE",
      });
      setRevision((value) => value + 1);
      refreshCandidates();
      setSuccess("Record deleted successfully.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function apply(row: Row) {
    if (!candidateId || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ id: string }>("/applications", {
        method: "POST",
        body: JSON.stringify({ candidate_id: candidateId, job_id: row.id }),
      });
      router.push(createdApplicationHref(result.id, candidateId));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading title={title} description={description}>
        <button
          className="primary"
          disabled={resource === "applications" && !candidateId}
          onClick={() => setEditing("new")}
        >
          <Icon name="plus" size={16} />
          {createLabel}
        </button>
      </PageHeading>
      {success && (
        <div className="toast" role="status" aria-live="polite">
          <span>{success}</span>
          <button type="button" aria-label="Dismiss success message" onClick={() => setSuccess("")}>×</button>
        </div>
      )}
      {(error || loadError) && (
        <ErrorNotice
          message={error || loadError}
          retry={() => {
            setRevision((value) => value + 1);
            setError("");
          }}
        />
      )}
      <section className="panel">
        <form
          className="filters"
          key={search.toString()}
          onSubmit={(event) => {
            event.preventDefault();
            updateFilters(new FormData(event.currentTarget));
          }}
        >
          <label className="search">
            Search
            <input
              name="q"
              aria-label="Search records"
              placeholder={
                resource === "applications"
                  ? "Company or job title"
                  : `Search ${title.toLowerCase()}`
              }
              defaultValue={search.get("q") || ""}
            />
          </label>
          {resource === "applications" && (
            <>
              <label>
                Status
                <select name="status" defaultValue={search.get("status") || ""}>
                  <option value="">All statuses</option>
                  {[
                    "Draft",
                    "Applied",
                    "Screening",
                    "Interview",
                    "Offer",
                    "Rejected",
                    "Withdrawn",
                  ].map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
              </label>
              <label>
                Created from
                <input
                  type="date"
                  name="created_from"
                  defaultValue={search.get("created_from") || ""}
                />
              </label>
              <label>
                Created to
                <input
                  type="date"
                  name="created_to"
                  defaultValue={search.get("created_to") || ""}
                />
              </label>
            </>
          )}
          {["jobs", "applications"].includes(resource) && (
            <label>
              Company
              <CompanyFilter initialValue={search.get("company_id") || ""} />
            </label>
          )}
          <label>
            Sort by
            <select
              name="sort_by"
              defaultValue={search.get("sort_by") || "created_at"}
            >
              <option value="created_at">Newest created</option>
              <option value="updated_at">Recently updated</option>
              {resource === "applications" && (
                <option value="applied_at">Recently applied</option>
              )}
            </select>
          </label>
          <button type="submit">Apply filters</button>
        </form>
        {resource === "applications" && (
          <div className="view-switch" role="group" aria-label="Application view">
            <button type="button" aria-pressed={view === "table"} className={view === "table" ? "selected" : ""} onClick={() => setView("table")}><Icon name="table" size={15} />Table</button>
            <button type="button" aria-pressed={view === "board"} className={view === "board" ? "selected" : ""} onClick={() => setView("board")}><Icon name="board" size={15} />Board</button>
            <span>Showing page {data?.page ?? 1} · {data?.total ?? 0} matching applications; use pagination to browse all</span>
          </div>
        )}
        {loading ? (
          <div className="record-skeletons" role="status" aria-label={`Loading ${title.toLowerCase()}`}>
            {[0, 1, 2, 3].map((item) => <div className="record-skeleton" key={item} aria-hidden="true" />)}
          </div>
        ) : data && (data.items.length > 0 || (resource === "applications" && view === "board")) ? (
          <>
            {resource !== "applications" || view === "table" ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>
                      {resource === "applications"
                        ? "Opportunity"
                        : resource === "candidates"
                          ? "Candidate"
                          : resource === "jobs"
                            ? "Role"
                            : "Company"}
                    </th>
                    <th>
                      {resource === "applications"
                        ? "Status"
                        : resource === "candidates"
                          ? "Email"
                          : resource === "jobs"
                            ? "Company"
                            : "Industry"}
                    </th>
                    <th>
                      {resource === "applications" ? "Applied" : "Details"}
                    </th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((row) => {
                    const company = row.company as { name: string } | undefined;
                    const job = row.job as { title: string } | undefined;
                    return (
                      <tr key={row.id}>
                        <td>
                          {resource === "applications" ? (
                            <Link href={applicationHref(row.id, candidateId)}>
                              <strong className="text-link">
                                {job?.title}
                              </strong>
                              <small>{company?.name}</small>
                            </Link>
                          ) : (
                            <>
                              <strong>
                                {String(row.full_name || row.title || row.name)}
                              </strong>
                              <small>
                                ID {row.id}
                                {row.location ? ` · ${row.location}` : ""}
                              </small>
                            </>
                          )}
                        </td>
                        <td>
                          {resource === "applications" ? (
                            <StatusBadge status={String(row.status)} />
                          ) : resource === "candidates" ? (
                            String(row.email)
                          ) : resource === "jobs" ? (
                            company?.name
                          ) : (
                            String(row.industry || "—")
                          )}
                        </td>
                        <td>
                          {resource === "applications"
                            ? dateTime(row.applied_at as string)
                            : resource === "jobs"
                              ? String(row.employment_type)
                              : resource === "companies"
                                ? `${row.job_count} jobs`
                                : `${row.application_count} applications`}
                        </td>
                        <td>
                          <div className="actions">
                            {resource === "jobs" && (
                              <button
                                disabled={!candidateId || busy}
                                onClick={() => apply(row)}
                              >
                                Apply
                              </button>
                            )}
                            {resource === "candidates" && (
                              <button onClick={() => selectCandidate(row.id)}>
                                {candidateId === row.id
                                  ? "Selected"
                                  : "Use candidate"}
                              </button>
                            )}
                            {resource === "applications" ? (
                              <Link
                                className="button"
                                href={applicationHref(row.id, candidateId)}
                              >
                                Open
                              </Link>
                            ) : (
                              <button onClick={() => setEditing(row)}>
                                Edit
                              </button>
                            )}
                            <button
                              className="danger"
                              disabled={busy}
                              onClick={() => remove(row)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            ) : (
              <div className="kanban-wrap" aria-label="Applications by status">
                {["Draft", "Applied", "Screening", "Interview", "Offer", "Rejected", "Withdrawn"].map((status) => {
                  const cards = data.items.filter((item) => item.status === status);
                  return (
                    <section className="kanban-column" key={status} aria-labelledby={`kanban-${status.toLowerCase()}`}>
                      <header><h2 id={`kanban-${status.toLowerCase()}`}>{status}</h2><strong>{cards.length}</strong></header>
                      {cards.length ? cards.map((row) => {
                        const job = row.job as { title: string } | undefined;
                        const company = row.company as { name: string } | undefined;
                        return (
                          <article className="kanban-card" key={row.id}>
                            <StatusBadge status={status} />
                            <strong>{job?.title || "Untitled role"}</strong>
                            <span>{company?.name || "Company"}</span>
                            <small>Applied {dateTime(row.applied_at as string | null | undefined)}</small>
                            <Link className="button" href={applicationHref(row.id, candidateId)}><Icon name="arrow" size={14} />Open & update</Link>
                          </article>
                        );
                      }) : <p className="kanban-empty">No applications in this status on this page</p>}
                    </section>
                  );
                })}
              </div>
            )}
            <footer className="pagination">
              <span>
                {data.total.toLocaleString()} records · Page {data.page}
              </span>
              <div>
                <button
                  disabled={data.page === 1}
                  onClick={() => changePage(data.page - 1)}
                >
                  Previous
                </button>
                <button
                  disabled={data.page * data.page_size >= data.total}
                  onClick={() => changePage(data.page + 1)}
                >
                  Next
                </button>
              </div>
            </footer>
          </>
        ) : (
          <div className="empty">
            <h2>
              {resource === "applications" && !candidateId
                ? "Choose a candidate to get started"
                : "No matching records"}
            </h2>
            <p>
              {resource === "applications"
                ? "Create an application or adjust your filters."
                : "Add your first record or try a different search."}
            </p>
          </div>
        )}
      </section>
      {editing && (
        <RecordForm
          title={
            editing === "new" ? createLabel : `Edit ${title.toLowerCase()}`
          }
          fields={fields[resource]}
          initial={
            editing === "new"
              ? resource === "jobs"
                ? { employment_type: "FullTime" }
                : {}
              : editing
          }
          onClose={() => setEditing(null)}
          onRefresh={
            editing === "new"
              ? undefined
              : async () => {
                  const latest = await api<Row>(`/${resource}/${editing.id}`);
                  setEditing(latest);
                  return latest;
                }
          }
          onSave={async (values) => {
            const result = await api<Row>(
              editing === "new" ? `/${resource}` : `/${resource}/${editing.id}`,
              {
                method: editing === "new" ? "POST" : "PATCH",
                body: JSON.stringify({
                  ...values,
                  ...(resource === "applications"
                    ? { candidate_id: candidateId }
                    : {}),
                  ...(editing === "new"
                    ? {}
                    : { expected_version: editing.version }),
                }),
              },
            );
            setRevision((value) => value + 1);
            refreshCandidates();
            setSuccess(editing === "new" ? "Record created successfully." : "Changes saved successfully.");
            if (resource === "applications")
              router.push(createdApplicationHref(result.id, candidateId));
          }}
        />
      )}
    </>
  );
}
