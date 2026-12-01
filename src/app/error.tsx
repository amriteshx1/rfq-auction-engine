'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section role="alert"><h1>Unable to load this page</h1><p>Please try again</p><button className="button primary" onClick={reset}>Try again</button></section>;
}
