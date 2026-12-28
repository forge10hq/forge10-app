'use client';
/** The decision room: Call / Maybe / Pass, a private note, and Request intro, per candidate. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CircleHelp, Mail, Phone, X } from 'lucide-react';
import { friendlyDbError, supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { EASE } from './heat';

export type Choice = 'call' | 'maybe' | 'pass';
export type Decision = { decision: Choice | null; note: string; intro_requested_at: string | null; email: string | null };
export type RoomApi = {
  load: () => Promise<Record<string, Decision>>;
  save: (id: string, d: Pick<Decision, 'decision' | 'note'>) => Promise<void>;
  requestIntro: (id: string) => Promise<Pick<Decision, 'intro_requested_at' | 'email'>>;
};
export type Room = {
  get: (id: string) => Decision;
  save: (id: string, patch: Partial<Pick<Decision, 'decision' | 'note'>>) => void;
  requestIntro: (id: string) => Promise<void>;
  counts: Record<Choice, number>;
};

const EMPTY: Decision = { decision: null, note: '', intro_requested_at: null, email: null };

/** Real shortlists: decisions live in the database, visible to the role's owner and Forge10 only. */
export function dbRoom(roleId: string): RoomApi {
  const check = (error: Parameters<typeof friendlyDbError>[0] | null) => {
    if (error) throw new Error(friendlyDbError(error));
  };
  return {
    async load() {
      const { data, error } = await supabase().rpc('shortlist_room', { p_role_id: roleId });
      check(error);
      return Object.fromEntries((data ?? []).map((r) => [r.submission_id, { ...EMPTY, ...r, decision: r.decision as Choice | null }]));
    },
    async save(id, d) {
      const { error } = await supabase().rpc('save_decision', { p_submission_id: id, p_decision: d.decision ?? '', p_note: d.note });
      check(error);
    },
    async requestIntro(id) {
      const { data, error } = await supabase().rpc('request_intro', { p_submission_id: id });
      check(error);
      return data as unknown as Pick<Decision, 'intro_requested_at' | 'email'>;
    },
  };
}

/** /demo: kept in this browser only. */
export function localRoom(key: string, emails: Record<string, string>): RoomApi {
  const read = (): Record<string, Decision> => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}');
    } catch {
      return {};
    }
  };
  const write = (id: string, patch: Partial<Decision>) => {
    const all = read();
    try {
      localStorage.setItem(key, JSON.stringify({ ...all, [id]: { ...EMPTY, ...all[id], ...patch } }));
    } catch {
      /* private mode: keep it in memory only */
    }
  };
  return {
    load: async () => read(),
    save: async (id, d) => write(id, d),
    requestIntro: async (id) => {
      const intro = { intro_requested_at: new Date().toISOString(), email: emails[id] ?? null };
      write(id, intro);
      return intro;
    },
  };
}

export function useRoom(api: RoomApi | undefined): Room | null {
  const [all, setAll] = useState<Record<string, Decision>>({});
  const latest = useRef(all);
  const update = useCallback((id: string, patch: Partial<Decision>) => {
    latest.current = { ...latest.current, [id]: { ...EMPTY, ...latest.current[id], ...patch } };
    setAll(latest.current);
  }, []);

  useEffect(() => {
    if (!api) return;
    let live = true;
    api
      .load()
      .then((d) => {
        if (!live) return;
        latest.current = d;
        setAll(d);
      })
      .catch((e) => toast.error(`Could not load your decisions. ${(e as Error).message}`));
    return () => {
      live = false;
    };
  }, [api]);

  if (!api) return null;
  const counts = { call: 0, maybe: 0, pass: 0 };
  for (const d of Object.values(all)) if (d.decision) counts[d.decision]++;
  return {
    counts,
    get: (id) => all[id] ?? EMPTY,
    save: (id, patch) => {
      const before = latest.current[id] ?? EMPTY;
      update(id, patch);
      const { decision, note } = latest.current[id];
      api.save(id, { decision, note }).catch((e) => {
        update(id, { decision: before.decision });
        toast.error(`Not saved. ${(e as Error).message}`);
      });
    },
    requestIntro: async (id) => {
      try {
        update(id, await api.requestIntro(id));
      } catch (e) {
        toast.error(`Could not request the intro. ${(e as Error).message}`);
      }
    },
  };
}

const CHOICES = [
  { v: 'call', label: 'Call', Icon: Phone, on: 'border-ember bg-ember text-coal' },
  { v: 'maybe', label: 'Maybe', Icon: CircleHelp, on: 'border-gold bg-warn text-ink' },
  { v: 'pass', label: 'Pass', Icon: X, on: 'border-stone bg-hairline text-ink' },
] as const;

export function ChoiceButtons({ id, name, room, compact }: { id: string; name: string; room: Room; compact?: boolean }) {
  const now = room.get(id).decision;
  return (
    <div role="group" aria-label={`Your decision on ${name}`} className={cn('grid grid-cols-3 gap-2', compact && 'gap-1')}>
      {CHOICES.map(({ v, label, Icon, on }) => (
        <motion.button
          key={v}
          type="button"
          aria-pressed={now === v}
          aria-label={`${label}: ${name}`}
          whileTap={{ scale: 0.94 }}
          onClick={() => room.save(id, { decision: now === v ? null : v })}
          className={cn(
            'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-btn border-2 px-2 text-[14px] font-bold transition-colors duration-300',
            now === v ? on : 'border-line bg-transparent text-body hover:border-ink hover:text-ink',
          )}
        >
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          <span className={cn(compact && 'sm:max-xl:sr-only')}>{label}</span>
        </motion.button>
      ))}
    </div>
  );
}

export function DecisionPanel({ id, name, room, demo }: { id: string; name: string; room: Room; demo?: boolean }) {
  const d = room.get(id);
  const [note, setNote] = useState(d.note);
  const [busy, setBusy] = useState(false);
  return (
    <section aria-label="Decision room" className="flex flex-col gap-4 rounded-card border-2 border-line bg-card p-4 sm:p-5">
      <h3 className="m-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-ember-ink">Your decision</h3>
      <ChoiceButtons id={id} name={name} room={room} />
      <label className="flex flex-col gap-1.5 text-[14px] font-bold">
        Private note
        <Textarea
          rows={2}
          maxLength={2000}
          value={note}
          placeholder="Only you see this. Saved when you click away."
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== d.note && room.save(id, { note })}
        />
      </label>
      <AnimatePresence mode="wait" initial={false}>
        {d.intro_requested_at ? (
          <motion.div
            key="contact"
            role="status"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={EASE}
            className="flex flex-col gap-1 rounded-btn border-2 border-ember bg-ember/10 p-4"
          >
            {d.email ? (
              <>
                <span className="text-[14px] text-body">{name}’s email</span>
                <a href={`mailto:${d.email}`} className="break-all font-mono text-[17px] font-bold text-ink">
                  {d.email}
                </a>
                {demo && <span className="text-[13px] text-muted">Sample address. On a real shortlist you get the candidate’s own.</span>}
              </>
            ) : (
              <>
                <span className="font-bold">Intro requested</span>
                <span className="text-[14px] text-body">This candidate has not agreed to share their email yet. Forge10 will ask them, then introduce you.</span>
              </>
            )}
          </motion.div>
        ) : (
          <motion.div key="ask" exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <Button
              variant="ember"
              className="w-full sm:w-auto"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await room.requestIntro(id);
                setBusy(false);
              }}
            >
              <Mail aria-hidden="true" /> {busy ? 'Requesting…' : 'Request intro'}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
