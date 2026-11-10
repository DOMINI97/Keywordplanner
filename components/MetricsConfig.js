"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Loading } from "@/components/ui";

const REQUIRED_VARS = [
  ["GOOGLE_ADS_DEVELOPER_TOKEN", "Developer token from your Google Ads manager account"],
  ["GOOGLE_ADS_CUSTOMER_ID", "Customer ID of the account with keyword planning access"],
  ["GOOGLE_ADS_CLIENT_ID", "OAuth client ID from Google Cloud console"],
  ["GOOGLE_ADS_CLIENT_SECRET", "OAuth client secret"],
  ["GOOGLE_ADS_REFRESH_TOKEN", "OAuth refresh token with AdWords scope"],
];
const OPTIONAL_VARS = [["GOOGLE_ADS_LOGIN_CUSTOMER_ID", "Optional manager (MCC) account ID, digits only"]];

export default function MetricsConfig() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    fetch("/api/metrics/status")
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load provider status");
        setStatus(body);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return <Alert tone="error">{error}</Alert>;
  }
  if (!status) {
    return <Loading label="Loading provider status…" />;
  }

  return (
    <section className="space-y-3">
      {status.providers.map((provider) => (
        <Card key={provider.id}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-medium">{provider.name}</p>
              <p className="text-sm text-slate-500">{provider.note}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2 py-1 text-xs ${provider.configured ? "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-100" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}`}>
              {provider.configured ? "Configured" : "Not configured"}
            </span>
          </div>
          {provider.credentials ? (
            <div className="mt-3 space-y-1">
              {[...REQUIRED_VARS, ...OPTIONAL_VARS].map(([envVar, description]) => {
                const present = provider.credentials[envVar];
                return (
                  <p key={envVar} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className={`mt-0.5 inline-block h-2 w-2 rounded-full ${present ? "bg-teal-600" : "bg-slate-300 dark:bg-slate-700"}`} aria-hidden="true" />
                    <span>
                      <code>{envVar}</code> — {description}{" "}
                      <span className="text-slate-400">({present ? "present" : "missing"})</span>
                    </span>
                  </p>
                );
              })}
              <p className="pt-1 text-xs text-slate-500">
                Set these in <code>.env</code> and restart the server. Values are never displayed, logged, or stored.
              </p>
            </div>
          ) : null}
        </Card>
      ))}
      <div className="flex items-center gap-3">
        <Button variant="secondary" onClick={load}>Refresh status</Button>
        <p className="text-xs text-slate-500">{status.notice}</p>
      </div>
    </section>
  );
}
