'use client';
import { useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Chips input: Enter or comma adds, Backspace on empty removes the last. Accessible remove buttons. */
export function TagInput({
  id,
  value,
  onChange,
  placeholder,
  max = 12,
  invalid,
  describedBy,
}: {
  id: string;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  max?: number;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [draft, setDraft] = useState('');

  const add = (raw: string) => {
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!items.length) return;
    const next = [...value];
    for (const it of items) {
      if (next.length >= max) break;
      if (!next.some((v) => v.toLowerCase() === it.toLowerCase())) next.push(it.slice(0, 40));
    }
    onChange(next);
    setDraft('');
  };

  return (
    <div
      className={cn(
        'flex min-h-11 w-full flex-wrap items-center gap-2 rounded-btn border-2 border-line bg-card px-2 py-[6px] focus-within:shadow-hard-3',
        invalid && 'border-ember-ink bg-bad/30',
      )}
    >
      {value.map((tag) => (
        <span key={tag} className="inline-flex items-center gap-1 rounded-chip border-2 border-line bg-paper-2 py-[2px] pl-2 pr-1 text-[14px] font-semibold">
          {tag}
          <button
            type="button"
            className="inline-flex size-6 items-center justify-center rounded-chip hover:bg-ink hover:text-paper"
            aria-label={`Remove ${tag}`}
            onClick={() => onChange(value.filter((v) => v !== tag))}
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        onChange={(e) => {
          if (e.target.value.includes(',')) add(e.target.value);
          else setDraft(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(draft);
          } else if (e.key === 'Backspace' && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => add(draft)}
        placeholder={value.length ? '' : placeholder}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        disabled={value.length >= max}
        className="min-w-[140px] flex-1 bg-transparent px-1 py-1 text-[16px] outline-none placeholder:text-muted/80"
      />
    </div>
  );
}
