"use client";
export default function ErrorFallback({reset}:{reset:()=>void}) {
  return <main className="shell"><h1>Workspace unavailable</h1><button onClick={reset}>Retry</button></main>;
}
