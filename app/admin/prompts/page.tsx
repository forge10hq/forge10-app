'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { callFunction, supabase, type Tables } from '@/lib/supabase';
import { env } from '@/lib/env';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RequireRole } from '@/components/forge/RequireRole';
import { Card, Container, Eyebrow, PageTitle } from '@/components/forge/bits';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/forge/states';

type Log = Pick<Tables<'ai_logs'>, 'id' | 'prompt_name' | 'model' | 'latency_ms' | 'input_tokens' | 'output_tokens' | 'ok' | 'error' | 'created_at'>;
type Prompt = { name: string; version: string | null; text: string };
type Group = { key: string; prompt: string; model: string; calls: number; failed: number; median: number | null; slowest: number | null; tokIn: number; tokOut: number };

const DAY_MS = 86_400_000;
const LOG_LIMIT = 300;
/** The Gemini free tier counts requests per model per day; quotas reset at midnight Pacific time. */
const FREE_DAILY_REQUESTS = 20;

const secs = (ms: number | null) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)}s`);
const num = (n: number) => n.toLocaleString('en-IN');

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Start of the current Gemini quota day (midnight in America/Los_Angeles). */
function quotaDayStart(now: Date): Date {
  const la = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const offset = now.getTime() - la.getTime();
  la.setHours(0, 0, 0, 0);
  return new Date(la.getTime() + offset);
}

function Prompts() {
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; logs: Log[]; prompts: Prompt[] | null; promptError: string | null }>({
    status: 'loading',
    logs: [],
    prompts: null,
    promptError: null,
  });
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.logs.length ? 'ready' : 'loading' }));
    const [logs, prompts] = await Promise.all([
      supabase()
        .from('ai_logs')
        .select('id, prompt_name, model, latency_ms, input_tokens, output_tokens, ok, error, created_at')
        .order('created_at', { ascending: false })
        .limit(LOG_LIMIT),
      callFunction<{ prompts: Prompt[] }>('files', { action: 'prompts' }).then(
        (r) => ({ ok: true as const, prompts: r.prompts }),
        (e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : 'Could not load the prompts.' }),
      ),
    ]);
    setNow(Date.now());
    if (logs.error) return setState((s) => ({ ...s, status: 'error' }));
    setState({
      status: 'ready',
      logs: logs.data ?? [],
      prompts: prompts.ok ? prompts.prompts : null,
      promptError: prompts.ok ? null : prompts.message,
    });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  const { groups, perModel, dayCalls } = useMemo(() => {
    const since = now - DAY_MS;
    const recent = state.logs.filter((l) => new Date(l.created_at).getTime() >= since);
    const map = new Map<string, Log[]>();
    for (const l of recent) {
      const k = `${l.prompt_name}|${l.model}`;
      map.set(k, [...(map.get(k) ?? []), l]);
    }
    const groups: Group[] = [...map.entries()]
      .map(([key, ls]) => {
        const lat = ls.map((l) => l.latency_ms).filter((x): x is number => x != null);
        return {
          key,
          prompt: ls[0].prompt_name,
          model: ls[0].model ?? '—',
          calls: ls.length,
          failed: ls.filter((l) => !l.ok).length,
          median: median(lat),
          slowest: lat.length ? Math.max(...lat) : null,
          tokIn: ls.reduce((a, l) => a + (l.input_tokens ?? 0), 0),
          tokOut: ls.reduce((a, l) => a + (l.output_tokens ?? 0), 0),
        };
      })
      .sort((a, b) => b.calls - a.calls);
    const dayStart = now ? quotaDayStart(new Date(now)).getTime() : 0;
    const perModel = new Map<string, number>();
    for (const l of state.logs) if (new Date(l.created_at).getTime() >= dayStart) perModel.set(l.model ?? '—', (perModel.get(l.model ?? '—') ?? 0) + 1);
    return { groups, perModel: [...perModel.entries()].sort((a, b) => b[1] - a[1]), dayCalls: recent.length };
  }, [state.logs, now]);

  if (state.status === 'loading') return <PageSkeleton cards={2} />;
  if (state.status === 'error') return <ErrorState title="Could not load AI logs" onRetry={load} />;

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Eyebrow>Forge10 admin</Eyebrow>
          <PageTitle>Prompts and AI calls</PageTitle>
          <p className="m-0 max-w-[70ch] text-[15px] text-muted">
            Read-only. Prompts change only through code review. Every AI call is logged with its model, tokens, latency and any error.
          </p>
        </div>
        <Button variant="secondary" onClick={load}>
          <RefreshCw aria-hidden="true" /> Refresh
        </Button>
      </div>

      <Card shadow={4} className="flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={env.aiTier === 'free' ? 'warn' : 'ok'}>{env.aiTier === 'free' ? 'Free tier' : 'Paid tier'}</Badge>
          <span className="text-[15px]">
            {env.aiTier === 'free'
              ? 'Cost: ₹0. Google may use free-tier prompts to improve its products, so only test or consenting pilot data.'
              : 'Paid tier: cost = tokens × the model’s price on Google’s pricing page. Prompts are not used to train Google models.'}
          </span>
        </div>
        {perModel.length > 0 && (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Requests today per model">
            {perModel.map(([model, n]) => (
              <li key={model} className="rounded-chip border-2 border-line bg-card px-3 py-1 font-mono text-[13px]">
                {model}: {n}
                {env.aiTier === 'free' && !model.startsWith('gemini-live') ? ` / ${FREE_DAILY_REQUESTS}` : ''} today
              </li>
            ))}
          </ul>
        )}
        <p className="m-0 font-mono text-[12px] text-muted">
          “Today” follows Google’s quota day (midnight Pacific, 13:30 IST). Free-tier text models allow about {FREE_DAILY_REQUESTS} requests per model per day.
        </p>
      </Card>

      <section aria-labelledby="sum-h" className="flex flex-col gap-4">
        <h2 id="sum-h" className="m-0 font-display text-[24px] font-extrabold tracking-[-0.02em]">
          Last 24 hours · {dayCalls} calls
        </h2>
        {groups.length === 0 ? (
          <EmptyState title="No AI calls in the last 24 hours" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Prompt · model</TableHead>
                <TableHead className="text-right">Calls</TableHead>
                <TableHead className="text-right">Errors</TableHead>
                <TableHead className="text-right">Median</TableHead>
                <TableHead className="text-right">Slowest</TableHead>
                <TableHead className="text-right">Tokens in / out</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((g) => (
                <TableRow key={g.key}>
                  <TableCell>
                    <span className="font-mono text-[13px]">{g.prompt}</span>
                    <span className="block font-mono text-[11px] text-muted">{g.model}</span>
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{g.calls}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {g.failed ? <span className="font-bold text-ember-ink">{`${g.failed} (${Math.round((g.failed / g.calls) * 100)}%)`}</span> : '0'}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{secs(g.median)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{secs(g.slowest)}</TableCell>
                  <TableCell className="text-right font-mono text-[13px] tabular-nums">
                    {num(g.tokIn)} / {num(g.tokOut)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="calls-h" className="flex flex-col gap-4">
        <h2 id="calls-h" className="m-0 font-display text-[24px] font-extrabold tracking-[-0.02em]">
          Recent calls
        </h2>
        {state.logs.length === 0 ? (
          <EmptyState title="No AI calls yet" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Prompt · model</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="text-right">Latency</TableHead>
                <TableHead className="text-right">Tokens</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.logs.slice(0, 100).map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="whitespace-nowrap font-mono text-[12px]">
                    {new Date(l.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </TableCell>
                  <TableCell>
                    <span className="font-mono text-[13px]">{l.prompt_name}</span>
                    <span className="block font-mono text-[11px] text-muted">{l.model}</span>
                  </TableCell>
                  <TableCell>
                    {l.ok ? (
                      <Badge tone="ok">OK</Badge>
                    ) : (
                      <span className="flex flex-col gap-1">
                        <Badge tone="bad" className="w-fit">
                          Failed
                        </Badge>
                        {l.error && <span className="max-w-[40ch] break-words text-[12px] text-body">{l.error.slice(0, 160)}</span>}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono text-[13px] tabular-nums">{secs(l.latency_ms)}</TableCell>
                  <TableCell className="text-right font-mono text-[13px] tabular-nums">
                    {l.input_tokens ?? '—'} / {l.output_tokens ?? '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="prompts-h" className="flex flex-col gap-4">
        <h2 id="prompts-h" className="m-0 font-display text-[24px] font-extrabold tracking-[-0.02em]">
          Prompt files
        </h2>
        <p className="m-0 max-w-[70ch] text-[14px] text-muted">
          Each brain prepends <span className="font-mono">_global</span>. The interviewers include <span className="font-mono">interviewer-rules</span>. Served by an
          Edge Function, not the public site, so candidates cannot read the rubrics.
        </p>
        {state.promptError ? (
          <ErrorState title="Could not load the prompt files" body={state.promptError} onRetry={load} />
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {(state.prompts ?? []).map((p) => (
              <li key={p.name}>
                <details className="group rounded-card border-2 border-line bg-card">
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-4">
                    <span className="font-mono text-[15px] font-bold">{p.name}.md</span>
                    {p.version && <Badge tone="muted">{p.version}</Badge>}
                  </summary>
                  <pre className="m-0 max-h-[60vh] overflow-auto whitespace-pre-wrap break-words border-t-2 border-line bg-paper p-4 font-mono text-[13px] leading-[1.55]">
                    {p.text}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={['admin']}>
      <Container className="py-10">
        <Prompts />
      </Container>
    </RequireRole>
  );
}
