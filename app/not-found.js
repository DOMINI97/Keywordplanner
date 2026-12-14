import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <p className="text-sm font-medium uppercase tracking-wide text-sunset-600 dark:text-sunset-400">404</p>
      <h1 className="mt-2 text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        This workspace page does not exist. It may have been moved or renamed.
      </p>
      <Link
        href="/"
        className="mt-6 inline-block rounded-md bg-gradient-to-r from-electric-500 to-sunset-500 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-opacity hover:opacity-90"
      >
        Back to homepage
      </Link>
    </div>
  );
}
