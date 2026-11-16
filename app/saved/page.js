"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Loading, PageHeader } from "@/components/ui";
import { DataTable } from "@/components/DataTable";
import { labelSource } from "@/lib/sources";

function fmt(value) {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "number" ? value.toLocaleString() : value;
}

export default function SavedPage() {
  const [keywords, setKeywords] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(() => {
    setError("");
    return fetch("/api/saved")
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load saved keywords");
        setKeywords(body.keywords);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggle(term) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(term)) next.delete(term);
      else next.add(term);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => (current.size === keywords.length ? new Set() : new Set(keywords.map((row) => row.term))));
  }

  // Removal links carry the owning project id; a term saved into several
  // projects is removed from the project shown in its row.
  async function removeSelected() {
    if (selected.size === 0) return;
    setRemoving(true);
    setError("");
    setMessage("");
    try {
      const groups = new Map();
      for (const row of keywords.filter((row) => selected.has(row.term))) {
        if (!groups.has(row.project.id)) groups.set(row.project.id, []);
        groups.get(row.project.id).push(row.id);
      }
      let removed = 0;
      for (const [projectId, keywordIds] of groups.entries()) {
        const response = await fetch("/api/saved", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId, keywordIds }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not remove saved keywords");
        removed += body.removed;
      }
      setMessage(`Removed ${removed} keyword${removed === 1 ? "" : "s"} from their projects. The stored keywords themselves were kept.`);
      setSelected(new Set());
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Saved Keywords"
        description="Keywords you saved into research projects. Removing one from a project does not delete the stored keyword or its history."
      />
      {keywords === null ? (
        <Loading label="Loading saved keywords…" />
      ) : keywords.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Nothing saved yet. Run discovery on the Keyword Suggestions page, select terms, and save them into a project.
          </p>
        </Card>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <h2 className="text-sm font-medium">{keywords.length} saved keyword{keywords.length === 1 ? "" : "s"}</h2>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={selected.size > 0 && selected.size === keywords.length} onChange={toggleAll} className="h-4 w-4" />
                Select all
              </label>
              <Button variant="secondary" onClick={removeSelected} disabled={removing || selected.size === 0}>
                {removing ? "Removing…" : `Remove ${selected.size || ""} selected from project`}
              </Button>
            </div>
          </div>
          {error ? <Alert tone="error">{error}</Alert> : null}
          {message ? <Alert tone="success">{message}</Alert> : null}
          <DataTable
            columns={[
              {
                key: "select",
                label: "",
                render: (row) => (
                  <input type="checkbox" aria-label={`Select ${row.term}`} checked={selected.has(row.term)} onChange={() => toggle(row.term)} className="h-4 w-4" />
                ),
              },
              { key: "term", label: "Keyword" },
              { key: "project", label: "Project", render: (row) => row.project?.name ?? "—" },
              { key: "market", label: "Market", render: (row) => `${row.country} · ${row.language}` },
              { key: "volume", label: "Avg monthly searches", render: (row) => fmt(row.searchVolume) },
              {
                key: "volumeSource",
                label: "Volume source",
                render: (row) => (row.searchVolumeSource ? <span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{labelSource(row.searchVolumeSource)}</span> : <span className="text-slate-500">unavailable</span>),
              },
              { key: "savedAt", label: "Saved", render: (row) => new Date(row.savedAt).toLocaleDateString() },
            ]}
            rows={keywords}
            getRowKey={(row) => `${row.project.id}:${row.id}`}
            emptyMessage="No saved keywords."
          />
        </Card>
      )}
    </div>
  );
}
