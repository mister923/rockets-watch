import { useEffect, useState } from 'react';

/** Long boards turn a page every few seconds, so no row is ever lost off the bottom of the frame. */
export function usePages<T>(rows: T[], size: number, seconds = 9): { rows: T[]; page: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (pages < 2) return;
    const timer = setInterval(() => setTurn((t) => t + 1), seconds * 1000);
    return () => clearInterval(timer);
  }, [pages, seconds]);
  const page = turn % pages;
  return { rows: rows.slice(page * size, page * size + size), page };
}
