import { labelSource } from "@/lib/sources";

export function PageHeader({ title, description }) {
  return (
    <div>
      <h1 className="text-2xl font-semibold">{title}</h1>
      {description ? <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-300">{description}</p> : null}
    </div>
  );
}

export function Card({ title, children, className = "" }) {
  return (
    <article className={`rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 ${className}`}>
      {title ? <h2 className="text-sm font-medium">{title}</h2> : null}
      {children}
    </article>
  );
}

export function StatCard({ label, value }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
    </article>
  );
}

export function Button({ variant = "primary", type = "button", className = "", ...props }) {
  const styles =
    variant === "primary"
      ? "bg-teal-700 text-white hover:bg-teal-800 focus-visible:outline-teal-700"
      : "border border-slate-300 text-slate-700 hover:bg-slate-100 focus-visible:outline-slate-500 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";
  return (
    <button
      type={type}
      className={`rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${styles} ${className}`}
      {...props}
    />
  );
}

const FIELD_CLASS =
  "mt-1 w-full rounded-md border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700";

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
    success: "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-100",
    info: "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200",
  };
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-lg border p-3 text-sm ${tones[tone]}`}>
      {children}
    </p>
  );
}

export function EmptyState({ title, children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 dark:border-slate-700">
      {title ? <p className="font-medium text-slate-700 dark:text-slate-300">{title}</p> : null}
      {children ? <p className={title ? "mt-1" : ""}>{children}</p> : null}
    </div>
  );
}

export function Loading({ label = "Loading…" }) {
  return <p className="animate-pulse text-sm text-slate-500">{label}</p>;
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
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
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
              <tr key={getRowKey ? getRowKey(row, index) : index} className="border-t border-slate-100 dark:border-slate-800">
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
  );
}

export function SourceBadge({ source }) {
  return (
    <span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{labelSource(source)}</span>
  );
}
