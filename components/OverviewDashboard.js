"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Icon } from "@/components/Icon";
import { Alert, Card, EmptyState, Loading, PageHeader, StatCard } from "@/components/ui";

function formatDate(value) {
  return new Date(value).toLocaleString();
}

export function OverviewDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/overview")
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Overview failed");
        if (active) setData(body);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return <Alert tone="error">{error}</Alert>;
  }
  if (!data) {
    return <Loading label="Loading workspace counts…" />;
  }

  const cards = [
    ["Researched keywords", data.researchedKeywords],
    ["Saved keywords", data.savedKeywords],
    ["Projects", data.projects],
  ];

  const quickStart = [
    {
      href: "/explorer",
      icon: "magnifying-glass",
      title: "Find keywords",
      body: "Save a term and collect its metrics automatically.",
    },
    {
      href: "/trends",
      icon: "chart-line",
      title: "Explore trends",
      body: "See interest over time, regions and related searches.",
    },
    {
      href: "/database",
      icon: "database",
      title: "Review your library",
      body: "Filter, compare and export everything you have saved.",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Overview"
        description={data.notice}
      />

      <section className="grid gap-3 sm:grid-cols-3">
        {quickStart.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="group flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition-colors hover:border-electric-400 dark:border-midnight-700 dark:bg-midnight-900 dark:hover:border-electric-500"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-electric-50 text-electric-600 dark:bg-electric-950 dark:text-electric-300">
              <Icon name={item.icon} />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-sm font-semibold">
                {item.title}
                <Icon name="arrow-right" className="text-[10px] text-slate-400 transition-transform group-hover:translate-x-0.5" />
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{item.body}</span>
            </span>
          </Link>
        ))}
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        {cards.map(([label, value]) => (
          <StatCard key={label} label={label} value={value} />
        ))}
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <Card title="Search trend">
          {data.trendSeries.length === 0 ? (
            <EmptyState>
              No trend series yet. KeywordLab will not draw a sample chart.
            </EmptyState>
          ) : (
            <div className="mt-3 h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.trendSeries}>
                  <XAxis dataKey="label" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="value" fill="#0f766e" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card title="Top opportunity keywords">
          {data.opportunities.length === 0 ? (
            <EmptyState>
              No opportunity scores yet. Scores are calculated only from real data in later modules.
            </EmptyState>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-midnight-700">
              {data.opportunities.map((item) => (
                <li key={item.id} className="flex justify-between py-2">
                  <span>{item.term}</span>
                  <span className="text-slate-500">{item.score}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent keywords">
          {data.recentKeywords.length === 0 ? (
            <EmptyState>No keywords stored. Add one from Keyword Explorer.</EmptyState>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-midnight-700">
              {data.recentKeywords.map((item) => (
                <li key={item.id} className="flex justify-between py-2">
                  <span>{item.term}</span>
                  <span className="text-slate-500">{item.country}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent activity">
          {data.activity.length === 0 ? (
            <EmptyState>No research jobs yet. Activity appears when keywords are researched.</EmptyState>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-midnight-700">
              {data.activity.map((item) => (
                <li key={item.id} className="flex justify-between gap-4 py-2">
                  <span>{item.query}</span>
                  <span className="shrink-0 text-slate-500">
                    {item.status} · {formatDate(item.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
      <Card title="API integrations">
        <ul className="mt-3 space-y-2 text-sm">
          {data.integrations.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-4">
              <span>
                {item.name}
                <span className="block text-slate-500">{item.note}</span>
              </span>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-midnight-800">
                {item.configured ? "Configured" : "Not configured"}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
