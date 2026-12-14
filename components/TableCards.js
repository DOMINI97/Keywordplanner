// Mobile/tablet presentation for the shared table components.
//
// Desktop keeps the familiar <table>. Below the `lg` breakpoint each row is
// rendered as an individual card with the same column labels and cell output.
// Keeping this in one place means every table on the site upgrades together
// without duplicating per-page markup or changing the column contract.

function cellFor(column, row) {
  return column.render ? column.render(row) : row[column.key];
}

function labelFor(column, index) {
  return column.label ?? column.header ?? column.key ?? `Field ${index + 1}`;
}

export function TableCards({ columns, rows, getRowKey, emptyMessage = "No records yet." }) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500 dark:border-midnight-700 dark:bg-midnight-900 dark:text-slate-400">
        {emptyMessage}
      </div>
    );
  }

  // Columns without a heading are controls/actions (row checkbox, edit button,
  // etc.). Put them in the card's top-right corner instead of printing a blank
  // label row.
  const accessoryColumns = columns.filter((column) => !String(labelFor(column)).trim());
  const labelledColumns = columns.filter((column) => String(labelFor(column)).trim());
  const primaryColumn = labelledColumns[0];
  const detailColumns = labelledColumns.slice(1);

  return (
    <ul className="space-y-3">
      {rows.map((row, index) => (
        <li
          key={getRowKey ? getRowKey(row, index) : index}
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-midnight-700 dark:bg-midnight-900"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {primaryColumn ? (
                <>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    {labelFor(primaryColumn)}
                  </p>
                  <div className="mt-1 break-words text-base font-semibold text-slate-900 [overflow-wrap:anywhere] dark:text-white">
                    {cellFor(primaryColumn, row)}
                  </div>
                </>
              ) : null}
            </div>
            {accessoryColumns.length > 0 ? (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                {accessoryColumns.map((column) => (
                  <div key={column.key}>{cellFor(column, row)}</div>
                ))}
              </div>
            ) : null}
          </div>

          {detailColumns.length > 0 ? (
            <dl className="mt-3 grid gap-x-4 gap-y-3 border-t border-slate-100 pt-3 dark:border-midnight-700 sm:grid-cols-2">
              {detailColumns.map((column) => (
                <div key={column.key} className="min-w-0">
                  <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    {labelFor(column)}
                  </dt>
                  <dd className="mt-0.5 break-words text-sm text-slate-700 [overflow-wrap:anywhere] dark:text-slate-200">
                    {cellFor(column, row)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
