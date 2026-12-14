"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Loading, PageHeader, SelectField, TextField } from "@/components/ui";
import { MARKETS } from "@/lib/markets";
import { LANGUAGES } from "@/lib/languages";
import { SOURCE_LABELS } from "@/lib/sources";

const marketOptions = MARKETS.map((market) => ({ value: market.code, label: market.label }));
const languageOptions = LANGUAGES.map((language) => ({ value: language.code, label: language.label }));

const SCOPE_OPTIONS = [
  { value: "database", label: "Whole keyword database" },
  { value: "collection", label: "One collection" },
  { value: "project", label: "One project" },
];

export default function ReportsPage() {
  const [scope, setScope] = useState("database");
  const [format, setFormat] = useState("csv");
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [language, setLanguage] = useState("");
  const [collections, setCollections] = useState([]);
  const [projects, setProjects] = useState([]);
  const [collectionId, setCollectionId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/collections")
      .then(async (response) => {
        const body = await response.json();
        if (response.ok) setCollections(body.collections || []);
      })
      .catch(() => {});
    fetch("/api/projects")
      .then(async (response) => {
        const body = await response.json();
        if (response.ok) setProjects(body.projects || []);
      })
      .catch(() => {});
  }, []);

  async function download() {
    setDownloading(true);
    setError("");
    setMessage("");
    try {
      const params = new URLSearchParams({ scope, format });
      if (scope === "collection") {
        if (!collectionId) throw new Error("Select the collection to export.");
        params.set("id", collectionId);
      }
      if (scope === "project") {
        if (!projectId) throw new Error("Select the project to export.");
        params.set("id", projectId);
      }
      if (scope === "database") {
        if (query) params.set("query", query);
        if (country) params.set("country", country);
        if (language) params.set("language", language);
      }
      const response = await fetch(`/api/export?${params.toString()}`);
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "Could not build the export.");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = match ? match[1] : `keywordlab-export.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(link.href);
      setMessage("Export downloaded. Cells are empty where a metric was never captured — nothing is estimated.");
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports and Exports"
        description="Download stored research as CSV, an Excel workbook (XLSX) or JSON. Every row keeps its source labels; missing metrics stay empty instead of being estimated."
      />
      <Card title="Build an export">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Scope" value={scope} onChange={(event) => setScope(event.target.value)} options={SCOPE_OPTIONS} />
          <SelectField
            label="Format"
            value={format}
            onChange={(event) => setFormat(event.target.value)}
            options={[
              { value: "csv", label: "CSV (opens in Excel)" },
              { value: "xlsx", label: "Excel workbook (XLSX)" },
              { value: "json", label: "JSON" },
            ]}
          />
          {scope === "collection" ? (
            collections.length > 0 ? (
              <SelectField
                label="Collection"
                value={collectionId}
                onChange={(event) => setCollectionId(event.target.value)}
                options={[{ value: "", label: "Choose a collection…" }, ...collections.map((collection) => ({ value: collection.id, label: `${collection.name} (${collection.keywordCount})` }))]}
              />
            ) : (
              <EmptyState>No collections exist yet. Save keywords into one from the Suggestions page first.</EmptyState>
            )
          ) : null}
          {scope === "project" ? (
            projects.length > 0 ? (
              <SelectField
                label="Project"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                options={[{ value: "", label: "Choose a project…" }, ...projects.map((project) => ({ value: project.id, label: project.name }))]}
              />
            ) : (
              <EmptyState>No projects exist yet. Create one from My Projects first.</EmptyState>
            )
          ) : null}
          {scope === "database" ? (
            <>
              <TextField label="Term contains (optional)" value={query} onChange={(event) => setQuery(event.target.value)} />
              <SelectField label="Country (optional)" value={country} onChange={(event) => setCountry(event.target.value)} options={[{ value: "", label: "All markets" }, ...marketOptions]} />
              <SelectField label="Language (optional)" value={language} onChange={(event) => setLanguage(event.target.value)} options={[{ value: "", label: "All languages" }, ...languageOptions]} />
            </>
          ) : null}
        </div>
        <div className="mt-4">
          <Button onClick={download} disabled={downloading}>{downloading ? "Preparing export…" : "Download export"}</Button>
        </div>
      </Card>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}
      <Card title="What each source label means">
        <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
          {Object.entries(SOURCE_LABELS).map(([source, label]) => (
            <li key={source}>
              <span className="font-medium">{label}</span> — {source}
            </li>
          ))}
          <li>
            <span className="font-medium">Unavailable</span> — the cell is empty; KeywordLab never estimates missing values during export.
          </li>
        </ul>
      </Card>
    </div>
  );
}
