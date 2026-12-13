import { hc, type ClientRequestOptions } from 'hono/client';
import type { AppType } from 'backend';

interface ApiErrorPayload {
	error?: string;
	code?: string;
	message?: string;
	errors?: Record<string, string>;
}

export class ApiError extends Error {
	status: number;
	code?: string;
	fields?: Record<string, string>;

	constructor(status: number, message: string, code?: string, fields?: Record<string, string>) {
		super(message);
		this.name = 'ApiError';
		this.status = status;
		this.code = code;
		this.fields = fields;
	}
}

function isErrorPayload(value: unknown): value is ApiErrorPayload {
	return typeof value === 'object' && value !== null;
}

export async function readApiError(res: {
	status: number;
	text(): Promise<string>;
}): Promise<ApiError> {
	const text = await res.text().catch(() => '');
	let data: unknown = null;
	if (text) {
		try {
			data = JSON.parse(text);
		} catch {
			/* respons bukan JSON */
		}
	}
	const payload = isErrorPayload(data) ? data : undefined;
	const code =
		typeof payload?.error === 'string'
			? payload.error
			: typeof payload?.code === 'string'
				? payload.code
				: undefined;
	const message =
		typeof payload?.message === 'string' ? payload.message : `Permintaan gagal (${res.status}).`;
	return new ApiError(res.status, message, code, payload?.errors);
}

export function jsonBody(payload: unknown): ClientRequestOptions {
	return {
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json'
		},
		init: {
			body: JSON.stringify(payload)
		}
	};
}

let refreshInFlight: Promise<boolean> | null = null;

function shouldSkipRefresh(input: RequestInfo | URL): boolean {
	const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
	return (
		url.includes('/api/auth/refresh') ||
		url.includes('/api/auth/logout') ||
		url.includes('/api/auth/register/') ||
		url.includes('/api/auth/webauthn/')
	);
}

async function tryRefreshSession(baseFetch: typeof fetch): Promise<boolean> {
	if (!refreshInFlight) {
		refreshInFlight = baseFetch('/api/auth/refresh', {
			method: 'POST',
			credentials: 'include'
		})
			.then((res) => res.ok)
			.catch(() => false)
			.finally(() => {
				refreshInFlight = null;
			});
	}
	return refreshInFlight;
}

function createAuthFetch(baseFetch?: typeof fetch): typeof fetch {
	return async (input, init) => {
		const fetcher = baseFetch ?? globalThis.fetch;
		const res = await fetcher(input, init);
		if (res.status === 401 && !shouldSkipRefresh(input)) {
			const refreshed = await tryRefreshSession(fetcher);
			if (refreshed) {
				return fetcher(input, init);
			}
		}
		return res;
	};
}

export const createClient = (options?: ClientRequestOptions) =>
	hc<AppType>('/', {
		...options,
		fetch: createAuthFetch(options?.fetch as typeof fetch | undefined),
		init: {
			credentials: 'include',
			...options?.init
		}
	});

export const client = createClient();
