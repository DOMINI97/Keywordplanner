"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

function nextPath() {
  if (typeof window === "undefined") return "/overview";
  const value = new URLSearchParams(window.location.search).get("next");
  return value && value.startsWith("/") ? value : "/overview";
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (new URLSearchParams(window.location.search).get("mode") === "register") {
      setMode("register");
    }
    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((body) => {
        if (!cancelled && body.user) router.replace(nextPath());
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/auth/${mode === "login" ? "login" : "register"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, name: mode === "register" ? name : undefined }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Authentication failed.");
      router.replace(nextPath());
      router.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function switchMode() {
    setMode((value) => (value === "login" ? "register" : "login"));
    setError("");
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm dark:border-midnight-700 dark:bg-midnight-900">
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-sunset-500">KeywordLab</p>
          <h1 className="mt-1 text-2xl font-semibold">{mode === "login" ? "Sign in" : "Create your account"}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {mode === "login"
              ? "Your keywords and history are private to your account."
              : "Each account keeps its own keywords, projects, and research history."}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {mode === "register" ? (
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700 dark:text-slate-300">Name (optional)</span>
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-electric-500 dark:border-midnight-700 dark:bg-midnight-950"
              />
            </label>
          ) : null}
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700 dark:text-slate-300">Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-electric-500 dark:border-midnight-700 dark:bg-midnight-950"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700 dark:text-slate-300">Password</span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-electric-500 dark:border-midnight-700 dark:bg-midnight-950"
            />
            {mode === "register" ? <span className="mt-1 block text-xs text-slate-500">At least 8 characters.</span> : null}
          </label>

          {error ? (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-electric-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-electric-500 disabled:opacity-60"
          >
            {loading ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-500">
          {mode === "login" ? "No account yet?" : "Already have an account?"}{" "}
          <button type="button" onClick={switchMode} className="underline hover:text-electric-600">
            {mode === "login" ? "Create one" : "Sign in"}
          </button>
        </p>
        <p className="mt-2 text-center">
          <a href="/explorer" className="text-xs text-slate-500 underline hover:text-electric-600">
            Continue without an account (5 keywords)
          </a>
        </p>
      </div>
    </div>
  );
}
