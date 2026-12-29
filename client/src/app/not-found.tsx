import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-5xl font-bold">404</h1>
      <p>This page does not exist.</p>
      <Link href="/" className="rounded-lg bg-blue-600 px-5 py-2 text-white">
        Go to Home
      </Link>
    </main>
  );
}
