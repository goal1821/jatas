"use client";

import { useEffect, useId, useState } from "react";
import { api, ApiError, localInput, type Page } from "@/lib/api";

export type Row = { id: string; version: number; [key: string]: unknown };
export type Field = {
  key: string;
  label: string;
  type?: string;
  required?: boolean;
  options?: string[];
  resource?: string;
  min?: number;
  max?: number;
};

export function SearchSelect({
  field,
  value,
  onChange,
  name,
}: {
  field: Field;
  value: string;
  onChange: (value: string) => void;
  name?: string;
}) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    setPage(1);
  }, [query]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api<Page<Row>>(
          `/${field.resource}?page_size=20&page=${page}&q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        let options = result.items;
        if (value && !options.some((row) => row.id === value)) {
          const selected = await api<Row>(`/${field.resource}/${value}`, {
            signal: controller.signal,
          });
          options = [selected, ...options];
        }
        setRows(options);
        setTotal(result.total);
        setError("");
      } catch (error) {
        if ((error as Error).name !== "AbortError")
          setError((error as Error).message);
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [field.resource, query, page, value]);
  return (
    <div className="search-select">
      <input
        aria-label={`Search ${field.label}`}
        placeholder="Search options"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <select
        name={name}
        required={field.required}
        aria-label={field.label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Select {field.label.toLowerCase()}</option>
        {rows.map((row) => (
          <option key={row.id} value={row.id}>
            {String(row.full_name || row.name || row.title)}
            {row.company ? ` · ${(row.company as { name: string }).name}` : ""}
          </option>
        ))}
      </select>
      {total > 20 && (
        <div className="option-pages">
          <button
            type="button"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous options
          </button>
          <span>
            {page} / {Math.ceil(total / 20)}
          </span>
          <button
            type="button"
            disabled={page * 20 >= total}
            onClick={() => setPage(page + 1)}
          >
            More options
          </button>
        </div>
      )}
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

export function CompanyFilter({ initialValue }: { initialValue: string }) {
  const [value, setValue] = useState(initialValue);
  return (
    <SearchSelect
      field={{ key: "company_id", label: "Company", resource: "companies" }}
      value={value}
      onChange={setValue}
      name="company_id"
    />
  );
}

export function RecordForm({
  title,
  fields,
  initial = {},
  onSave,
  onClose,
  onRefresh,
}: {
  title: string;
  fields: Field[];
  initial?: Record<string, unknown>;
  onSave: (values: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
  onRefresh?: () => Promise<Record<string, unknown>>;
}) {
  const headingId = useId();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map((field) => {
        const value = initial[field.key];
        return [
          field.key,
          value == null
            ? ""
            : field.type === "datetime-local"
              ? localInput(String(value))
              : String(value),
        ];
      }),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = document.querySelector<HTMLDialogElement>("dialog[open]");
    first?.querySelector<HTMLElement>("input,select,textarea,button")?.focus();
    return () => previous?.focus();
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFieldErrors({});
    setConflict(false);
    try {
      const payload = Object.fromEntries(
        fields.map((field) => {
          const value = values[field.key];
          if (!value)
            return [
              field.key,
              ["notes", "description"].includes(field.key) ? "" : null,
            ];
          if (field.type === "number") return [field.key, Number(value)];
          if (field.type === "datetime-local")
            return [field.key, new Date(`${value}+08:00`).toISOString()];
          return [field.key, value];
        }),
      );
      await onSave(payload);
      onClose();
    } catch (error) {
      setError((error as Error).message);
      setConflict(error instanceof ApiError && error.status === 409);
      if (error instanceof ApiError && Array.isArray(error.details)) {
        setFieldErrors(
          Object.fromEntries(
            error.details.map((item) => [
              item.field.split(".").at(-1),
              item.message,
            ]),
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <dialog
        open
        aria-labelledby={headingId}
        aria-modal="true"
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) onClose();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) onClose();
          if (event.key === "Tab") {
            const focusable = [
              ...event.currentTarget.querySelectorAll<HTMLElement>(
                "button:not([disabled]),input,select,textarea",
              ),
            ];
            const first = focusable[0],
              last = focusable.at(-1);
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            }
            if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <div className="dialog-heading">
          <h2 id={headingId}>{title}</h2>
          <button
            type="button"
            aria-label="Close form"
            disabled={busy}
            onClick={onClose}
          >
            Close
          </button>
        </div>
        <form onSubmit={submit}>
          {error && (
            <div className="alert" role="alert">
              {error}
              {conflict && onRefresh && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      setLatest(await onRefresh());
                      setConflict(false);
                      setError(
                        "Latest values loaded. Review your input before saving again.",
                      );
                    } catch (error) {
                      setError((error as Error).message);
                    }
                  }}
                >
                  Load latest values
                </button>
              )}
            </div>
          )}
          {latest && (
            <details className="latest-values">
              <summary>Latest saved values</summary>
              <dl>
                {fields.map((field) => (
                  <div key={field.key}>
                    <dt>{field.label}</dt>
                    <dd>{String(latest[field.key] ?? "—")}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
          <div className="form-grid">
            {fields.map((field) => (
              <label
                className={
                  field.type === "textarea" || field.resource
                    ? "field field-wide"
                    : "field"
                }
                key={field.key}
              >
                {field.label}
                {field.required && <span className="required"> *</span>}
                {field.resource ? (
                  <SearchSelect
                    field={field}
                    value={values[field.key]}
                    onChange={(value) =>
                      setValues((current) => ({
                        ...current,
                        [field.key]: value,
                      }))
                    }
                  />
                ) : field.options ? (
                  <select
                    aria-label={field.label}
                    required={field.required}
                    value={values[field.key]}
                    onChange={(event) =>
                      setValues({ ...values, [field.key]: event.target.value })
                    }
                  >
                    <option value="">Select</option>
                    {field.options.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                ) : field.type === "textarea" ? (
                  <textarea
                    aria-label={field.label}
                    maxLength={10000}
                    value={values[field.key]}
                    onChange={(event) =>
                      setValues({ ...values, [field.key]: event.target.value })
                    }
                  />
                ) : (
                  <input
                    aria-label={field.label}
                    type={
                      field.type === "decimal" ? "number" : field.type || "text"
                    }
                    required={field.required}
                    min={field.min}
                    max={field.max}
                    step={
                      field.key === "amount"
                        ? "0.01"
                        : field.type === "datetime-local"
                          ? "0.001"
                          : undefined
                    }
                    value={values[field.key]}
                    onChange={(event) =>
                      setValues({ ...values, [field.key]: event.target.value })
                    }
                  />
                )}
                {fieldErrors[field.key] && (
                  <span className="field-error">{fieldErrors[field.key]}</span>
                )}
              </label>
            ))}
          </div>
          <div className="dialog-actions">
            <button type="button" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button className="primary" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
