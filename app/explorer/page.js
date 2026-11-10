"use client";

import { useEffect, useState } from "react";
import { MARKETS } from "@/lib/markets";
import { Alert, Button, DataTable, Loading, PageHeader, SelectField, TextField } from "@/components/ui";

const marketOptions = MARKETS.map((market) => ({ value: market.code, label: market.label }));

export default function ExplorerPage() {
  const [term, setTerm] = useState("");
  const [country, setCountry] = useState("US");
  const [rows, setRows] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch("/api/keywords");
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Could not load keywords");
    setRows(body.keywords);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    const response = await fetch("/api/keywords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ term, country }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error || "Could not save keyword");
      return;
    }
    setTerm("");
    setMessage("Saved without search volume. No provider is configured.");
    await load();
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Keyword Explorer"
        description="Store a term for later research. Volume, CPC, and difficulty are omitted until a real source returns them."
      />
      <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-[1fr_160px_auto]">
        <TextField label="Keyword" value={term} onChange={(event) => setTerm(event.target.value)} required />
        <SelectField label="Market" value={country} onChange={(event) => setCountry(event.target.value)} options={marketOptions} />
        <Button type="submit" className="self-end">Save keyword</Button>
      </form>
      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {rows === null ? (
        <Loading label="Loading keywords…" />
      ) : (
        <DataTable
          columns={[
            { key: "term", label: "Keyword" },
            { key: "country", label: "Market" },
            { key: "volume", label: "Search volume", render: () => <span className="text-slate-500">Not available</span> },
          ]}
          rows={rows}
          getRowKey={(row) => row.id}
          emptyMessage="No stored keywords."
        />
      )}
    </div>
  );
}
