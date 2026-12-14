import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// UI components are plain .js files containing JSX (the project convention),
// which the Node test runner cannot parse. These lightweight checks guard the
// responsive-table contract without adding a DOM/JSX test dependency.
function read(relativePath) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("responsive table layouts", () => {
  it("ships one reusable card renderer", () => {
    const cards = read("components/TableCards.js");
    expect(cards).toContain("export function TableCards");
    expect(cards).toContain('className="space-y-3"');
    expect(cards).toContain("sm:grid-cols-2");
  });

  it("keeps desktop tables and swaps in cards below the lg breakpoint", () => {
    for (const file of ["components/DataTable.js", "components/ui.js"]) {
      const source = read(file);
      expect(source).toContain("TableCards");
      expect(source).toContain("lg:block");
      expect(source).toContain('className="lg:hidden"');
      expect(source).toContain("<table");
    }
  });

  it("exposes mobile sorting wherever desktop columns are sortable", () => {
    const source = read("components/DataTable.js");
    expect(source).toContain("sortableColumns");
    expect(source).toContain("changeMobileSort");
    expect(source).toContain("ascending");
    expect(source).toContain("descending");
  });
});
