/** Resume PDF → plain text (no OCR). Image-only PDFs return little or no text. */
import { extractText } from 'unpdf';

export const MAX_RESUME_CHARS = 20_000;

export async function pdfToText(bytes: Uint8Array): Promise<string> {
  const { text } = await extractText(bytes, { mergePages: true });
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_RESUME_CHARS);
}
