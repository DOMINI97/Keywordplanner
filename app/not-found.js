import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <p className="text-sm font-medium uppercase tracking-wide text-teal-700 dark:text-teal-300">404</p>
      <h1 className="mt-2 text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        This workspace page does not exist. It may have been moved or renamed.
      </p>
      <Link
        href="/"
        className="mt-6 inline-block rounded-md bg-teal-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-teal-800"
      >
        Back to homepage
      </Link>
    </div>
  );
}
