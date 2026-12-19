import ReactMarkdown from 'react-markdown';

/** Safe Markdown (no raw HTML) styled to the Forge10 type scale. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="text-[16px] leading-[1.6] text-body [&_a]:underline [&_code]:rounded-chip [&_code]:bg-paper-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[14px] [&_h1]:mb-2 [&_h1]:mt-4 [&_h1]:font-display [&_h1]:text-[22px] [&_h1]:font-extrabold [&_h1]:text-ink [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:font-display [&_h2]:text-[19px] [&_h2]:font-extrabold [&_h2]:text-ink [&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:font-bold [&_h3]:text-ink [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-6 [&>*:first-child]:mt-0">
      <ReactMarkdown skipHtml>{children}</ReactMarkdown>
    </div>
  );
}
