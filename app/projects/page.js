"use client";

import { useEffect, useState } from "react";
import { MARKETS } from "@/lib/markets";
import { Alert, Button, EmptyState, Loading, PageHeader, SelectField, TextField } from "@/components/ui";

const marketOptions = MARKETS.map((market) => ({ value: market.code, label: market.label }));

export default function ProjectsPage() {
  const [name, setName] = useState("");
  const [market, setMarket] = useState("PK");
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch("/api/projects");
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Could not load projects");
    setProjects(body.projects);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, market }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error || "Could not create project");
      return;
    }
    setName("");
    await load();
  }

  return (
    <div className="space-y-5">
      <PageHeader title="My Projects" description="Group keyword research per website or campaign." />
      <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900 sm:grid-cols-[1fr_180px_auto]">
        <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} required />
        <SelectField label="Market" value={market} onChange={(event) => setMarket(event.target.value)} options={marketOptions} />
        <Button type="submit" className="self-end">Create project</Button>
      </form>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {projects === null ? (
        <Loading label="Loading projects…" />
      ) : projects.length === 0 ? (
        <EmptyState title="No projects yet.">Create your first project above to start grouping keywords.</EmptyState>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-midnight-700 dark:border-midnight-700 dark:bg-midnight-900">
          {projects.map((project) => (
            <li key={project.id} className="flex items-center justify-between p-4 text-sm">
              <span>{project.name}</span>
              <span className="text-slate-500">
                {project.market} · {project._count.keywords} keywords
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
