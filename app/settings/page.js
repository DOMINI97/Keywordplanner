import { integrationStatus } from "@/lib/overview";
import { Card, PageHeader } from "@/components/ui";
import AiSettings from "@/components/AiSettings";
import MetricsConfig from "@/components/MetricsConfig";

export default function SettingsPage() {
  const items = integrationStatus();
  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        description="Paid APIs are optional. Secrets stay in environment variables and are never written into the interface or the database."
      />
      <AiSettings />
      <MetricsConfig />
      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item.id}>
            <Card>
              <p className="font-medium">{item.name}</p>
              <p className="text-slate-500">{item.note}</p>
              <p className="mt-2">
                {item.configured ? "Configured" : "Not configured"} · {item.required ? "Required" : "Optional"}
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
