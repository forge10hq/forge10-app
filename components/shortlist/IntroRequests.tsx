'use client';
import { useEffect, useState } from 'react';
import type { RankingEntry } from '@/lib/report';
import { formatDate } from '@/lib/utils';
import { dbRoom, type Decision } from './decisions';

/** Admin: which intros the company asked for, and which of them Forge10 has to make by hand. */
export function IntroRequests({ roleId, ranking }: { roleId: string; ranking: RankingEntry[] }) {
  const [rows, setRows] = useState<Record<string, Decision> | 'error' | null>(null);
  useEffect(() => {
    let live = true;
    dbRoom(roleId)
      .load()
      .then((d) => live && setRows(d))
      .catch(() => live && setRows('error'));
    return () => {
      live = false;
    };
  }, [roleId]);
  if (rows === 'error') return <p className="m-0 text-[15px] text-body">Could not load intro requests. Reload the page to try again.</p>;
  const asked = rows ? ranking.filter((e) => rows[e.submission_id]?.intro_requested_at) : [];
  if (!rows || !asked.length) return null;
  return (
    <section aria-labelledby="intros-h" className="flex flex-col gap-3 rounded-card border-2 border-ember bg-card p-5">
      <h2 id="intros-h" className="m-0 font-display text-[22px] font-extrabold tracking-[-0.02em]">
        Intro requests
      </h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[15px]">
        {asked.map((e) => {
          const d = rows[e.submission_id];
          return (
            <li key={e.submission_id}>
              <strong>{e.name}</strong>, {formatDate(d.intro_requested_at!)}.{' '}
              {d.email ? 'The company has their email.' : 'They have not agreed to share their email: ask them, then introduce them by hand.'}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
