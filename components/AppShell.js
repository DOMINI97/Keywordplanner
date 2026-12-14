"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { NAV_GROUPS, NAV_ITEMS } from "@/lib/nav";

function NavLink({ item, active, onNavigate }) {
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`group flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors ${
        active
          ? "bg-electric-50 font-medium text-electric-700 dark:bg-electric-950/70 dark:text-electric-200"
          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-midnight-800 dark:hover:text-white"
      }`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs ${
          active
            ? "bg-electric-500 text-white"
            : "bg-slate-100 text-slate-500 group-hover:bg-white group-hover:text-electric-600 dark:bg-midnight-800 dark:text-slate-400 dark:group-hover:bg-midnight-700 dark:group-hover:text-electric-300"
        }`}
      >
        <Icon name={item.icon || "circle"} />
      </span>
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

export function AppShell({ children }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    if (pathname === "/login") return;
    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((body) => setUser(body.user || null))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, [pathname]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  }

  useEffect(() => {
    const stored = window.localStorage.getItem("keywordlab-theme");
    // Midnight Black is the default identity; the toggle still persists light.
    const next = stored ? stored === "dark" : true;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("keywordlab-theme", next ? "dark" : "light");
  }

  if (pathname === "/login") {
    return <div className="min-h-screen">{children}</div>;
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[264px_1fr]">
      {open ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-sm lg:hidden"
        />
      ) : null}

      <aside
        className={`${
          open ? "fixed inset-y-0 left-0 z-40 flex w-[280px] max-w-[85vw] flex-col" : "hidden"
        } border-r border-slate-200 bg-white dark:border-midnight-700 dark:bg-midnight-900 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-auto lg:flex-col`}
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-5 dark:border-midnight-800">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-electric-500 to-sunset-500 text-white shadow-sm">
            <Icon name="magnifying-glass" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-wide">KeywordLab</p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">Private research workspace</p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="ml-auto rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-midnight-800 lg:hidden"
            aria-label="Close navigation"
          >
            <Icon name="xmark" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Primary">
          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {group}
                </p>
                <div className="space-y-1">
                  {items.map((item) => (
                    <NavLink
                      key={item.href}
                      item={item}
                      active={pathname === item.href}
                      onNavigate={() => setOpen(false)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-3 dark:border-midnight-800">
          {user ? (
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-midnight-800/60">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-electric-500 text-xs font-semibold text-white">
                  {user.email.slice(0, 1).toUpperCase()}
                </span>
                <p className="min-w-0 truncate text-xs font-medium text-slate-700 dark:text-slate-200" title={user.email}>
                  {user.email}
                </p>
              </div>
              <button
                type="button"
                onClick={signOut}
                className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-500 transition-colors hover:bg-white hover:text-electric-600 dark:hover:bg-midnight-900 dark:hover:text-electric-300"
              >
                <Icon name="arrow-right-from-bracket" />
                Sign out
              </button>
            </div>
          ) : authChecked ? (
            <div className="rounded-xl border border-electric-200 bg-electric-50 p-3 dark:border-electric-900 dark:bg-electric-950/40">
              <p className="text-xs font-semibold text-electric-800 dark:text-electric-200">Guest workspace</p>
              <p className="mt-1 text-[11px] leading-relaxed text-electric-700/80 dark:text-electric-200/70">
                Try up to 5 keywords without an account. Create one to keep them and unlock every module.
              </p>
              <Link
                href="/login?mode=register&next=%2Fexplorer"
                onClick={() => setOpen(false)}
                className="mt-2 flex items-center justify-center gap-1.5 rounded-lg bg-electric-600 px-2 py-1.5 text-xs font-medium text-white transition-colors hover:bg-electric-500"
              >
                Create free account
              </Link>
              <Link
                href="/login?next=%2Fexplorer"
                onClick={() => setOpen(false)}
                className="mt-1.5 block text-center text-[11px] text-electric-700 underline dark:text-electric-300"
              >
                Already have an account? Sign in
              </Link>
            </div>
          ) : null}
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur dark:border-midnight-700 dark:bg-midnight-900/90 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:border-electric-400 hover:text-electric-600 dark:border-midnight-700 dark:text-slate-300 lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open navigation"
            >
              <Icon name="bars" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                {NAV_ITEMS.find((item) => item.href === pathname)?.label || "Workspace"}
              </p>
              <p className="hidden truncate text-xs text-slate-500 dark:text-slate-400 sm:block">
                {user ? `Signed in as ${user.email}` : authChecked ? "Guest mode · up to 5 keywords" : "Private workspace"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {user ? (
              <button
                type="button"
                onClick={signOut}
                className="hidden rounded-lg border border-slate-200 px-3 py-1.5 text-xs transition-colors hover:border-electric-400 hover:text-electric-600 dark:border-midnight-700 dark:text-slate-300 sm:inline-flex"
              >
                Sign out
              </button>
            ) : authChecked ? (
              <Link
                href="/login?next=%2Fexplorer"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs transition-colors hover:border-electric-400 hover:text-electric-600 dark:border-midnight-700 dark:text-slate-300"
              >
                Sign in
              </Link>
            ) : null}
            <button
              onClick={toggleTheme}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:border-electric-400 hover:text-electric-600 dark:border-midnight-700 dark:text-slate-300"
              aria-label="Toggle color theme"
            >
              {dark ? <Icon name="sun" /> : <Icon name="moon" />}
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
