import { labelSource } from "@/lib/sources";
import { paginationRange } from "@/lib/pagination";
import { Icon } from "@/components/Icon";
import { TableCards } from "@/components/TableCards";

export function PageHeader({ title, description, eyebrow, actions }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-xs font-semibold uppercase tracking-wider text-electric-600 dark:text-electric-300">{eyebrow}</p>
        ) : null}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ title, description, children, className = "", actions }) {
  return (
    <article className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/40 transition-colors dark:border-midnight-700 dark:bg-midnight-900 dark:shadow-none sm:p-5 ${className}`}>
      {title || actions ? (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title ? <h2 className="text-sm font-semibold">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </article>
  );
}


export function StatCard({ label, value }) {
  return (
    <article className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900">
      <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-electric-500 to-sunset-500" aria-hidden="true" />
      <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
    </article>
  );
}

export function Button({ variant = "primary", type = "button", className = "", ...props }) {
  const styles =
    variant === "primary"
      ? "bg-gradient-to-r from-electric-500 to-sunset-500 text-white shadow-sm hover:from-electric-600 hover:to-sunset-600 focus-visible:outline-electric-500"
      : "border border-slate-300 text-slate-700 hover:bg-slate-100 focus-visible:outline-slate-500 dark:border-midnight-700 dark:text-slate-200 dark:hover:bg-slate-800";
  return (
    <button
      type={type}
      className={`rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${styles} ${className}`}
      {...props}
    />
  );
}

const FIELD_CLASS =
  "mt-1 w-full rounded-md border border-slate-300 bg-transparent px-3 py-2 dark:border-midnight-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-electric-500";

export function TextField({ label, className = "", ...props }) {
  return (
    <label className="text-sm">
      {label}
      <input className={`${FIELD_CLASS} ${className}`} {...props} />
    </label>
  );
}

export function SelectField({ label, options, className = "", ...props }) {
  return (
    <label className="text-sm">
      {label}
      <select className={`${FIELD_CLASS} ${className}`} {...props}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Alert({ tone = "error", children }) {
  const tones = {
    error: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200",
    success: "border-electric-200 bg-electric-50 text-electric-800 dark:border-electric-900 dark:bg-electric-950 dark:text-electric-100",
    info: "border-slate-200 bg-slate-50 text-slate-700 dark:border-midnight-700 dark:bg-midnight-900 dark:text-slate-200",
  };
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-lg border p-3 text-sm ${tones[tone]}`}>
      {children}
    </p>
  );
}

export function EmptyState({ title, children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 dark:border-midnight-700">
      {title ? <p className="font-medium text-slate-700 dark:text-slate-300">{title}</p> : null}
      {children ? <p className={title ? "mt-1" : ""}>{children}</p> : null}
    </div>
  );
}

export function Loading({ label = "Loading…" }) {
  return <p className="animate-pulse text-sm text-slate-500">{label}</p>;
}

// Indeterminate progress panel for work that has no reliable percentage, such
// as collecting provider metrics. The bar is decorative; `title`/`detail` carry
// the real status so screen readers are never told a made-up percentage.
export function ProgressNotice({ title, detail, done = false }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`overflow-hidden rounded-xl border p-4 text-sm shadow-sm ${
        done
          ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
          : "border-electric-200 bg-electric-50 text-electric-900 dark:border-electric-900 dark:bg-electric-950/40 dark:text-electric-100"
      }`}
    >
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? "bg-emerald-500 text-white" : "bg-electric-500 text-white"}`}>
          <Icon name={done ? "check" : "spinner"} className={`text-[11px] ${done ? "" : "animate-spin"}`} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{title}</p>
          {detail ? <p className="mt-0.5 text-xs opacity-80">{detail}</p> : null}
          {done ? null : (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-electric-200/70 dark:bg-electric-900">
              <div className="progress-indeterminate h-full w-1/2 rounded-full bg-electric-500" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Server-side pagination footer. Page numbers are zero-based; the label is
// 1-based. Renders nothing for an empty result set.
export function Pagination({ page = 0, pageSize = 25, total = 0, onPageChange, loading = false, itemLabel = "results" }) {
  if (total <= 0) return null;
  const range = paginationRange({ page, pageSize, total });
  return (
    <nav aria-label="Pagination" className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-midnight-700">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Showing {range.start}–{range.end} of {total} {itemLabel}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          onClick={() => onPageChange?.(range.page - 1)}
          disabled={loading || !range.hasPrevious}
          aria-label="Previous page"
          className="px-3 py-1.5"
        >
          Previous
        </Button>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Page {range.page + 1} of {range.pageCount}
        </span>
        <Button
          variant="secondary"
          onClick={() => onPageChange?.(range.page + 1)}
          disabled={loading || !range.hasNext}
          aria-label="Next page"
          className="px-3 py-1.5"
        >
          Next
        </Button>
      </div>
    </nav>
  );
}

// Accepts both column contracts: { key, label, render } (canonical) and
// { header, cell } (legacy call sites in database/serp/competitors/trends).
// This variant stays stateless so server components can import it; the
// filterable/sortable client version lives in components/DataTable.js.
export function DataTable({ columns, rows, emptyMessage = "No records yet.", getRowKey }) {
  const normalized = columns.map((column) => ({
    ...column,
    key: column.key ?? column.header,
    label: column.label ?? column.header,
    render: column.render ?? column.cell,
  }));
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-midnight-700 dark:bg-midnight-900 lg:block">
        <table className="min-w-full text-left text-sm">
          <thead className="text-slate-500">
            <tr>
              {normalized.map((column) => (
                <th key={column.key} className="px-4 py-3 font-medium">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={normalized.length} className="px-4 py-6 text-slate-500">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr key={getRowKey ? getRowKey(row, index) : index} className="border-t border-slate-100 dark:border-midnight-700">
                  {normalized.map((column) => (
                    <td key={column.key} className="px-4 py-3">
                      {column.render ? column.render(row) : row[column.key]}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="lg:hidden">
        <TableCards columns={normalized} rows={rows} getRowKey={getRowKey} emptyMessage={emptyMessage} />
      </div>
    </>
  );
}

export function SourceBadge({ source }) {
  return (
    <span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-midnight-800">{labelSource(source)}</span>
  );
}
