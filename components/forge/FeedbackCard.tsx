import { Sparkles } from 'lucide-react';
import type { MyFeedback } from '@/lib/builder';

/** A builder's own feedback after the role closes: what went well and one thing to improve. Never scores. */
export function FeedbackCard({ feedback }: { feedback: MyFeedback }) {
  return (
    <section aria-label="Your feedback" className="flex flex-col gap-3 rounded-card border-2 border-line bg-paper-2 p-5">
      <h3 className="m-0 inline-flex items-center gap-2 font-mono text-[13px] font-bold uppercase tracking-[0.06em] text-ember-ink">
        <Sparkles className="size-4" aria-hidden="true" /> Your feedback
      </h3>
      <div className="flex flex-col gap-1">
        <h4 className="m-0 text-[15px] font-bold">What went well</h4>
        <ul className="m-0 flex flex-col gap-1 pl-5 text-[15px] leading-[1.55]">
          {feedback.strengths.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-1">
        <h4 className="m-0 text-[15px] font-bold">One thing to work on</h4>
        <p className="m-0 text-[15px] leading-[1.55]">{feedback.improvement}</p>
      </div>
      <p className="m-0 font-mono text-[11px] text-muted">Written from the review of your code and your interview. It does not include scores.</p>
    </section>
  );
}
