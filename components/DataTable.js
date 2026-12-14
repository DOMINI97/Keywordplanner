"use client";

import { useState } from "react";
import { TableCards } from "./TableCards";

// Client-side enhanced table: same column contract as the stateless
// components/ui.js DataTable, plus optional features:
//   - column.sortValue(row): makes the column sortable (click the header)
//   - column.filterValue(row): custom text for the filter (defaults to row[key])
//   - filter: case-insensitive client-side text filter across cell values
export function DataTable({ columns, rows, emptyMessage = "No records yet.", getRowKey, filter = "" }) {
  const [sort, setSort] = useState(null); // { key, direction }
  const normalized = columns.map((column) => ({
    ...column,
    key: column.key ?? column.header,
    label: column.label ?? column.header,
    render: column.render ?? column.cell,
  }));
  const cleanFilter = String(filter || "").trim().toLowerCase();
  let visible = rows;
  if (cleanFilter) {
    visible = rows.filter((row) =>
      normalized.some((column) => {
        // Rendered cells can hide their raw value behind JSX, so allow a
        // column to supply the searchable text explicitly.
        const raw = column.filterValue ? column.filterValue(row) : row[column.key];
        const text = raw === null || raw === undefined ? "" : typeof raw === "object" ? JSON.stringify(raw) : String(raw);
        return text.toLowerCase().includes(cleanFilter);
      }),
    );
  }
  if (sort) {
    const column = normalized.find((entry) => entry.key === sort.key);
    if (column?.sortValue) {
      visible = [...visible].sort((a, b) => {
        const first = column.sortValue(a);
        const second = column.sortValue(b);
        const bothNumeric = typeof first === "number" && typeof second === "number";
        const result = bothNumeric ? first - second : String(first ?? "").localeCompare(String(second ?? ""));
        return sort.direction === "desc" ? -result : result;
      });
    }
  }

  function toggleSort(key) {
    setSort((current) => {
      if (current?.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  }

  const sortableColumns = normalized.filter((column) => column.sortValue);
  const mobileSortValue = sort ? `${sort.key}:${sort.direction}` : "";

  function changeMobileSort(event) {
    const value = event.target.value;
    if (!value) {
      setSort(null);
      return;
    }
    const separator = value.lastIndexOf(":");
    setSort({ key: value.slice(0, separator), direction: value.slice(separator + 1) });
  }

  return (
    <>
      {sortableColumns.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 lg:hidden">
          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <span>Sort by</span>
            <select
              value={mobileSortValue}
              onChange={changeMobileSort}
              className="max-w-[14rem] rounded-md border border-slate-300 bg-transparent px-2 py-1.5 text-sm dark:border-midnight-700"
            >
              <option value="">Default order</option>
              {sortableColumns.map((column) => (
                <option key={`${column.key}:asc`} value={`${column.key}:asc`}>{column.label} · ascending</option>
              ))}
              {sortableColumns.map((column) => (
                <option key={`${column.key}:desc`} value={`${column.key}:desc`}>{column.label} · descending</option>
              ))}
            </select>
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">{visible.length} of {rows.length} rows</span>
        </div>
      ) : null}

      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-midnight-700 dark:bg-midnight-900 lg:block">
        <table className="min-w-full text-left text-sm">
          <thead className="text-slate-500">
            <tr>
              {normalized.map((column) => (
                <th key={column.key} className="px-4 py-3 font-medium">
                  {column.sortValue ? (
                    <button type="button" onClick={() => toggleSort(column.key)} className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200">
                      {column.label}
                      <span aria-hidden>{sort?.key === column.key ? (sort.direction === "asc" ? "▲" : "▼") : "↕"}</span>
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={normalized.length} className="px-4 py-6 text-slate-500">
                  {rows.length === 0 ? emptyMessage : "No rows match the filter."}
                </td>
              </tr>
            ) : (
              visible.map((row, index) => (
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
        <TableCards
          columns={normalized}
          rows={visible}
          getRowKey={getRowKey}
          emptyMessage={rows.length === 0 ? emptyMessage : "No rows match the filter."}
        />
      </div>
    </>
  );
}
