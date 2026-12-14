// Sidebar navigation. Order is intentional: it mirrors the research workflow
// (find → analyse → store → report). `group` powers the sectioned sidebar so a
// new user is not faced with one long flat list of thirteen links.
export const NAV_GROUPS = ["Research", "Analyse", "Library", "Workspace"];

export const NAV_ITEMS = [
  { href: "/overview", label: "Overview", icon: "gauge-high", group: "Research" },
  { href: "/explorer", label: "Keyword Explorer", icon: "magnifying-glass", group: "Research" },
  { href: "/research", label: "Hybrid Research", icon: "wand-magic-sparkles", group: "Research" },
  { href: "/suggestions", label: "Keyword Suggestions", icon: "lightbulb", group: "Research" },
  { href: "/trends", label: "Search Trends", icon: "chart-line", group: "Research" },
  { href: "/difficulty", label: "Keyword Difficulty", icon: "gauge-high", group: "Analyse" },
  { href: "/clustering", label: "Keyword Clustering", icon: "diagram-project", group: "Analyse" },
  { href: "/serp", label: "SERP Explorer", icon: "list-ul", group: "Analyse" },
  { href: "/competitors", label: "Competitor Research", icon: "binoculars", group: "Analyse" },
  { href: "/database", label: "Keyword Database", icon: "database", group: "Library" },
  { href: "/projects", label: "My Projects", icon: "folder-open", group: "Library" },
  { href: "/saved", label: "Saved Keywords", icon: "bookmark", group: "Library" },
  { href: "/reports", label: "Reports and Exports", icon: "file-arrow-down", group: "Library" },
  { href: "/settings", label: "Settings", icon: "gear", group: "Workspace" },
];
