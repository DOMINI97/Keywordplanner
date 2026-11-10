import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata = {
  title: "KeywordLab",
  description: "Local keyword research workspace",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
