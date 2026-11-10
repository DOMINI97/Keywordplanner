import { EmptyState, PageHeader } from "@/components/ui";

export function ModulePage({ title, summary }) {
  return (
    <section className="space-y-4">
      <PageHeader title={title} description={summary} />
      <EmptyState title="Not built yet.">
        This module ships in a later week of the development programme. The navigation and data layer are ready for it.
      </EmptyState>
    </section>
  );
}
