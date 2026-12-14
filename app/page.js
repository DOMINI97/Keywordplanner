import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Card } from "@/components/ui";

export const metadata = {
  title: "KeywordLab — honest keyword research on your own machine",
  description:
    "A local-first keyword research workspace. Suggestions, trends, difficulty, clustering and SERP analysis with honest, source-labelled data.",
};

const FEATURES = [
  {
    icon: "magnifying-glass",
    title: "Keyword Explorer",
    body: "Save keywords with market and language context, keep provenance, and track every metric update over time.",
  },
  {
    icon: "wand-magic-sparkles",
    title: "Suggestions & related queries",
    body: "Google autocomplete, Trends related queries and local long-tail generators combined into one list.",
  },
  {
    icon: "chart-line",
    title: "Trends & verified metrics",
    body: "Relative interest over time from Google Trends, plus verified search volume and bids via the Google Ads API when you connect it.",
  },
  {
    icon: "shield-halved",
    title: "Difficulty & SERP analysis",
    body: "Top-page analysis of stored SERP snapshots and difficulty scoring that only runs when enough data exists.",
  },
  {
    icon: "diagram-project",
    title: "Clustering",
    body: "Group keywords by phrase overlap or semantics so research becomes an actionable content plan.",
  },
  {
    icon: "file-arrow-down",
    title: "Database & exports",
    body: "Everything lands in your local PostgreSQL database. Filter, compare, save into collections and export CSV, JSON or Excel.",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-12">
      <section className="hero-aurora rounded-2xl border border-slate-200 bg-white p-8 dark:border-midnight-700 dark:bg-midnight-900 sm:p-12">
        <p className="text-sm font-medium uppercase tracking-wide text-sunset-600 dark:text-sunset-400">
          Local-first SEO research
        </p>
        <span className="mt-3 block h-1 w-16 rounded-full bg-gradient-to-r from-electric-500 to-sunset-500" />
        <h1 className="mt-3 max-w-3xl text-4xl font-semibold leading-tight sm:text-5xl">
          Keyword research on your own machine, with data you can trust.
        </h1>
        <p className="mt-4 max-w-2xl text-base text-slate-600 dark:text-slate-300">
          KeywordLab keeps every keyword, SERP snapshot and metric in your local database. Data
          from free and connected providers is always labelled with its source — and missing
          numbers are shown as missing, never invented.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link
            href="/explorer"
            className="inline-flex items-center gap-2 rounded-md bg-gradient-to-r from-electric-500 to-sunset-500 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-opacity hover:opacity-90"
          >
            Start researching
            <Icon name="arrow-right" className="text-sm" />
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-midnight-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Sign in
          </Link>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          No account needed for your first 5 keywords — create one when you are ready to keep them.
        </p>
      </section>

      <section>
        <h2 className="text-2xl font-semibold">Everything in one workspace</h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
          Ten connected modules cover the full research loop, from first idea to export.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <Card key={feature.title}>
              <Icon name={feature.icon} className="text-xl text-electric-600" />
              <h3 className="mt-3 text-sm font-semibold">{feature.title}</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{feature.body}</p>
            </Card>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-midnight-700 dark:bg-midnight-900 sm:p-8">
        <Icon name="lock" className="text-xl text-sunset-500" />
        <h2 className="mt-3 text-2xl font-semibold">Private by design</h2>
        <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
          Guest keywords are stored against a hashed client IP, then move into your account when you sign
          up. Your account keeps your keywords, projects and history separate from everyone else. There is
          no analytics or tracking, and provider credentials live only in environment variables on your
          machine. Requests leave your computer only when you ask a data provider for something.
        </p>
        <Link
          href="/privacy"
          className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-electric-700 hover:underline dark:text-electric-300"
        >
          Read the privacy policy
          <Icon name="arrow-right" className="text-sm" />
        </Link>
      </section>

      <footer className="border-t border-slate-200 pt-6 text-sm text-slate-500 dark:border-midnight-700">
        <p>
          KeywordLab · Personal research tool ·{" "}
          <Link href="/privacy" className="hover:underline">
            Privacy policy
          </Link>
        </p>
      </footer>
    </div>
  );
}
