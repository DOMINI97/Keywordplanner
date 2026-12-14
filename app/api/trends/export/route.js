import { trendsRoute } from "@/lib/trendsRoute";
import { storedTrendsForKeyword } from "@/lib/trendsModule";

const KINDS = {
  interest: ["date", "interest_index"],
  regions: ["region", "region_code", "interest_index"],
  "related-queries": ["query", "type", "score_or_growth"],
  "related-topics": ["topic", "topic_id", "type", "score_or_growth"],
};

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows) {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export const GET = trendsRoute(async ({ request, user }) => {
  const { searchParams } = new URL(request.url);
  const kind = searchParams.get("kind") || "interest";
  const format = (searchParams.get("format") || "csv").toLowerCase();
  if (!KINDS[kind]) throw new Error("Choose a supported export kind.");
  if (format !== "csv") throw new Error("Only CSV export is supported for Trends data.");

  const stored = await storedTrendsForKeyword({
    userId: user.id,
    term: searchParams.get("term") || "",
    country: (searchParams.get("country") || "US").toUpperCase(),
    language: searchParams.get("language") || "en",
  });
  if (!stored.found) throw new Error("No stored Trends data matches that keyword.");

  let rows;
  if (kind === "interest") {
    rows = stored.series.map((point) => [point.date, point.value]);
  } else if (kind === "regions") {
    rows = stored.regions.map((row) => [row.regionName, row.regionCode || "", row.interestScore]);
  } else if (kind === "related-queries") {
    rows = stored.relatedQueries.map((row) => [row.query, row.queryType, row.score ?? ""]);
  } else {
    rows = stored.relatedTopics.map((row) => [row.topic, row.topicId || "", row.topicType, row.score ?? ""]);
  }

  if (!rows.length) throw new Error("No stored rows to export for that keyword yet.");

  const header = [
    ...KINDS[kind],
    "country",
    "term",
    "source",
    "exported_notice",
  ];
  const notices = {
    interest: "Relative interest index 0-100 per request; not search volume.",
    regions: "Relative regional interest 0-100 within this keyword; not search volume.",
    "related-queries": "Top scores are relative interest 0-100; rising scores are percentage growth. Not search volume.",
    "related-topics": "Top scores are relative interest 0-100; rising scores are percentage growth. Not search volume.",
  };
  const notice = notices[kind];
  const body = toCsv([
    header,
    ...rows.map((row) => [...row, stored.country, stored.term, "Google Trends", notice]),
  ]);

  const safeTerm = stored.term.replace(/[^a-z0-9-_]+/gi, "-").slice(0, 60) || "trends";
  return new Response(`\uFEFF${body}`, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="trends-${kind}-${safeTerm}.csv"`,
      "cache-control": "no-store",
    },
  });
}, { bucket: "export", fallback: "Trends export failed." });
