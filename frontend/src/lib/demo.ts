import initialData from "./demo-data.json";
import { ApiError, statuses } from "./api";

type Row = { id: string; version?: number; [key: string]: unknown };
type Table =
  | "candidates"
  | "companies"
  | "jobs"
  | "applications"
  | "history"
  | "interviews"
  | "offers";
type Database = Record<Table, Row[]>;
const storageKey = "jatas-public-demo-v1";
const transitions: Record<string, string[]> = {
  Draft: ["Applied", "Withdrawn"],
  Applied: ["Screening", "Interview", "Offer", "Rejected", "Withdrawn"],
  Screening: ["Interview", "Offer", "Rejected", "Withdrawn"],
  Interview: ["Offer", "Rejected", "Withdrawn"],
  Offer: [],
  Rejected: [],
  Withdrawn: [],
};

function fail(message: string, code = "VALIDATION_ERROR", status = 422): never {
  throw new ApiError(status, code, message, {});
}

function find(database: Database, table: Table, id: string): Row {
  return (
    database[table].find((row) => row.id === id) ||
    fail("Record no longer exists", "RESOURCE_NOT_FOUND", 404)
  );
}

function nextId(rows: Row[]): string {
  return String(
    rows.reduce((maximum, row) => Math.max(maximum, Number(row.id)), 0) + 1,
  );
}

function freshDatabase(): Database {
  const database = structuredClone(initialData.tables) as unknown as Database;
  const days = Math.floor(
    (Date.now() - Date.parse(`${initialData.reference_date}T00:00:00Z`)) /
      86400000,
  );
  for (const rows of Object.values(database)) {
    for (const row of rows) {
      for (const [key, value] of Object.entries(row)) {
        if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value))
          continue;
        if (key.endsWith("_at"))
          row[key] = new Date(
            Date.parse(value) + days * 86400000,
          ).toISOString();
        if (["expires_on", "deadline"].includes(key))
          row[key] = new Date(Date.parse(value) + days * 86400000)
            .toISOString()
            .slice(0, 10);
      }
    }
  }
  return database;
}

function loadDatabase(): Database {
  const saved = localStorage.getItem(storageKey);
  if (saved) {
    try {
      return JSON.parse(saved) as Database;
    } catch {
      fail("Saved demo data could not be read. Use Reset demo to start again.");
    }
  }
  const database = freshDatabase();
  saveDatabase(database);
  return database;
}

function saveDatabase(database: Database) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(database));
  } catch {
    fail(
      "Browser storage is unavailable or full. Enable local storage to use this demo.",
    );
  }
}

export function resetDemo() {
  localStorage.removeItem(storageKey);
  location.reload();
}

function checkVersion(row: Row, expected: unknown) {
  if (row.version !== expected)
    fail(
      "This record was updated. Load the latest values before saving.",
      "VERSION_CONFLICT",
      409,
    );
}

function touch(row: Row) {
  row.version = (row.version || 0) + 1;
  row.updated_at = new Date().toISOString();
}

function changeStatus(database: Database, application: Row, target: string) {
  if (application.status === target) return;
  if (!transitions[String(application.status)]?.includes(target))
    fail("That status transition is unavailable", "INVALID_TRANSITION", 409);
  const history = database.history.filter(
    (row) => row.application_id === application.id,
  );
  const timestamp = new Date().toISOString();
  database.history.push({
    id: nextId(database.history),
    application_id: application.id,
    sequence_no: history.length + 1,
    from_status: application.status,
    to_status: target,
    occurred_at: timestamp,
  });
  application.status = target;
  if (target === "Applied") application.applied_at = timestamp;
}

function readRecord(database: Database, table: Table, row: Row): Row {
  const result = { ...row };
  if (table === "candidates")
    result.application_count = database.applications.filter(
      (a) => a.candidate_id === row.id,
    ).length;
  if (table === "companies")
    result.job_count = database.jobs.filter(
      (job) => job.company_id === row.id,
    ).length;
  if (table === "jobs" || table === "applications") {
    const job =
      table === "jobs" ? row : find(database, "jobs", String(row.job_id));
    const company = find(database, "companies", String(job.company_id));
    result.company = { id: company.id, name: company.name };
    if (table === "jobs")
      result.application_count = database.applications.filter(
        (a) => a.job_id === row.id,
      ).length;
    else {
      const candidate = find(database, "candidates", String(row.candidate_id));
      Object.assign(result, {
        candidate: { id: candidate.id, full_name: candidate.full_name },
        job: { id: job.id, title: job.title },
        allowed_transitions: transitions[String(row.status)],
        interview_count: database.interviews.filter(
          (i) => i.application_id === row.id,
        ).length,
        history_count: database.history.filter(
          (h) => h.application_id === row.id,
        ).length,
        has_offer_details: database.offers.some(
          (o) => o.application_id === row.id,
        ),
      });
    }
  }
  if (table === "interviews" || table === "offers")
    result.application_version = find(
      database,
      "applications",
      String(row.application_id),
    ).version;
  return result;
}

function hongKongDate(value: unknown): string {
  return new Date(Date.parse(String(value)) + 8 * 3600000)
    .toISOString()
    .slice(0, 10);
}

function cohort(database: Database, params: URLSearchParams): Row[] {
  const candidate = params.get("candidate_id");
  return database.applications.filter((application) => {
    if (candidate && application.candidate_id !== candidate) return false;
    const company = params.get("company_id");
    if (
      company &&
      find(database, "jobs", String(application.job_id)).company_id !== company
    )
      return false;
    const created = hongKongDate(application.created_at);
    return (
      (!params.get("created_from") || created >= params.get("created_from")!) &&
      (!params.get("created_to") || created <= params.get("created_to")!)
    );
  });
}

function analytics(database: Database, params: URLSearchParams) {
  const applications = cohort(database, params);
  const flags = applications.map(
    (application) =>
      new Set(
        database.history
          .filter((h) => h.application_id === application.id)
          .map((h) => h.to_status),
      ),
  );
  const submitted = flags.filter((stages) => stages.has("Applied")).length;
  const interviewed = flags.filter((stages) => stages.has("Interview")).length;
  const offered = flags.filter((stages) => stages.has("Offer")).length;
  const both = flags.filter(
    (stages) => stages.has("Interview") && stages.has("Offer"),
  ).length;
  const rate = (numerator: number, denominator: number) => ({
    numerator,
    denominator,
    value: denominator ? Number((numerator / denominator).toFixed(6)) : null,
  });
  const start =
    params.get("trend_start") || new Date().toISOString().slice(0, 10);
  const end = params.get("trend_end") || start;
  const startTime = Date.parse(`${start}T00:00:00Z`),
    endTime = Date.parse(`${end}T00:00:00Z`);
  if (
    !Number.isFinite(startTime + endTime) ||
    startTime > endTime ||
    endTime - startTime > 365 * 86400000
  )
    fail("Choose a trend range of 1 to 366 days");
  if (
    params.get("created_from") &&
    params.get("created_to") &&
    params.get("created_from")! > params.get("created_to")!
  )
    fail("Created-from must be before created-to");
  const trend = [];
  for (let day = startTime; day <= endTime; day += 86400000) {
    const date = new Date(day).toISOString().slice(0, 10);
    trend.push({
      date,
      count: applications.filter(
        (a) => a.applied_at && hongKongDate(a.applied_at) === date,
      ).length,
    });
  }
  const durations: Record<string, number[]> = {
    Draft: [],
    Applied: [],
    Screening: [],
    Interview: [],
  };
  for (const application of applications) {
    const history = database.history
      .filter((h) => h.application_id === application.id)
      .sort((a, b) => Number(a.sequence_no) - Number(b.sequence_no));
    history.slice(0, -1).forEach((event, index) => {
      durations[String(event.to_status)]?.push(
        (Date.parse(String(history[index + 1].occurred_at)) -
          Date.parse(String(event.occurred_at))) /
          3600000,
      );
    });
  }
  return {
    as_of: new Date().toISOString(),
    timezone: "Asia/Hong_Kong",
    filters: Object.fromEntries(params),
    summary: {
      total_applications: applications.length,
      submitted_count: submitted,
      interviewed_count: interviewed,
      offered_count: offered,
      interviewed_and_offered_count: both,
    },
    status_distribution: statuses.map((status) => ({
      status,
      count: applications.filter((a) => a.status === status).length,
    })),
    stage_reach: ["Applied", "Screening", "Interview", "Offer"].map(
      (stage) => ({
        stage,
        count: flags.filter((stages) => stages.has(stage)).length,
      }),
    ),
    rates: {
      interview_rate: rate(interviewed, submitted),
      offer_rate: rate(offered, submitted),
      interview_to_offer_rate: rate(both, interviewed),
    },
    submission_trend: trend,
    stage_durations: Object.entries(durations).map(([stage, values]) => ({
      stage,
      sample_count: values.length,
      avg_hours: values.length
        ? values.reduce((a, b) => a + b, 0) / values.length
        : null,
    })),
  };
}

function list(
  database: Database,
  table: Table,
  params: URLSearchParams,
  parentId?: string,
) {
  let rows =
    table === "applications" ? cohort(database, params) : [...database[table]];
  if (parentId) rows = rows.filter((row) => row.application_id === parentId);
  if (table === "offers")
    rows = rows.filter(
      (row) =>
        find(database, "applications", String(row.application_id))
          .candidate_id === params.get("candidate_id"),
    );
  for (const key of [
    "status",
    "employment_type",
    "industry",
    "outcome",
    "decision",
    "application_id",
  ]) {
    const value = params.get(key);
    if (value) rows = rows.filter((row) => row[key] === value);
  }
  if (table === "jobs" && params.get("company_id"))
    rows = rows.filter((row) => row.company_id === params.get("company_id"));
  const query = params.get("q")?.trim().toLowerCase();
  if (query)
    rows = rows.filter((row) => {
      if (table === "applications") {
        const job = find(database, "jobs", String(row.job_id)),
          company = find(database, "companies", String(job.company_id));
        return `${job.title} ${company.name}`.toLowerCase().includes(query);
      }
      return [row.name, row.full_name, row.email, row.title].some((value) =>
        String(value || "")
          .toLowerCase()
          .includes(query),
      );
    });
  const field = params.get("sort_by") || "created_at";
  const direction = params.get("sort_order") === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    if (table === "interviews") return Number(a.round_no) - Number(b.round_no);
    if (a[field] == null) return b[field] == null ? 0 : 1;
    if (b[field] == null) return -1;
    return (
      String(a[field]).localeCompare(String(b[field])) * direction ||
      Number(b.id) - Number(a.id)
    );
  });
  const page = Math.max(1, Number(params.get("page") || 1));
  const size = Math.min(
    100,
    Math.max(1, Number(params.get("page_size") || 20)),
  );
  return {
    items: rows
      .slice((page - 1) * size, page * size)
      .map((row) => readRecord(database, table, row)),
    total: rows.length,
    page,
    page_size: size,
  };
}

const fields: Record<string, string[]> = {
  candidates: ["full_name", "email", "undergraduate_major"],
  companies: ["name", "industry", "website", "location"],
  jobs: [
    "company_id",
    "title",
    "location",
    "employment_type",
    "source_url",
    "description",
    "deadline",
  ],
  applications: ["candidate_id", "job_id", "source", "notes"],
  interviews: [
    "round_no",
    "interview_type",
    "scheduled_at",
    "location",
    "outcome",
    "notes",
  ],
  offers: [
    "application_id",
    "received_at",
    "amount",
    "currency",
    "pay_period",
    "expires_on",
    "decision",
    "decided_at",
    "notes",
  ],
};

function validate(database: Database, table: Table, record: Row) {
  const required: Record<string, string[]> = {
    candidates: ["full_name", "email"],
    companies: ["name"],
    jobs: ["title", "company_id", "employment_type"],
    applications: ["candidate_id", "job_id"],
    interviews: ["round_no", "interview_type", "scheduled_at"],
    offers: ["received_at", "currency", "pay_period", "decision"],
  };
  for (const key of required[table] || [])
    if (record[key] == null || String(record[key]).trim() === "")
      fail(`${key} is required`);
  if (table === "candidates") {
    record.email = String(record.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(record.email)))
      fail("Enter a valid email address");
    if (
      database.candidates.some(
        (row) => row.id !== record.id && row.email === record.email,
      )
    )
      fail("Email already exists", "DUPLICATE_RESOURCE", 409);
  }
  for (const key of ["website", "source_url"])
    if (record[key] && !/^https?:\/\//.test(String(record[key])))
      fail("Use an http or https link");
  if (table === "jobs") find(database, "companies", String(record.company_id));
  if (table === "applications") {
    find(database, "candidates", String(record.candidate_id));
    find(database, "jobs", String(record.job_id));
    if (
      database.applications.some(
        (row) =>
          row.id !== record.id &&
          row.candidate_id === record.candidate_id &&
          row.job_id === record.job_id,
      )
    )
      fail(
        "Application already exists for this job",
        "DUPLICATE_RESOURCE",
        409,
      );
  }
  if (table === "interviews") {
    if (
      !Number.isInteger(Number(record.round_no)) ||
      Number(record.round_no) < 1 ||
      Number(record.round_no) > 100
    )
      fail("Interview round must be between 1 and 100");
    if (
      database.interviews.some(
        (row) =>
          row.id !== record.id &&
          row.application_id === record.application_id &&
          row.round_no === record.round_no,
      )
    )
      fail("Interview round already exists", "DUPLICATE_RESOURCE", 409);
  }
  if (table === "offers") {
    const application = find(
      database,
      "applications",
      String(record.application_id),
    );
    const received = Date.parse(String(record.received_at)),
      decided = record.decided_at
        ? Date.parse(String(record.decided_at))
        : null;
    if (
      !Number.isFinite(received) ||
      received < Date.parse(String(application.applied_at)) ||
      received > Date.now()
    )
      fail("Received time must be between the application and current time");
    if ((record.decision === "Pending") !== (decided === null))
      fail(
        "Pending offers need an empty decision time. Other decisions need a decision time.",
      );
    if (
      decided !== null &&
      (!Number.isFinite(decided) || decided < received || decided > Date.now())
    )
      fail("Check the decision time");
    if (
      record.expires_on &&
      String(record.expires_on) < hongKongDate(record.received_at)
    )
      fail("Expiry must be on or after receipt");
    if (
      record.decision === "Expired" &&
      (!record.expires_on ||
        String(record.expires_on) >= hongKongDate(new Date().toISOString()))
    )
      fail("Expired offers need a past expiry date");
    if (
      record.amount != null &&
      (!Number.isFinite(Number(record.amount)) || Number(record.amount) < 0)
    )
      fail("Salary amount must be non-negative");
    if (!/^[A-Z]{3}$/.test(String(record.currency)))
      fail("Currency needs three uppercase letters");
    if (
      database.offers.some(
        (row) =>
          row.id !== record.id && row.application_id === record.application_id,
      )
    )
      fail("Offer details already exist", "DUPLICATE_RESOURCE", 409);
  }
}

function route(path: string, options: RequestInit): unknown {
  const url = new URL(path, "https://demo.local");
  const segments = url.pathname.split("/").filter(Boolean);
  const params = url.searchParams;
  const method = options.method || "GET";
  const database = loadDatabase();
  if (segments[0] === "analytics") return analytics(database, params);
  let table = segments[0] as Table;
  let id = segments[1];
  let parentId: string | undefined;
  if (!fields[table]) fail("Unknown resource", "RESOURCE_NOT_FOUND", 404);
  if (table === "applications" && segments[2] === "status-history") {
    find(database, "applications", id);
    return database.history
      .filter((row) => row.application_id === id)
      .sort((a, b) => Number(a.sequence_no) - Number(b.sequence_no));
  }
  if (table === "applications" && segments[2] === "interviews") {
    parentId = id;
    table = "interviews";
    id = segments[3];
    find(database, "applications", parentId);
  }
  if (method === "GET") {
    if (!id) return list(database, table, params, parentId);
    const record = find(database, table, id);
    if (parentId && record.application_id !== parentId)
      fail(
        "Record does not belong to this application",
        "RESOURCE_NOT_FOUND",
        404,
      );
    return readRecord(database, table, record);
  }
  const body = options.body
    ? (JSON.parse(String(options.body)) as Record<string, unknown>)
    : {};
  if (segments[2] === "status-transitions") {
    const application = find(database, "applications", id);
    if (body.target_status !== application.status) {
      checkVersion(application, body.expected_version);
      changeStatus(database, application, String(body.target_status));
      touch(application);
      saveDatabase(database);
    }
    return readRecord(database, "applications", application);
  }
  if (method === "DELETE") {
    const record = find(database, table, id);
    checkVersion(record, Number(params.get("expected_version")));
    const references =
      table === "companies"
        ? database.jobs.filter((row) => row.company_id === id)
        : table === "candidates"
          ? database.applications.filter((row) => row.candidate_id === id)
          : table === "jobs"
            ? database.applications.filter((row) => row.job_id === id)
            : [];
    if (references.length)
      fail(
        `This record has ${references.length} related records`,
        "RESOURCE_IN_USE",
        409,
      );
    if (table === "interviews" || table === "offers") {
      const parent = find(
        database,
        "applications",
        String(record.application_id),
      );
      checkVersion(parent, Number(params.get("expected_application_version")));
      touch(parent);
    }
    database[table] = database[table].filter((row) => row.id !== id);
    if (table === "applications")
      for (const child of ["history", "interviews", "offers"] as Table[])
        database[child] = database[child].filter(
          (row) => row.application_id !== id,
        );
    saveDatabase(database);
    return undefined;
  }
  const creating = method === "POST";
  const timestamp = new Date().toISOString();
  const defaults: Record<string, unknown> = {
    notes: "",
    description: "",
    source: null,
    location: null,
    industry: null,
    website: null,
    undergraduate_major: null,
    source_url: null,
    deadline: null,
    amount: null,
    expires_on: null,
    decided_at: null,
    outcome: "Pending",
    decision: "Pending",
    currency: "HKD",
  };
  const record: Row = creating
    ? {
        id: nextId(database[table]),
        created_at: timestamp,
        updated_at: timestamp,
        version: 1,
      }
    : find(database, table, id);
  if (!creating) checkVersion(record, body.expected_version);
  for (const key of fields[table]) {
    if (creating) record[key] = defaults[key] ?? null;
    if (key in body)
      record[key] =
        typeof body[key] === "string" ? String(body[key]).trim() : body[key];
  }
  if (creating && table === "applications")
    Object.assign(record, { status: "Draft", applied_at: null });
  if (creating && table === "interviews") record.application_id = parentId;
  if (table === "interviews" || table === "offers") {
    const parent = find(
      database,
      "applications",
      String(record.application_id),
    );
    checkVersion(parent, body.expected_application_version);
    const valid =
      table === "interviews"
        ? ["Applied", "Screening", "Interview"]
        : ["Applied", "Screening", "Interview", "Offer"];
    if (creating && !valid.includes(String(parent.status)))
      fail(
        "This application is in a final or draft stage",
        "INVALID_TRANSITION",
        409,
      );
    validate(database, table, record);
    if (creating)
      changeStatus(
        database,
        parent,
        table === "interviews" ? "Interview" : "Offer",
      );
    touch(parent);
  } else validate(database, table, record);
  if (creating) database[table].push(record);
  else touch(record);
  if (creating && table === "applications")
    database.history.push({
      id: nextId(database.history),
      application_id: record.id,
      sequence_no: 1,
      from_status: null,
      to_status: "Draft",
      occurred_at: timestamp,
    });
  saveDatabase(database);
  return readRecord(database, table, record);
}

export async function demoApi<T>(
  path: string,
  options: RequestInit,
): Promise<T> {
  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const execute = () => {
    if (options.signal?.aborted)
      throw new DOMException("Aborted", "AbortError");
    return route(path, options) as T;
  };
  return navigator.locks
    ? navigator.locks.request(storageKey, execute)
    : execute();
}
