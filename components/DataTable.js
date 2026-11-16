"use client";

import { useState } from "react";

// Client-side enhanced table: same column contract as the stateless
// components/ui.js DataTable, plus optional features:
//   - column.sortValue(row): makes the column sortable (click the header)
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
        const raw = column.render ? null : row[column.key];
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

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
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
