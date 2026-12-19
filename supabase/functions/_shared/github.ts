/**
 * GitHub fetcher for the Code Screener (spec §8.3). Public repos only, read-only.
 * Reads a fixed commit snapshot as text. NEVER executes candidate code.
 *
 * selectFiles() is pure (unit-tested); fetchRepo() does the HTTP.
 */

export const MAX_FILE_BYTES = 100_000;
export const MAX_TOTAL_BYTES = 150_000;

export type TreeEntry = { path: string; size: number; type: 'blob' | 'tree' | 'commit' };
export type Skipped = { path: string; reason: string };
export type Selected = { path: string; size: number };

const SKIP_DIRS = new Set([
  'node_modules', 'dist', 'build', '.git', '.next', 'out', 'vendor', 'coverage', '.venv', 'venv', '__pycache__',
  'target', '.turbo', '.cache', '.parcel-cache', '.svelte-kit', '.nuxt', '.output', 'bower_components', '.idea', '.gradle',
]);
const LOCKFILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock', 'npm-shrinkwrap.json', 'Cargo.lock',
  'poetry.lock', 'Pipfile.lock', 'composer.lock', 'Gemfile.lock', 'go.sum', 'mix.lock', 'pubspec.lock', 'uv.lock',
]);
const BINARY_EXT = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'tiff', 'svg', 'psd', 'ai', 'avif', 'heic',
  'mp3', 'mp4', 'mov', 'avi', 'wav', 'ogg', 'webm', 'mkv', 'flac',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'zip', 'gz', 'tgz', 'tar', 'rar', '7z', 'bz2', 'xz', 'jar', 'war', 'apk', 'ipa', 'dmg', 'iso',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'exe', 'dll', 'so', 'dylib', 'bin', 'o', 'a', 'class', 'pyc', 'wasm', 'node',
  'db', 'sqlite', 'sqlite3', 'parquet', 'pkl', 'h5', 'onnx', 'pt', 'npy',
]);
const LICENSE_RE = /^(license|licence|copying|notice)(\.[a-z]+)?$/i;
const ENV_RE = /^\.env(\..*)?$/i;
const MINIFIED_RE = /\.(min\.(js|css)|map)$/i;

const SOURCE_EXT = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'java', 'kt', 'rb', 'php', 'cs', 'swift', 'dart',
  'c', 'h', 'cpp', 'hpp', 'scala', 'ex', 'exs', 'sql', 'vue', 'svelte', 'astro', 'sh',
]);
const SOURCE_DIRS = ['src', 'app', 'lib', 'api', 'server', 'pages', 'components', 'routes', 'services', 'backend', 'frontend', 'core', 'pkg', 'cmd', 'internal'];
const MANIFESTS = new Set([
  'package.json', 'tsconfig.json', 'requirements.txt', 'pyproject.toml', 'setup.py', 'go.mod', 'Cargo.toml', 'pom.xml',
  'build.gradle', 'Gemfile', 'composer.json', 'Dockerfile', 'docker-compose.yml', 'docker-compose.yaml', 'schema.prisma', 'Makefile',
]);

const ext = (p: string) => (p.includes('.') ? p.slice(p.lastIndexOf('.') + 1).toLowerCase() : '');
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const isTest = (p: string) => /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$/i.test(p);

/** Why a path is skipped, or null if it may be read. */
export function skipReason(entry: TreeEntry): string | null {
  const parts = entry.path.split('/');
  const dir = parts.slice(0, -1).find((d) => SKIP_DIRS.has(d));
  if (dir) return `${dir}/ folder`;
  const name = base(entry.path);
  if (LOCKFILES.has(name)) return 'lockfile';
  if (ENV_RE.test(name)) return 'env file';
  if (LICENSE_RE.test(name)) return 'license';
  if (MINIFIED_RE.test(name)) return 'minified or source map';
  if (BINARY_EXT.has(ext(name))) return 'binary or media';
  if (entry.size > MAX_FILE_BYTES) return 'over 100 KB';
  if (entry.size === 0) return 'empty file';
  return null;
}

/** Lower is more important: README → source dirs/tests → manifests → other code → other text. */
export function priority(path: string): number {
  const name = base(path);
  const depth = path.split('/').length - 1;
  if (/^readme(\.[a-z]+)?$/i.test(name)) return depth === 0 ? 0 : 3;
  const top = path.split('/')[0];
  const e = ext(name);
  if (SOURCE_EXT.has(e) && (SOURCE_DIRS.includes(top) || isTest(path))) return 1;
  if (MANIFESTS.has(name) && depth === 0) return 2;
  if (SOURCE_EXT.has(e)) return 4;
  if (/^(md|txt|rst)$/.test(e) && depth === 0) return 5;
  return 6;
}

/** Choose files by priority within the byte budget. Records every skipped path with a reason. */
export function selectFiles(tree: TreeEntry[], budget = MAX_TOTAL_BYTES): { selected: Selected[]; skipped: Skipped[] } {
  const skipped: Skipped[] = [];
  const candidates: Selected[] = [];
  for (const e of tree) {
    if (e.type !== 'blob') continue;
    const reason = skipReason(e);
    if (reason) skipped.push({ path: e.path, reason });
    else candidates.push({ path: e.path, size: e.size });
  }
  candidates.sort((a, b) => {
    const pa = priority(a.path);
    const pb = priority(b.path);
    if (pa !== pb) return pa - pb;
    const da = a.path.split('/').length;
    const db = b.path.split('/').length;
    if (da !== db) return da - db;
    return a.path.localeCompare(b.path);
  });
  const selected: Selected[] = [];
  let used = 0;
  for (const c of candidates) {
    if (used + c.size > budget) {
      skipped.push({ path: c.path, reason: 'over 150 KB total budget' });
      continue;
    }
    selected.push(c);
    used += c.size;
  }
  return { selected, skipped };
}

/** https://github.com/<owner>/<repo>[.git][/] → { owner, repo } */
export function parseRepoUrl(url: string): { owner: string; repo: string } | null {
  const m = url.trim().match(/^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

// ── HTTP ─────────────────────────────────────────────────────────────────
export type RepoErrorCode = 'not_found' | 'private' | 'empty' | 'rate_limited' | 'upstream';
export class RepoError extends Error {
  constructor(public code: RepoErrorCode, message: string, public retryAfterMs?: number) {
    super(message);
  }
}

export type RepoFile = { path: string; content: string; bytes: number };
export type RepoSnapshot = {
  sha: string;
  defaultBranch: string;
  files: RepoFile[];
  skipped: Skipped[];
  truncated: boolean;
  totalBytes: number;
};

function headers(): HeadersInit {
  const h: Record<string, string> = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'forge10-screener' };
  const token = Deno.env.get('GITHUB_TOKEN');
  if (token) h.authorization = `Bearer ${token}`;
  return h;
}

async function gh(path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`https://api.github.com${path}`, { headers: headers(), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new RepoError('upstream', 'Could not reach GitHub.');
  }
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset') ?? 0) * 1000;
    await res.body?.cancel();
    throw new RepoError('rate_limited', 'GitHub rate limit reached.', Math.max(reset - Date.now(), 30_000));
  }
  return res;
}

/** Fetch a public repo's selected text files at the default branch's current commit. */
export async function fetchRepo(repoUrl: string): Promise<RepoSnapshot> {
  const parsed = parseRepoUrl(repoUrl);
  if (!parsed) throw new RepoError('not_found', 'Not a GitHub repository URL.');
  const { owner, repo } = parsed;
  const o = encodeURIComponent(owner);
  const r = encodeURIComponent(repo);

  const meta = await gh(`/repos/${o}/${r}`);
  if (meta.status === 404) {
    await meta.body?.cancel();
    throw new RepoError('not_found', 'The repository does not exist or is private.');
  }
  if (!meta.ok) {
    await meta.body?.cancel();
    throw new RepoError('upstream', `GitHub error ${meta.status}.`);
  }
  const info = await meta.json();
  if (info.private || info.visibility === 'private') throw new RepoError('private', 'The repository is private.');
  const branch: string = info.default_branch;

  const ref = await gh(`/repos/${o}/${r}/commits/${encodeURIComponent(branch)}`);
  if (ref.status === 409 || ref.status === 404) {
    await ref.body?.cancel();
    throw new RepoError('empty', 'The repository has no commits.');
  }
  if (!ref.ok) {
    await ref.body?.cancel();
    throw new RepoError('upstream', `GitHub error ${ref.status}.`);
  }
  const sha: string = (await ref.json()).sha;

  const treeRes = await gh(`/repos/${o}/${r}/git/trees/${sha}?recursive=1`);
  if (!treeRes.ok) {
    await treeRes.body?.cancel();
    throw new RepoError('upstream', `GitHub error ${treeRes.status}.`);
  }
  const tree = await treeRes.json();
  const { selected, skipped } = selectFiles(tree.tree ?? []);

  const { files, failed } = await downloadRaw(o, r, sha, selected.map((f) => f.path));
  skipped.push(...failed);
  // keep priority order for the prompt
  const order = new Map(selected.map((s, i) => [s.path, i]));
  files.sort((a, b) => (order.get(a.path) ?? 0) - (order.get(b.path) ?? 0));

  if (files.length === 0 && skipped.length === 0) throw new RepoError('empty', 'The repository has no files.');
  return {
    sha,
    defaultBranch: branch,
    files,
    skipped,
    truncated: !!tree.truncated,
    totalBytes: files.reduce((n, f) => n + f.bytes, 0),
  };
}

/** Download files from raw.githubusercontent.com at a fixed commit (6 in parallel, binaries skipped). */
async function downloadRaw(o: string, r: string, sha: string, paths: string[]): Promise<{ files: RepoFile[]; failed: Skipped[] }> {
  const files: RepoFile[] = [];
  const failed: Skipped[] = [];
  const queue = [...paths];
  const decoder = new TextDecoder('utf-8', { fatal: false });
  async function worker() {
    while (queue.length) {
      const path = queue.shift()!;
      const url = `https://raw.githubusercontent.com/${o}/${r}/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
        if (!res.ok) {
          await res.body?.cancel();
          failed.push({ path, reason: `could not download (${res.status})` });
          continue;
        }
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.subarray(0, 8000).includes(0)) {
          failed.push({ path, reason: 'binary or media' });
          continue;
        }
        files.push({ path, content: decoder.decode(buf), bytes: buf.byteLength });
      } catch {
        failed.push({ path, reason: 'could not download' });
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return { files, failed };
}

/** The exact files that were screened, at the screened commit (for the interview planner). */
export async function fetchFilesAt(repoUrl: string, sha: string, paths: string[]): Promise<RepoFile[]> {
  const parsed = parseRepoUrl(repoUrl);
  if (!parsed) throw new RepoError('not_found', 'That is not a GitHub repository link.');
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new RepoError('upstream', 'Unknown commit.');
  const { files } = await downloadRaw(parsed.owner, parsed.repo, sha, paths.slice(0, 60));
  const order = new Map(paths.map((p, i) => [p, i]));
  return files.sort((a, b) => (order.get(a.path) ?? 0) - (order.get(b.path) ?? 0));
}
