"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  applicationHref,
  type Application,
  type Dashboard,
  type Page,
  today,
  dateTime,
} from "@/lib/api";
import {
  ErrorNotice,
  Icon,
  PageHeading,
  StatusBadge,
  useRemote,
  useWorkspace,
} from "@/components/workspace";

import { CompanyFilter } from "@/components/forms";

const colors = [
  "#a7b9c5",
  "#487fb5",
  "#c7a444",
  "#9674be",
  "#249982",
  "#d0777e",
  "#8e929f",
];

export default function DashboardPage() {
  const { candidateId, profile, profileLoading } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const currentDate = today();
  const requestedEnd = params.get("trend_end") || currentDate;
  const end = requestedEnd > currentDate ? currentDate : requestedEnd;
  const defaultStart = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(defaultStart.getTime())) {
    defaultStart.setTime(Date.parse(`${currentDate}T00:00:00Z`));
  }
  defaultStart.setUTCDate(defaultStart.getUTCDate() - 89);
  const requestedStart =
    params.get("trend_start") || defaultStart.toISOString().slice(0, 10);
  const start = requestedStart > currentDate ? currentDate : requestedStart;
  const createdFrom = params.get("created_from") || "";
  const createdTo = params.get("created_to") || "";
  const boundedCreatedFrom =
    createdFrom > currentDate ? currentDate : createdFrom;
  const boundedCreatedTo = createdTo > currentDate ? currentDate : createdTo;
  const query = new URLSearchParams({
    candidate_id: candidateId,
    trend_start: start,
    trend_end: end,
  });
  if (boundedCreatedFrom) query.set("created_from", boundedCreatedFrom);
  if (boundedCreatedTo) query.set("created_to", boundedCreatedTo);
  const companyId = params.get("company_id");
  if (companyId) query.set("company_id", companyId);
  const { data, error, loading } = useRemote<Dashboard>(
    candidateId ? `/analytics/dashboard?${query}` : null,
    revision,
  );
  const recent = useRemote<Page<Application>>(
    candidateId
      ? `/applications?candidate_id=${candidateId}&page_size=5&sort_by=updated_at`
      : null,
    revision,
  );
  function setTrendPreset(days: number) {
    const next = new URLSearchParams(params.toString());
    const presetEnd = today();
    const presetStartDate = new Date(`${presetEnd}T00:00:00Z`);
    presetStartDate.setUTCDate(presetStartDate.getUTCDate() - days + 1);
    next.set("trend_start", presetStartDate.toISOString().slice(0, 10));
    next.set("trend_end", presetEnd);
    router.replace(`/dashboard?${next}`);
  }
  const formatRate = (value: number | null | undefined) =>
    value == null ? "—" : `${(value * 100).toFixed(1)}%`;
  const label = (value: string) => value.slice(5);
  return (
    <>
      <PageHeading
        title="Your search, at a glance"
        description={
          profile
            ? "Track your applications and plan your next step."
            : "Your job search, organized in one place."
        }
      >
        <Link
          className="button primary"
          href={candidateId ? `/applications?candidate_id=${candidateId}&new=1` : "/profile"}
        >
          <Icon name="plus" size={16} /> New application
        </Link>
      </PageHeading>
      {data && (
          <div className="metrics">
            <article className="metric">
              <div className="metric-label">Total applications</div>
              <div className="metric-value">
                {data.summary.total_applications.toLocaleString()}
              </div>
              <div className="metric-note">
                {data.summary.submitted_count} submitted · Includes drafts
              </div>
            </article>
            {[
              ["Interview rate", "interview_rate"],
              ["Offer rate", "offer_rate"],
              ["Interview to offer", "interview_to_offer_rate"],
            ].map(([name, key]) => (
              <article className="metric" key={key}>
                <div className="metric-label">{name}</div>
                <div className="metric-value">
                  {formatRate(data.rates[key].value)}
                </div>
                <div className="metric-note">
                  {data.rates[key].numerator} / {data.rates[key].denominator}{" "}
                  applications
                </div>
              </article>
            ))}
          </div>
      )}
      {loading && !data && (
        <div className="metrics skeleton-metrics" role="status" aria-label="Loading dashboard metrics">
          {[0, 1, 2, 3].map((item) => (
            <article className="metric metric-skeleton" key={item} aria-hidden="true">
              <span className="skeleton-line skeleton-short" />
              <span className="skeleton-line skeleton-value" />
              <span className="skeleton-line skeleton-note" />
            </article>
          ))}
        </div>
      )}
      <section className="panel">
        <div className="preset-bar" aria-label="Submission date presets">
          <span>Submission date</span>
          {[30, 90, 365].map((days) => (
            <button key={days} type="button" className="preset" onClick={() => setTrendPreset(days)}>
              {days === 365 ? "12 months" : `Last ${days} days`}
            </button>
          ))}
          <span className="filter-separator">Submission dates control the activity chart. Application created dates and company filter all insights, including that chart.</span>
        </div>
        <form
          key={params.toString()}
          className="filters"
          onSubmit={(event) => {
            event.preventDefault();
            const next = new URLSearchParams(params.toString());
            for (const [key, value] of new FormData(event.currentTarget)) {
              const text = String(value);
              const isDateFilter = [
                "created_from",
                "created_to",
                "trend_start",
                "trend_end",
              ].includes(key);
              const safeValue =
                isDateFilter && text > currentDate ? currentDate : text;
              if (safeValue) next.set(key, safeValue);
              else next.delete(key);
            }
            router.replace(`/dashboard?${next}`);
          }}
        >
          <label>
            Application created date — from
            <input
              type="date"
              name="created_from"
              onChange={(event) => {
                if (event.currentTarget.value > currentDate) {
                  event.currentTarget.value = currentDate;
                }
              }}
              max={currentDate}
              defaultValue={boundedCreatedFrom}
            />
          </label>
          <label>
            Application created date — to
            <input
              type="date"
              name="created_to"
              onChange={(event) => {
                if (event.currentTarget.value > currentDate) {
                  event.currentTarget.value = currentDate;
                }
              }}
              max={currentDate}
              defaultValue={boundedCreatedTo}
            />
          </label>
          <label>
            Company
            <CompanyFilter initialValue={params.get("company_id") || ""} />
          </label>
          <label>
            Submission date — from
            <input
              type="date"
              required
              name="trend_start"
              onChange={(event) => {
                if (event.currentTarget.value > currentDate) {
                  event.currentTarget.value = currentDate;
                }
              }}
              max={currentDate}
              defaultValue={start}
            />
          </label>
          <label>
            Submission date — to
            <input
              type="date"
              required
              name="trend_end"
              onChange={(event) => {
                if (event.currentTarget.value > currentDate) {
                  event.currentTarget.value = currentDate;
                }
              }}
              max={currentDate}
              defaultValue={end}
            />
          </label>
          <button>Update view</button>
        </form>
      </section>
      {error && (
        <ErrorNotice
          message={error}
          retry={() => setRevision((value) => value + 1)}
        />
      )}
      {loading && data && (
        <div className="loading refresh-status" role="status">
          Refreshing dashboard data…
        </div>
      )}
      {!candidateId && !profileLoading && (
        <div className="panel empty">
          <h2>Start with your profile</h2>
          <p>Your application insights will appear here.</p>
          <Link className="button primary" href="/profile">
            Create my profile
          </Link>
        </div>
      )}
      {data && (
        <>
          <section className="insight-strip" aria-label="Application insights">
            <div className="insight-icon" aria-hidden="true"><Icon name="sparkles" size={18} /></div>
            <div>
              <strong>Search snapshot</strong>
              <p>{data.summary.submitted_count} submitted applications in your selected group; submission activity spans {start} to {end}.</p>
            </div>
            <div className="insight-stat"><span>Interview conversion</span><strong>{formatRate(data.rates.interview_rate.value)}</strong></div>
            <div className="insight-stat"><span>Offer conversion</span><strong>{formatRate(data.rates.offer_rate.value)}</strong></div>
          </section>
          <div className="chart-grid">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Application activity</h2>
                  <p>First submissions by day · Hong Kong time</p>
                </div>
                <span className="status">
                  {start} — {end}
                </span>
              </div>
              <div className="chart-container">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={data.submission_trend}
                    margin={{ left: -15, right: 15, top: 10, bottom: 5 }}
                  >
                    <defs>
                      <linearGradient
                        id="trendFill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#208f7f"
                          stopOpacity={0.22}
                        />
                        <stop
                          offset="100%"
                          stopColor="#208f7f"
                          stopOpacity={0.01}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="4 4"
                      vertical={false}
                      stroke="#e8eef2"
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={label}
                      minTickGap={35}
                      tick={{ fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      labelFormatter={(value) => `Date ${value}`}
                      formatter={(value) => [`${value} applications`, "Submitted"]}
                      contentStyle={{ borderRadius: 10, borderColor: "#dce8e5", boxShadow: "0 8px 24px #18383b18", fontSize: 12 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="count"
                      name="Submitted"
                      stroke="#208f7f"
                      strokeWidth={2.5}
                      fill="url(#trendFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
                {data.submission_trend.every((item) => item.count === 0) && (
                  <p className="chart-empty-note">No submission activity in this trend window.</p>
                )}
              </div>
            </section>
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Current pipeline</h2>
                  <p>Where your applications stand today</p>
                </div>
              </div>
              <div className="chart-container">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.status_distribution}
                    margin={{ left: -20, right: 10, top: 15 }}
                  >
                    <CartesianGrid
                      strokeDasharray="4 4"
                      vertical={false}
                      stroke="#e8eef2"
                    />
                    <XAxis
                      dataKey="status"
                      tick={{ fontSize: 10 }}
                      interval={0}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      labelFormatter={(value) => String(value)}
                      formatter={(value) => [`${value} applications`, "Current pipeline"]}
                      contentStyle={{ borderRadius: 10, borderColor: "#dce8e5", boxShadow: "0 8px 24px #18383b18", fontSize: 12 }}
                    />
                    <Bar
                      dataKey="count"
                      name="Applications"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={35}
                    >
                      {data.status_distribution.map((item, index) => (
                        <Cell fill={colors[index]} key={item.status} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {data.status_distribution.every((item) => item.count === 0) && (
                <p className="chart-empty-note">No applications in this cohort yet.</p>
              )}
              <div className="legend-grid">
                {data.status_distribution.map((item) => (
                  <span key={item.status}>
                    {item.status} <strong>{item.count}</strong>
                  </span>
                ))}
              </div>
            </section>
          </div>
          <div className="chart-grid" style={{ marginTop: 24 }}>
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Stages reached</h2>
                  <p>Historical reach · Applications can skip stages</p>
                </div>
              </div>
              <div className="panel-body">
                {data.stage_reach.every((item) => item.count === 0) && (
                  <p className="chart-empty-note">No historical stage activity in this cohort yet.</p>
                )}
                {data.stage_reach.map((item) => (
                  <div
                    key={item.stage}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "85px 1fr 35px",
                      alignItems: "center",
                      gap: 15,
                      margin: "15px 0",
                      fontSize: ".85rem",
                    }}
                  >
                    <span>{item.stage}</span>
                    <div
                      style={{
                        background: "#eef3f4",
                        borderRadius: 4,
                        height: 12,
                      }}
                    >
                      <div
                        style={{
                          width: `${data.summary.total_applications ? (item.count / data.summary.total_applications) * 100 : 0}%`,
                          height: "100%",
                          background: "#369a8b",
                          borderRadius: 4,
                        }}
                      />
                    </div>
                    <strong>{item.count}</strong>
                  </div>
                ))}
              </div>
            </section>
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Time in stage</h2>
                  <p>Average hours in completed stages</p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Stage</th>
                      <th>Hours</th>
                      <th>Samples</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.stage_durations.map((item) => (
                      <tr key={item.stage}>
                        <td>{item.stage}</td>
                        <td>{item.avg_hours?.toFixed(1) ?? "—"}</td>
                        <td>{item.sample_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
          <section className="panel" style={{ marginTop: 24 }}>
            <div className="panel-head">
              <div>
                <h2>Recently updated</h2>
                <p>Latest updates to your applications</p>
              </div>
              <Link
                className="text-link"
                href={`/applications?candidate_id=${candidateId}`}
              >
                View all applications
              </Link>
            </div>
            {recent.error && <ErrorNotice message={recent.error} />}
            {recent.data?.items.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Opportunity</th>
                      <th>Status</th>
                      <th>Updated</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {recent.data.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.job.title}</strong>
                          <small>{item.company.name}</small>
                        </td>
                        <td>
                          <StatusBadge status={item.status} />
                        </td>
                        <td>{dateTime(item.updated_at)}</td>
                        <td>
                          <Link
                            className="text-link"
                            href={applicationHref(item.id, candidateId)}
                          >
                            View details
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">No applications yet.</div>
            )}
          </section>
        </>
      )}
    </>
  );
}
