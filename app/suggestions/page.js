"use client";

import { useEffect, useState } from "react";
import { MARKETS } from "@/lib/markets";
import { LANGUAGES } from "@/lib/languages";
import { Alert, Button, Card, DataTable, Loading, PageHeader, SelectField } from "@/components/ui";

const marketOptions = MARKETS.map((market) => ({ value: market.code, label: market.label }));
const languageOptions = LANGUAGES.map((language) => ({ value: language.code, label: language.label }));

const MODE_OPTIONS = [
  { value: "related", label: "Related suggestions" },
  { value: "questions", label: "Question keywords" },
  { value: "alphabet", label: "Alphabetical expansion (more requests)" },
];

const PROVIDER_OPTIONS = [
  { value: "google_autocomplete", label: "Google Autocomplete" },
  { value: "google_trends", label: "Google Trends (may be unavailable)" },
  { value: "local_combinations", label: "Local long-tail combinations" },
];

const STATUS_TONES = {
  ok: "bg-electric-50 text-electric-800 dark:bg-electric-950 dark:text-electric-100",
  cached: "bg-slate-100 text-slate-700 dark:bg-midnight-800 dark:text-slate-200",
  failed: "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
};

export default function SuggestionsPage() {
  const [seedText, setSeedText] = useState("");
  const [country, setCountry] = useState("PK");
  const [language, setLanguage] = useState("en");
  const [modes, setModes] = useState(["related", "questions"]);
  const [providers, setProviders] = useState(["google_autocomplete", "local_combinations"]);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/projects")
      .then(async (response) => {
        const body = await response.json();
        if (response.ok) setProjects(body.projects || []);
      })
      .catch(() => {});
  }, []);

  function toggle(list, value, setter) {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }

  async function runDiscovery(event) {
    event.preventDefault();
    setRunning(true);
    setError("");
    setMessage("");
    setResult(null);
    setSelected(new Set());
    try {
      const response = await fetch("/api/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seeds: seedText, country, language, modes, providers }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Discovery failed");
      setResult(body);
      if (body.suggestions.length === 0) {
        setMessage("No suggestions were returned for these seeds.");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  function toggleSelected(term) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(term)) next.delete(term);
      else next.add(term);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => (current.size === result.suggestions.length ? new Set() : new Set(result.suggestions.map((row) => row.term))));
  }

  async function saveSelected() {
    if (selected.size === 0) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/discovery/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terms: [...selected], country, language, projectId: projectId || undefined }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save keywords");
      setMessage(
        body.skipped > 0
          ? `Saved ${body.saved} keywords, skipped ${body.skipped}${body.errors.length ? ` (e.g. ${body.errors[0]})` : ""}.`
          : `Saved ${body.saved} keywords.`,
      );
      setSelected(new Set());
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Keyword Suggestions"
        description="Generate suggestions from a seed keyword. Suggestions are not confirmed Google searches and carry no search volume."
      />
      <form onSubmit={runDiscovery} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900">
        <div className="grid gap-3 sm:grid-cols-[1fr_150px_150px_auto]">
          <label className="text-sm">
            Seed keywords (one per line, up to 10)
            <textarea
              value={seedText}
              onChange={(event) => setSeedText(event.target.value)}
              required
              rows={2}
              placeholder={"e.g. running shoes\nhiking boots"}
              className="mt-1 w-full rounded-md border border-slate-300 bg-transparent px-3 py-2 dark:border-midnight-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-electric-700"
            />
          </label>
          <SelectField label="Country" value={country} onChange={(event) => setCountry(event.target.value)} options={marketOptions} />
          <SelectField label="Language" value={language} onChange={(event) => setLanguage(event.target.value)} options={languageOptions} />
          <Button type="submit" className="self-end" disabled={running}>Find suggestions</Button>
        </div>
        <div className="flex flex-wrap gap-4 text-sm text-slate-600 dark:text-slate-300">
          {MODE_OPTIONS.map((option) => (
            <label key={option.value} className="flex items-center gap-2">
              <input type="checkbox" checked={modes.includes(option.value)} onChange={() => toggle(modes, option.value, setModes)} className="h-4 w-4" />
              {option.label}
            </label>
          ))}
          {PROVIDER_OPTIONS.map((option) => (
            <label key={option.value} className="flex items-center gap-2">
              <input type="checkbox" checked={providers.includes(option.value)} onChange={() => toggle(providers, option.value, setProviders)} className="h-4 w-4" />
              {option.label}
            </label>
          ))}
        </div>
      </form>
      {running ? <Loading label="Collecting suggestions from providers…" /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}
      {result ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {result.providers.map((provider) => (
              <span key={provider.id} className={`rounded-full px-2 py-1 ${STATUS_TONES[provider.status]}`}>
                {provider.label}: {provider.summary || provider.status}
                {provider.error ? ` (${provider.error})` : ""} · {provider.count} raw
              </span>
            ))}
          </div>
          {result.notice ? <Alert tone="info">{result.notice}</Alert> : null}
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">Optional project
              <select
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                className="mt-1 block rounded-md border border-slate-300 bg-transparent px-3 py-2 dark:border-midnight-700"
              >
                <option value="">No project</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>{project.name}</option>
                ))}
              </select>
            </label>
            <Button onClick={saveSelected} disabled={saving || selected.size === 0}>
              {saving ? "Saving…" : `Save ${selected.size || ""} selected`}
            </Button>
          </div>
          <Card>
            <div className="flex items-center justify-between pb-2">
              <h2 className="text-sm font-medium">
                {result.suggestions.length} suggestions for {result.seeds.length > 1 ? `${result.seeds.length} seeds` : `“${result.seed}”`}
              </h2>
              <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={selected.size > 0 && selected.size === result.suggestions.length} onChange={toggleAll} className="h-4 w-4" />
                Select all
              </label>
            </div>
            <DataTable
              columns={[
                {
                  key: "select",
                  label: "",
                  render: (row) => (
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.term}`}
                      checked={selected.has(row.term)}
                      onChange={() => toggleSelected(row.term)}
                      className="h-4 w-4"
                    />
                  ),
                },
                { key: "term", label: "Keyword" },
                ...(result.seeds.length > 1
                  ? [
                      {
                        key: "seeds",
                        label: "From seeds",
                        render: (row) => (
                          <span className="text-xs text-slate-500">{(row.seeds || []).join(", ")}</span>
                        ),
                      },
                    ]
                  : []),
                {
                  key: "sources",
                  label: "Sources",
                  render: (row) => (
                    <span className="text-xs text-slate-500">
                      {row.sources.join(", ")}
                      {row.kinds.length ? ` · ${row.kinds.join(", ")}` : ""}
                    </span>
                  ),
                },
              ]}
              rows={result.suggestions}
              getRowKey={(row) => row.term}
              emptyMessage="No suggestions returned. Try a different seed, or enable more expansion modes."
            />
          </Card>
        </>
      ) : null}
    </div>
  );
}
