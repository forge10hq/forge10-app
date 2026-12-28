'use client';
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

/**
 * Text that arrives in bursts (a poll about once a second), revealed word by word at an even pace.
 * New words come out white-hot and cool to the normal text colour.
 */
export function ForgeText({ text, everyMs, onDone }: { text: string; everyMs: number; onDone?: () => void }) {
  const still = useReducedMotion();
  const words = text.replace(/\*\*|__|^#+\s/gm, '').match(/\S+\s*/g) ?? [];
  const total = words.length;
  const [shown, setShown] = useState(0);
  const target = useRef(total);
  useEffect(() => {
    target.current = total;
  }, [total]);
  useEffect(() => {
    if (still) return;
    const STEP = 50;
    // Spread what is waiting over the time until the next poll, so the pace stays even.
    const t = setInterval(() => setShown((n) => Math.min(target.current, n + Math.max(1, Math.ceil(((target.current - n) * STEP) / everyMs)))), STEP);
    return () => clearInterval(t);
  }, [still, everyMs]);
  const finished = still || shown >= total;
  useEffect(() => {
    if (!onDone || !finished) return;
    const t = setTimeout(onDone, 700); // let the last words cool
    return () => clearTimeout(t);
  }, [onDone, finished]);

  const box = useRef<HTMLDivElement>(null);
  const n = still ? total : Math.min(shown, total);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [n]);

  return (
    <div ref={box} aria-hidden="true" className="max-h-[52dvh] overflow-hidden whitespace-pre-wrap text-[17px] leading-[1.65]">
      {words.slice(0, n).map((w, i) => (
        <span key={i} className={i === 0 || !still ? 'forged' : undefined}>
          {w}
        </span>
      ))}
      <span className="forge-cursor" />
    </div>
  );
}
