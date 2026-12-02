"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  api,
  dateTime,
  type Application,
  type History,
  type Interview,
  type Offer,
  type Page,
} from "@/lib/api";
import { RecordForm, type Field, type Row } from "@/components/forms";
import {
  ErrorNotice,
  Icon,
  PageHeading,
  StatusBadge,
  useRemote,
  useWorkspace,
} from "@/components/workspace";

const interviewFields: Field[] = [
  {
    key: "round_no",
    label: "Round",
    type: "number",
    required: true,
    min: 1,
    max: 100,
  },
  {
    key: "interview_type",
    label: "Interview type",
    options: ["Phone", "Video", "Onsite", "Other"],
    required: true,
  },
  {
    key: "scheduled_at",
    label: "Scheduled time (Hong Kong)",
    type: "datetime-local",
    required: true,
  },
  { key: "location", label: "Location or meeting link" },
  {
    key: "outcome",
    label: "Outcome",
    options: ["Pending", "Passed", "Failed", "Cancelled"],
    required: true,
  },
  { key: "notes", label: "Notes", type: "textarea" },
];
const offerFields: Field[] = [
  {
    key: "received_at",
    label: "Received time (Hong Kong)",
    type: "datetime-local",
    required: true,
  },
  { key: "amount", label: "Salary amount", type: "decimal", min: 0 },
  { key: "currency", label: "Currency", required: true },
  {
    key: "pay_period",
    label: "Pay period",
    options: ["Monthly", "Annual"],
    required: true,
  },
  { key: "expires_on", label: "Expiry date", type: "date" },
  {
    key: "decision",
    label: "Decision",
    options: ["Pending", "Accepted", "Declined", "Expired"],
    required: true,
  },
  {
    key: "decided_at",
    label: "Decision time (Hong Kong)",
    type: "datetime-local",
  },
  { key: "notes", label: "Notes", type: "textarea" },
];
type Editing = {
  kind: "notes" | "interview" | "offer";
  row?: Interview | Offer;
};

export default function ApplicationDetail({ id }: { id: string }) {
  const { candidateId } = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const [revision, setRevision] = useState(0);
  const [freshVersion, setFreshVersion] = useState<number | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(() =>
    params.get("created") === "1" ? "Application created successfully." : "",
  );
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("");
  const application = useRemote<Application>(`/applications/${id}`, revision);
  const history = useRemote<History[]>(
    `/applications/${id}/status-history`,
    revision,
  );
  const interviews = useRemote<Page<Interview>>(
    `/applications/${id}/interviews?page_size=100`,
    revision,
  );
  const record = application.data;
  const stageHistory = [...(history.data ?? [])].sort(
    (left, right) => left.sequence_no - right.sequence_no,
  );
  const offers = useRemote<Page<Offer>>(
    record
      ? `/offers?candidate_id=${record.candidate_id}&application_id=${id}`
      : null,
    revision,
  );
  function reload() {
    setRevision((value) => value + 1);
    setError("");
  }
  async function changeStatus() {
    if (!record || !target) return;
    setBusy(true);
    setError("");
    try {
      await api(`/applications/${id}/status-transitions`, {
        method: "POST",
        body: JSON.stringify({
          target_status: target,
          expected_version: freshVersion ?? record.version,
        }),
      });
      setTarget("");
      setSuccess("Application status updated.");
      reload();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(
    kind: "interview" | "offer" | "application",
    child?: Interview | Offer,
  ) {
    if (!record) return;
    const message =
      kind === "application"
        ? `Delete this application and its ${record.interview_count} interviews, ${record.history_count} history entries and ${record.has_offer_details ? 1 : 0} offer details?`
        : `Delete this ${kind} detail? The recorded application stage will be retained.`;
    if (!window.confirm(message)) return;
    setBusy(true);
    setError("");
    const path =
      kind === "application"
        ? `/applications/${id}?expected_version=${record.version}`
        : `${kind === "interview" ? `/applications/${id}/interviews` : "/offers"}/${child!.id}?expected_version=${child!.version}&expected_application_version=${record.version}`;
    try {
      await api(path, { method: "DELETE" });
      if (kind === "application")
        router.push(`/applications?candidate_id=${record.candidate_id}`);
      else {
        setSuccess(`${kind === "interview" ? "Interview" : "Offer"} details deleted.`);
        reload();
      }
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (application.error)
    return <ErrorNotice message={application.error} retry={reload} />;
  if (!record)
    return (
      <div className="detail-skeleton" role="status" aria-label="Loading application details">
        <div className="skeleton-line skeleton-title" />
        <div className="skeleton-line skeleton-short" />
        <div className="skeleton-panel" />
        <div className="skeleton-panel" />
      </div>
    );
  const offer = offers.data?.items[0];
  const canInterview = ["Applied", "Screening", "Interview"].includes(
    record.status,
  );
  const canOffer = ["Applied", "Screening", "Interview", "Offer"].includes(
    record.status,
  );
  let initial: Record<string, unknown> = {};
  if (editing?.kind === "notes")
    initial = { source: record.source, notes: record.notes };
  if (editing?.row) initial = { ...editing.row };
  if (editing?.kind === "interview" && !editing.row)
    initial = {
      round_no:
        Math.max(
          0,
          ...(interviews.data?.items.map((item) => item.round_no) || []),
        ) + 1,
      interview_type: "Video",
      outcome: "Pending",
      scheduled_at: new Date(Date.now() + 86400000).toISOString(),
    };
  if (editing?.kind === "offer" && !editing.row)
    initial = {
      received_at: new Date().toISOString(),
      currency: "HKD",
      pay_period: "Monthly",
      decision: "Pending",
    };
  return (
    <>
      <Link
        className="back-link"
        href={`/applications?candidate_id=${record.candidate_id}`}
      >
        All applications
      </Link>
      <PageHeading
        title={record.job.title}
        description={`${record.company.name} · ${record.candidate.full_name}`}
      >
        <StatusBadge status={record.status} />
      </PageHeading>
      {success && (
        <div className="toast" role="status" aria-live="polite">
          <span>{success}</span>
          <button type="button" aria-label="Dismiss success message" onClick={() => setSuccess("")}>×</button>
        </div>
      )}
      {[error, history.error, interviews.error, offers.error]
        .filter(Boolean)
        .map((message, index) => (
          <ErrorNotice key={index} message={message} retry={reload} />
        ))}
      <section className="panel progress-panel" aria-labelledby="progress-heading">
        <div className="panel-head">
          <div>
            <h2 id="progress-heading">Recorded progress</h2>
            <p>Only stages saved in the application history are shown. Skipped stages stay unmarked.</p>
          </div>
          <span className="status">{stageHistory.length} recorded {stageHistory.length === 1 ? "stage" : "stages"}</span>
        </div>
        {history.loading ? (
          <div className="record-skeletons" role="status" aria-label="Loading stage history">
            <div className="record-skeleton" />
          </div>
        ) : stageHistory.length ? (
          <ol className="stage-path">
            {stageHistory.map((item, index) => (
              <li key={item.id}>
                <span className="stage-sequence">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <StatusBadge status={item.to_status} />
                  <small>{dateTime(item.occurred_at)}</small>
                </div>
                {index < stageHistory.length - 1 && <Icon name="arrow" size={16} />}
              </li>
            ))}
          </ol>
        ) : (
          <div className="empty compact-empty">No recorded stage history is available.</div>
        )}
      </section>
      <div className="detail-grid">
        <div>
          <section className="panel">
            <div className="detail-actions">
              <select
                aria-label="Next status"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
                disabled={!record.allowed_transitions.length || busy}
              >
                <option value="">
                  {record.allowed_transitions.length
                    ? "Choose next status"
                    : "Final stage recorded"}
                </option>
                {record.allowed_transitions.map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
              <button
                className="primary"
                disabled={!target || busy}
                onClick={changeStatus}
              >
                <Icon name="arrow" size={15} /> Update status
              </button>
              <button
                disabled={busy}
                onClick={() => setEditing({ kind: "notes" })}
              >
                Edit application
              </button>
              <button
                className="danger"
                disabled={busy}
                onClick={() => remove("application")}
              >
                Delete
              </button>
            </div>
            <dl className="definition">
              <div>
                <dt>Application source</dt>
                <dd>{record.source || "—"}</dd>
              </div>
              <div>
                <dt>Applied</dt>
                <dd>{dateTime(record.applied_at)}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{dateTime(record.created_at)}</dd>
              </div>
              <div>
                <dt>Last updated</dt>
                <dd>{dateTime(record.updated_at)}</dd>
              </div>
            </dl>
            <div className="notes">
              {record.notes ||
                "Add notes to remember what matters about this role."}
            </div>
          </section>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Interviews</h2>
                <p>Keep every conversation and round in view.</p>
              </div>
              <button
                disabled={!canInterview || busy}
                onClick={() => setEditing({ kind: "interview" })}
              >
                Add interview
              </button>
            </div>
            {interviews.data?.items.length ? (
              interviews.data.items.map((item) => (
                <article className="sub-record" key={item.id}>
                  <header>
                    <strong>
                      Round {item.round_no} · {item.interview_type}
                    </strong>
                    <StatusBadge status={item.outcome} />
                  </header>
                  <p>
                    {dateTime(item.scheduled_at)}
                    {item.location && ` · ${item.location}`}
                  </p>
                  {item.notes && <p>{item.notes}</p>}
                  <div className="actions">
                    <button
                      onClick={() =>
                        setEditing({ kind: "interview", row: item })
                      }
                    >
                      Edit interview
                    </button>
                    <button
                      className="danger"
                      disabled={busy}
                      onClick={() => remove("interview", item)}
                    >
                      Delete interview
                    </button>
                  </div>
                </article>
              ))
            ) : (
              <div className="empty">
                {record.status === "Interview"
                  ? "Interview stage recorded. Add your interview details."
                  : "Interview details will appear here."}
              </div>
            )}
          </section>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Offer</h2>
                <p>Record the terms and your decision.</p>
              </div>
              {!offer && (
                <button
                  disabled={!canOffer || busy}
                  onClick={() => setEditing({ kind: "offer" })}
                >
                  {record.status === "Offer"
                    ? "Add offer details"
                    : "Record offer"}
                </button>
              )}
            </div>
            {offer ? (
              <article className="sub-record">
                <header>
                  <strong>
                    {offer.amount
                      ? `${offer.currency} ${Number(offer.amount).toLocaleString()} / ${offer.pay_period.toLowerCase()}`
                      : "Salary to be confirmed"}
                  </strong>
                  <StatusBadge status={offer.decision} />
                </header>
                <p>
                  Received {dateTime(offer.received_at)}
                  {offer.expires_on && ` · Expires ${offer.expires_on}`}
                </p>
                {offer.notes && <p>{offer.notes}</p>}
                <div className="actions">
                  <button
                    onClick={() => setEditing({ kind: "offer", row: offer })}
                  >
                    Edit offer
                  </button>
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() => remove("offer", offer)}
                  >
                    Delete offer
                  </button>
                </div>
              </article>
            ) : (
              <div className="empty">
                {record.status === "Offer"
                  ? "Offer stage recorded. Add the offer details when ready."
                  : "Offer details will appear here."}
              </div>
            )}
          </section>
        </div>
        <aside>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Application timeline</h2>
                <p>Every recorded stage, in order.</p>
              </div>
            </div>
            <ol className="timeline">
              {stageHistory.map((item) => (
                <li key={item.id}>
                  <strong>{item.to_status}</strong>
                  <small>{dateTime(item.occurred_at)}</small>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
      {editing && (
        <RecordForm
          title={
            editing.kind === "notes"
              ? "Edit application"
              : `${editing.row ? "Edit" : "Add"} ${editing.kind}`
          }
          fields={
            editing.kind === "notes"
              ? [
                  { key: "source", label: "Application source" },
                  { key: "notes", label: "Notes", type: "textarea" },
                ]
              : editing.kind === "interview"
                ? interviewFields
                : offerFields
          }
          initial={initial}
          onClose={() => {
            setEditing(null);
            setFreshVersion(null);
          }}
          onRefresh={async () => {
            const latest = await api<Application>(`/applications/${id}`);
            setFreshVersion(latest.version);
            if (!editing.row) return { ...latest };
            const path =
              editing.kind === "interview"
                ? `/applications/${id}/interviews/${editing.row.id}`
                : `/offers/${editing.row.id}`;
            const child = await api<Interview | Offer>(path);
            setEditing({ ...editing, row: child });
            setFreshVersion(child.application_version);
            return { ...child };
          }}
          onSave={async (values) => {
            const path =
              editing.kind === "notes"
                ? `/applications/${id}`
                : editing.kind === "interview"
                  ? `/applications/${id}/interviews${editing.row ? `/${editing.row.id}` : ""}`
                  : `/offers${editing.row ? `/${editing.row.id}` : ""}`;
            const body =
              editing.kind === "notes"
                ? {
                    ...values,
                    expected_version: freshVersion ?? record.version,
                  }
                : {
                    ...values,
                    expected_application_version:
                      freshVersion ?? record.version,
                    ...(editing.row
                      ? { expected_version: editing.row.version }
                      : editing.kind === "offer"
                        ? { application_id: id }
                        : {}),
                  };
            await api(path, {
              method:
                editing.kind === "notes" || editing.row ? "PATCH" : "POST",
              body: JSON.stringify(body),
            });
            setSuccess(`${editing.kind === "notes" ? "Application" : editing.kind === "interview" ? "Interview" : "Offer"} details saved.`);
            reload();
          }}
        />
      )}
    </>
  );
}
