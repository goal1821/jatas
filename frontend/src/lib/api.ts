import type { components } from "./api-types";

export type Candidate = components["schemas"]["CandidateRead"];
export type Company = components["schemas"]["CompanyRead"];
export type Job = components["schemas"]["JobRead"];
export type Application = components["schemas"]["ApplicationRead"];
export type Interview = components["schemas"]["InterviewRead"];
export type Offer = components["schemas"]["OfferRead"];
export type History = components["schemas"]["HistoryRead"];
export type Dashboard = components["schemas"]["Dashboard"];
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  page_size: number;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (isPublicDemo) {
    const { demoApi } = await import("./demo");
    return demoApi<T>(path, options);
  }
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = body.error || {};
    throw new ApiError(
      response.status,
      error.code || "REQUEST_FAILED",
      error.message || "Request failed",
      error.details,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const isPublicDemo = process.env.NEXT_PUBLIC_DEMO_MODE === "1";

export function applicationHref(id: string, candidateId: string): string {
  return isPublicDemo
    ? `/application/?id=${encodeURIComponent(id)}&candidate_id=${encodeURIComponent(candidateId)}`
    : `/applications/${id}?candidate_id=${encodeURIComponent(candidateId)}`;
}

export function dateTime(value: string | null | undefined): string {
  return value
    ? new Intl.DateTimeFormat("en-HK", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Hong_Kong",
      }).format(new Date(value))
    : "—";
}

export function localInput(value: string): string {
  const date = new Date(new Date(value).getTime() + 8 * 3600000);
  return date.toISOString().slice(0, 23);
}

export function today(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return year && month && day
    ? `${year}-${month}-${day}`
    : new Date().toISOString().slice(0, 10);
}

export const statuses = [
  "Draft",
  "Applied",
  "Screening",
  "Interview",
  "Offer",
  "Rejected",
  "Withdrawn",
];
