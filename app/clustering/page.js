"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Loading, PageHeader, SelectField } from "@/components/ui";

const MODE_OPTIONS = [
  { value: "phrase", label: "Phrase similarity (fuzzy)" },
  { value: "exact", label: "Exact keyword grouping" },
  { value: "topic", label: "Topic grouping" },
  { value: "intent", label: "Search intent grouping" },
];

export default function ClusteringPage() {
  const [mode, setMode] = useState("phrase");
  const [groups, setGroups] = useState(null);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function cluster(selectedMode = mode) {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/intelligence/clusters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: selectedMode }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Clustering failed");
      setGroups(body.groups);
      setNotice(body.notice);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    cluster("phrase");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Keyword Clustering"
        description="Group your stored keywords by exact match, phrase similarity, dominant topic, or classified intent. All clustering runs locally."
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          cluster();
        }}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900 sm:grid-cols-[1fr_auto]"
      >
        <SelectField label="Clustering mode" value={mode} onChange={(event) => setMode(event.target.value)} options={MODE_OPTIONS} />
        <Button type="submit" className="self-end" disabled={loading}>Cluster keywords</Button>
      </form>
      {loading ? <Loading label="Grouping keywords…" /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {groups === null && !loading ? (
        <EmptyState>Run a clustering mode to see groups.</EmptyState>
      ) : null}
      {groups !== null && groups.length === 0 ? (
        <EmptyState title="No keywords to cluster.">Save or discover keywords first.</EmptyState>
      ) : null}
      {groups !== null && groups.length > 0 ? (
        <section className="grid gap-3 lg:grid-cols-2">
          {groups.map((group) => (
            <Card key={group.label}>
              <div className="flex items-center justify-between">
                <p className="font-medium">{group.label}</p>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-midnight-800">{group.terms.length}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {group.terms.map((term) => (
                  <span key={term} className="rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 dark:bg-midnight-800 dark:text-slate-300">
                    {term}
                  </span>
                ))}
              </div>
            </Card>
          ))}
        </section>
      ) : null}
    </div>
  );
}
