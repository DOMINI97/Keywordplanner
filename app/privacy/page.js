export const metadata = {
  title: "Privacy Policy — KeywordLab",
  description: "How KeywordLab handles data: local-first storage, env-only credentials, and exactly which third-party providers see your queries.",
};

function Section({ title, children }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold">Privacy policy</h1>
        <p className="mt-1 text-sm text-slate-500">Last updated: November 16, 2026</p>
      </header>

      <Section title="What KeywordLab is">
        <p>
          KeywordLab is a self-hosted, local-first keyword research tool. It runs on your own
          computer against your own database. There is no KeywordLab server, no account system and
          no central collection of data.
        </p>
      </Section>

      <Section title="What is stored, and where">
        <p>
          All research data — keywords, projects, collections, suggestions, SERP snapshots and
          captured metrics — is stored in the PostgreSQL database configured on your machine via
          the <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-midnight-800">DATABASE_URL</code>{" "}
          environment variable. Nothing is replicated anywhere else.
        </p>
        <p>
          The only client-side storage is a small local preference: your light/dark theme choice in
          your browser&apos;s localStorage. KeywordLab sets no cookies and runs no analytics or
          tracking scripts.
        </p>
      </Section>

      <Section title="Credentials">
        <p>
          Credentials for optional data providers (Google Ads, Google Search Console, an external
          SERP provider) are read from environment variables in your local <code>.env</code> file.
          They are never returned by the API, never written to the database and never embedded in
          pages. OAuth tokens are sent only to the corresponding provider&apos;s token endpoint over
          HTTPS.
        </p>
      </Section>

      <Section title="Third-party requests">
        <p>
          Requests leave your computer only when you explicitly ask for data. Depending on the
          providers you configure, outbound requests go to:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Google Ads API</strong> (googleads.googleapis.com, oauth2.googleapis.com) —
            verified search volume, competition and bid metrics for keywords you choose to query.
            Governed by Google&apos;s privacy policy.
          </li>
          <li>
            <strong>Google Trends</strong> (trends.google.com) — relative interest and related
            queries. Free, unofficial endpoint, requested only when you view trends data.
          </li>
          <li>
            <strong>Google Search Console API</strong> (searchconsole.googleapis.com) — your own
            verified properties&apos; query data.
          </li>
          <li>
            <strong>External SERP provider</strong> (your own configured endpoint) — live search
            results for keywords you choose to look up. KeywordLab never scrapes search engines
            directly.
          </li>
        </ul>
        <p>
          Only the keyword terms, market/language parameters and, for Search Console, your
          site URL are sent to these providers. Nothing else about your database contents, files or
          machine leaves with them.
        </p>
      </Section>

      <Section title="What we never do">
        <ul className="list-disc space-y-1 pl-5">
          <li>We never sell, share or aggregate your data.</li>
          <li>We never invent search volumes or metrics; unavailable data is shown as unavailable.</li>
          <li>We never phone home — there is no telemetry of any kind.</li>
        </ul>
      </Section>

      <Section title="Your control">
        <p>
          You can delete any keyword, collection or project from the interface at any time, and you
          can remove all data by dropping the database or deleting the Docker/Postgres volume. You
          can revoke provider access at any time in the respective Google or provider account
          settings.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          If this policy changes, the updated date above will change. This is a personal research
          tool; the policy exists so you can verify the app&apos;s behaviour against its claims.
        </p>
      </Section>
    </article>
  );
}
