"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, Moon, Sun, Search } from "lucide-react";
import { NAV_ITEMS } from "@/lib/nav";

export function AppShell({ children }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem("keywordlab-theme");
    const next = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("keywordlab-theme", next ? "dark" : "light");
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <aside className={`${open ? "block" : "hidden"} border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block`}>
        <div className="flex items-center gap-2 px-5 py-5">
          <Search className="h-5 w-5 text-teal-600" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold tracking-wide">KeywordLab</p>
            <p className="text-xs text-slate-500">Personal research</p>
          </div>
        </div>
        <nav className="space-y-1 px-3 pb-6" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`block rounded-lg px-3 py-2 text-sm ${active ? "bg-teal-50 font-medium text-teal-800 dark:bg-teal-950 dark:text-teal-100" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
          <button className="rounded-md p-2 lg:hidden" onClick={() => setOpen((value) => !value)} aria-label="Open navigation">
            <Menu className="h-5 w-5" />
          </button>
          <p className="text-sm text-slate-500">Local workspace · no paid data required</p>
          <button onClick={toggleTheme} className="rounded-md border border-slate-200 p-2 dark:border-slate-700" aria-label="Toggle color theme">
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
