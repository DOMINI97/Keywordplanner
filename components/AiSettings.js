"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Loading, SelectField, TextField } from "@/components/ui";

const MODE_OPTIONS = [
  { value: "auto", label: "Automatic fallback (local first)" },
  { value: "local", label: "Ollama local only" },
  { value: "cloud", label: "Gemini cloud only" },
  { value: "manual", label: "Manual provider selection" },
];

const PROVIDER_OPTIONS = [
  { value: "ollama", label: "Ollama (local)" },
  { value: "gemini", label: "Google Gemini (cloud)" },
];

function ProviderStatus({ provider }) {
  if (!provider) return null;
  const tone = provider.configured && provider.reachable
    ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
    : provider.configured
      ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
      : "border-slate-200 bg-slate-50 text-slate-700 dark:border-midnight-700 dark:bg-midnight-900 dark:text-slate-200";
  return (
    <div className={`rounded-xl border p-3 text-sm ${tone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{provider.label}</p>
        <span className="rounded-full bg-white/70 px-2 py-0.5 text-xs dark:bg-black/20">
          {!provider.configured ? "Not configured" : provider.reachable ? "Reachable" : "Configured · unreachable"}
        </span>
      </div>
      <p className="mt-1 text-xs opacity-80">
        Default model: <span className="font-mono">{provider.defaultModel}</span>
        {provider.endpoint ? <> · Endpoint: <span className="font-mono">{provider.endpoint}</span></> : null}
      </p>
      {provider.configured ? (
        <p className="mt-1 text-xs opacity-80">
          {provider.models?.length
            ? `${provider.models.length} model${provider.models.length === 1 ? "" : "s"} available: ${provider.models.slice(0, 6).join(", ")}${provider.models.length > 6 ? "…" : ""}`
            : provider.error
              ? `Health check: ${provider.error}`
              : "No models reported."}
        </p>
      ) : (
        <p className="mt-1 text-xs opacity-80">
          Set {provider.envVars?.join(" and ")} on the server to enable this provider.
        </p>
      )}
    </div>
  );
}

export default function AiSettings() {
  const [preference, setPreference] = useState(null);
  const [status, setStatus] = useState(null);
  const [form, setForm] = useState({
    mode: "auto",
    provider: "ollama",
    ollamaModel: "",
    geminiModel: "",
    fallback: true,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const applyPreference = useCallback((next) => {
    if (!next) return;
    setPreference(next);
    setForm({
      mode: next.mode || "auto",
      provider: next.provider || "ollama",
      ollamaModel: next.ollamaModel || "",
      geminiModel: next.geminiModel || "",
      fallback: next.fallback !== false,
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const settingsResponse = await fetch("/api/ai/settings", { cache: "no-store" });
      const settingsBody = await settingsResponse.json();
      if (!settingsResponse.ok) throw new Error(settingsBody.error || "Could not load AI settings");
      applyPreference(settingsBody.preference);
      setStatus(settingsBody.status || null);

      // Health checks are separate so the form renders immediately.
      fetch("/api/ai/status", { cache: "no-store" })
        .then((response) => response.json())
        .then((body) => {
          if (body && !body.error) {
            setStatus(body);
            if (body.preference) applyPreference(body.preference);
          }
        })
        .catch(() => {});
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [applyPreference]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/ai/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: form.mode,
          provider: form.mode === "manual" ? form.provider : form.provider || null,
          ollamaModel: form.ollamaModel || null,
          geminiModel: form.geminiModel || null,
          fallback: form.fallback,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save AI settings");
      applyPreference(body.preference);
      if (body.status) setStatus(body.status);
      setMessage("AI settings saved. New research runs will use this selection.");
      fetch("/api/ai/status", { cache: "no-store" })
        .then((res) => res.json())
        .then((next) => {
          if (next && !next.error) setStatus(next);
        })
        .catch(() => {});
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading && !preference) return <Loading label="Loading AI provider settings…" />;

  const ollama = status?.providers?.ollama;
  const gemini = status?.providers?.gemini;

  return (
    <Card
      title="AI providers"
      description="Local Ollama and cloud Gemini. Credentials and the Ollama endpoint stay in server-side environment variables; only selection and model names are saved."
    >
      <form onSubmit={save} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Default AI mode"
            value={form.mode}
            onChange={(event) => setForm((current) => ({ ...current, mode: event.target.value }))}
            options={MODE_OPTIONS}
          />
          <SelectField
            label="Manual provider"
            value={form.provider}
            onChange={(event) => setForm((current) => ({ ...current, provider: event.target.value }))}
            options={PROVIDER_OPTIONS}
            disabled={form.mode !== "manual"}
          />
          <TextField
            label="Ollama model override"
            value={form.ollamaModel}
            onChange={(event) => setForm((current) => ({ ...current, ollamaModel: event.target.value }))}
            placeholder={ollama?.defaultModel || "llama3.2"}
            autoComplete="off"
          />
          <TextField
            label="Gemini model override"
            value={form.geminiModel}
            onChange={(event) => setForm((current) => ({ ...current, geminiModel: event.target.value }))}
            placeholder={gemini?.defaultModel || "gemini-2.5-flash"}
            autoComplete="off"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={form.fallback}
            onChange={(event) => setForm((current) => ({ ...current, fallback: event.target.checked }))}
            className="h-4 w-4"
          />
          Allow automatic fallback when the selected provider fails
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save AI settings"}</Button>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {preference?.stored ? "Saved account preference" : "Using server environment defaults"}
            {status?.plan?.length ? ` · plan: ${status.plan.join(" → ")}` : ""}
          </p>
        </div>
      </form>

      {error ? <div className="mt-3"><Alert tone="error">{error}</Alert></div> : null}
      {message ? <div className="mt-3"><Alert tone="success">{message}</Alert></div> : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <ProviderStatus provider={ollama} />
        <ProviderStatus provider={gemini} />
      </div>

      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        Cloud credentials: set <span className="font-mono">GEMINI_API_KEY</span> (server-side).
        Local endpoint: set <span className="font-mono">OLLAMA_BASE_URL</span> and optionally
        <span className="font-mono"> OLLAMA_MODEL</span>. Keys are never sent to the browser, logged, or saved in the database.
      </p>
    </Card>
  );
}
