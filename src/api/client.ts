import { readFileSync } from 'node:fs';
export class CliError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode = 1) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

export interface ApiOptions {
  url: string;
  token: string;
}

export interface SyncDeploymentRequest {
  project: string;
  target?: string;
  alias?: string;
  current?: { commitId?: string | null; releaseId?: string | null };
}

export interface SyncArtifact {
  url: string;
  sha256?: string;
  expiresAt?: string;
}

export interface SyncDeploymentResult {
  project: { id: string; key: string | null } | null;
  target: string;
  alias?: string;
  action: 'no_change' | 'load' | 'no_release' | 'no_access' | 'error';
  commit?: { id: string; branchId: string | null; branchName: string | null };
  release?: { id: string; name?: string | null; version?: string | null; semanticVersion?: string | null };
  environment?: { id: string; key: string | null; name: string | null };
  artifact?: SyncArtifact;
  code?: string;
}

export interface SyncResponse {
  nextPollAt: string | null;
  deployments: SyncDeploymentResult[];
}

/**
 * Studio serves its API under `/api/v1`. The Studio address, `<studio>/api` and
 * `<studio>/api/v1` are all accepted, with or without a trailing slash, so a
 * copied browser URL and a documented API base behave the same.
 */
export const normalizeApiUrl = (url: string): string => {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/api/v1')) {
    return trimmed;
  }
  return trimmed.endsWith('/api') ? `${trimmed}/v1` : `${trimmed}/api/v1`;
};

/**
 * The CI token from `DONKA_TOKEN`, or from the file `DONKA_TOKEN_FILE` names (CI secret files,
 * Docker and Kubernetes secrets), as every Donka service reads secrets (DNK-116). Both set is an
 * error, so the token used is never a surprise.
 */
const tokenFromEnvironment = (): string | undefined => {
  const value = process.env.DONKA_TOKEN;
  const file = process.env.DONKA_TOKEN_FILE;
  if (value && file) {
    throw new CliError('DONKA_TOKEN and DONKA_TOKEN_FILE are both set: keep one.', 2);
  }
  if (!file) {
    return value;
  }
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    throw new CliError(`DONKA_TOKEN_FILE: cannot read ${file}.`, 2);
  }
};

export const resolveApiOptions = (args: { url?: string; token?: string }): ApiOptions => {
  const url = args.url || process.env.DONKA_URL;
  const token = args.token || tokenFromEnvironment();

  if (!url) {
    throw new CliError('Missing Studio URL. Pass --url or set DONKA_URL.', 2);
  }
  if (!token) {
    throw new CliError('Missing CI token. Pass --token, or set DONKA_TOKEN or DONKA_TOKEN_FILE.', 2);
  }

  return { url: normalizeApiUrl(url), token };
};

/** Never interpolated into output: a token in a CI log is a leaked credential. */
const authHeaders = (token: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
});

const describeHttpError = async (response: Response, context: string): Promise<CliError> => {
  const body = await response.text().catch(() => '');
  const detail = body.slice(0, 500);

  if (response.status === 401) {
    return new CliError(`${context}: the CI token was rejected (401): it is unknown or revoked. Check DONKA_TOKEN.`);
  }
  if (response.status === 403) {
    return new CliError(`${context}: the CI token is not permitted to do this (403).`);
  }
  if (response.status === 404) {
    return new CliError(`${context}: not found (404). Check the Studio URL and the project.`);
  }

  return new CliError(`${context}: HTTP ${response.status}${detail ? ` ${detail}` : ''}`);
};

/** Retries transport failures and 5xx only; a 4xx is an answer, not a blip. */
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const fetchWithRetry = async (url: string, init: RequestInit, context: string): Promise<Response> => {
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, init);
      if (!RETRYABLE_STATUS.has(response.status) || attempt === MAX_ATTEMPTS) {
        return response;
      }
    } catch (error) {
      lastError = error;
      if (attempt === MAX_ATTEMPTS) {
        break;
      }
    }
    await sleep(2 ** (attempt - 1) * 500);
  }

  throw new CliError(`${context}: ${lastError instanceof Error ? lastError.message : 'request failed'}`);
};

export const sync = async (options: ApiOptions, deployments: SyncDeploymentRequest[]): Promise<SyncResponse> => {
  const response = await fetchWithRetry(
    `${options.url}/rules-sync`,
    {
      method: 'POST',
      headers: { ...authHeaders(options.token), 'Content-Type': 'application/json' },
      // No syncInterval: a one-shot sync answers with nextPollAt null
      body: JSON.stringify({ deployments }),
    },
    'Failed to resolve the target',
  );

  if (!response.ok) {
    throw await describeHttpError(response, 'Failed to resolve the target');
  }

  return (await response.json()) as SyncResponse;
};

/**
 * The sync response returns either an absolute signed URL, which must be
 * fetched without the token, or a path relative to the API base, which must be
 * fetched with it. Studio answers with the second form.
 */
export const downloadArtifact = async (options: ApiOptions, artifact: SyncArtifact): Promise<Buffer> => {
  const isRelative = artifact.url.startsWith('/');
  const url = isRelative ? `${options.url}${artifact.url}` : artifact.url;

  const response = await fetchWithRetry(
    url,
    { headers: isRelative ? authHeaders(options.token) : {} },
    'Failed to download the artifact',
  );

  if (!response.ok) {
    throw await describeHttpError(response, 'Failed to download the artifact');
  }

  return Buffer.from(await response.arrayBuffer());
};
