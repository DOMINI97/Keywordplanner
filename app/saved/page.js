"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Loading, PageHeader, SelectField, TextField } from "@/components/ui";
import { DataTable } from "@/components/DataTable";
import { labelSource } from "@/lib/sources";

function fmt(value) {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "number" ? value.toLocaleString() : value;
}

function rowKey(row) {
  return `${row.project.id}:${row.id}`;
}

export default function SavedPage() {
  const [keywords, setKeywords] = useState(null);
  const [tagVocabulary, setTagVocabulary] = useState([]);
  const [tagFilter, setTagFilter] = useState("");
  const [textFilter, setTextFilter] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState(null);
  const [notesDraft, setNotesDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(() => {
    setError("");
    return fetch("/api/saved")
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load saved keywords");
        setKeywords(body.keywords);
        setTagVocabulary(body.tags || []);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visibleKeywords = useMemo(() => {
    if (!keywords) return [];
    if (!tagFilter) return keywords;
    return keywords.filter((row) => (row.tags || []).includes(tagFilter));
  }, [keywords, tagFilter]);

  function toggle(key) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => {
      const visibleKeys = visibleKeywords.map(rowKey);
      const allSelected = visibleKeys.length > 0 && visibleKeys.every((key) => current.has(key));
      return allSelected ? new Set() : new Set(visibleKeys);
    });
  }

  function startEdit(row) {
    setEditing(row);
    setNotesDraft(row.notes || "");
    setTagsDraft((row.tags || []).join(", "));
    setError("");
    setMessage("");
  }

  function cancelEdit() {
    setEditing(null);
    setNotesDraft("");
    setTagsDraft("");
  }

  async function saveMetadata(event) {
    event.preventDefault();
    if (!editing) return;
    setSavingMeta(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/saved", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: editing.project.id,
          keywordId: editing.id,
          notes: notesDraft,
          tags: tagsDraft,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update research details");
      setKeywords((current) =>
        (current || []).map((row) =>
          rowKey(row) === rowKey(editing) ? { ...row, notes: body.updated.notes, tags: body.updated.tags } : row,
        ),
      );
      setMessage(`Saved notes and tags for “${editing.term}”.`);
      cancelEdit();
      // Refresh the tag vocabulary used by the filter dropdown.
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingMeta(false);
    }
  }

  // Removal links carry the owning project id; a term saved into several
  // projects is removed only from the project shown in its row.
  async function removeSelected() {
    if (selected.size === 0 || !keywords) return;
    setRemoving(true);
    setError("");
    setMessage("");
    try {
      const groups = new Map();
      for (const row of keywords.filter((candidate) => selected.has(rowKey(candidate)))) {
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

  const tagOptions = [
    { value: "", label: `All tags (${tagVocabulary.length})` },
    ...tagVocabulary.map((entry) => ({ value: entry.tag, label: `${entry.tag} (${entry.count})` })),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Saved Keywords"
        description="Keywords you saved into research projects. Add notes and tags to turn each saved keyword into an actionable research decision. Removing one from a project does not delete the stored keyword or its history."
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
        <>
          {editing ? (
            <Card title={`Research details: ${editing.term}`}>
              <form onSubmit={saveMetadata} className="space-y-3">
                <label className="block text-sm">
                  Notes
                  <textarea
                    rows={4}
                    maxLength={2000}
                    value={notesDraft}
                    onChange={(event) => setNotesDraft(event.target.value)}
                    placeholder="Why is this keyword worth pursuing? Angle, intent, competitor notes…"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-transparent px-3 py-2 dark:border-midnight-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-electric-500"
                  />
                </label>
                <TextField
                  label="Tags (comma separated)"
                  value={tagsDraft}
                  onChange={(event) => setTagsDraft(event.target.value)}
                  placeholder="buyer intent, content idea, quick win"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tags are stored lowercase and de-duplicated, up to 20 per keyword. Editing a tag or note only changes the project link — the keyword and its metric history stay untouched.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={savingMeta}>
                    {savingMeta ? "Saving…" : "Save details"}
                  </Button>
                  <Button variant="secondary" onClick={cancelEdit} disabled={savingMeta}>
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}

          <Card>
            <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
              <h2 className="text-sm font-medium">
                {visibleKeywords.length} saved keyword{visibleKeywords.length === 1 ? "" : "s"}
                {tagFilter ? ` tagged “${tagFilter}”` : ""}
              </h2>
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-sm">
                  Search
                  <input
                    type="search"
                    value={textFilter}
                    onChange={(event) => setTextFilter(event.target.value)}
                    placeholder="Filter term, notes or tags"
                    className="mt-1 block w-52 rounded-md border border-slate-300 bg-transparent px-3 py-2 dark:border-midnight-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-electric-500"
                  />
                </label>
                <SelectField
                  label="Tag"
                  options={tagOptions}
                  value={tagFilter}
                  onChange={(event) => {
                    setTagFilter(event.target.value);
                    // Keep the selection scoped to the rows currently visible.
                    setSelected(new Set());
                  }}
                />
                <label className="flex items-center gap-2 pb-2 text-sm text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={visibleKeywords.length > 0 && visibleKeywords.every((row) => selected.has(rowKey(row)))}
                    onChange={toggleAll}
                    className="h-4 w-4"
                  />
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
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.term}`}
                      checked={selected.has(rowKey(row))}
                      onChange={() => toggle(rowKey(row))}
                      className="h-4 w-4"
                    />
                  ),
                },
                { key: "term", label: "Keyword" },
                { key: "project", label: "Project", render: (row) => row.project?.name ?? "—" },
                { key: "market", label: "Market", render: (row) => `${row.country} · ${row.language}` },
                { key: "volume", label: "Avg monthly searches", render: (row) => fmt(row.searchVolume) },
                {
                  key: "volumeSource",
                  label: "Volume source",
                  render: (row) =>
                    row.searchVolumeSource ? (
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-midnight-800">{labelSource(row.searchVolumeSource)}</span>
                    ) : (
                      <span className="text-slate-500">unavailable</span>
                    ),
                },
                {
                  key: "notes",
                  label: "Notes",
                  render: (row) =>
                    row.notes ? (
                      <span className="block max-w-[16rem] truncate text-xs text-slate-600 dark:text-slate-300" title={row.notes}>
                        {row.notes}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">No notes</span>
                    ),
                },
                {
                  key: "tags",
                  label: "Tags",
                  render: (row) =>
                    (row.tags || []).length > 0 ? (
                      <span className="flex flex-wrap gap-1">
                        {row.tags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setTagFilter(tag)}
                            className="rounded-full border border-electric-200 bg-electric-50 px-2 py-0.5 text-xs text-electric-800 hover:border-electric-400 dark:border-electric-900 dark:bg-electric-950 dark:text-electric-100"
                            title={`Show keywords tagged “${tag}”`}
                          >
                            {tag}
                          </button>
                        ))}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">None</span>
                    ),
                },
                { key: "savedAt", label: "Saved", render: (row) => new Date(row.savedAt).toLocaleDateString() },
                {
                  key: "edit",
                  label: "",
                  render: (row) => (
                    <Button variant="secondary" onClick={() => startEdit(row)} className="px-2 py-1 text-xs">
                      Notes & tags
                    </Button>
                  ),
                },
              ]}
              rows={visibleKeywords}
              getRowKey={rowKey}
              filter={textFilter}
              emptyMessage={tagFilter ? `No keywords tagged “${tagFilter}”.` : "No saved keywords."}
            />
          </Card>
        </>
      )}
    </div>
  );
}
