// Requests to the family's API from the app. The session cookie goes along by itself (same
// origin, SameSite=Strict, HttpOnly), and the browser adds the Origin header the Worker checks. A 401 means this
// device has no session anymore, so the app goes back to the join screen. Browser-only.

import { signOut } from './session.svelte.ts';

export class ApiError extends Error {
	constructor(
		/** 0 when the server couldn't be reached. */
		readonly status: number,
		/** The server's `error`, such as `wrong_code`, or `network`. */
		readonly code: string
	) {
		super(code);
		this.name = 'ApiError';
	}
}

export async function api<T = undefined>(method: string, path: string, body?: unknown): Promise<T> {
	let response: Response;
	try {
		response = await fetch(path, {
			method,
			cache: 'no-store',
			headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
	} catch {
		throw new ApiError(0, 'network');
	}
	if (response.status === 401) {
		signOut();
		throw new ApiError(401, 'signed_out');
	}
	if (!response.ok) {
		const code = await response
			.json()
			.then((answer) => String((answer as { error?: unknown } | null)?.error ?? 'server'))
			.catch(() => 'server');
		throw new ApiError(response.status, code);
	}
	return (response.status === 204 ? undefined : await response.json()) as T;
}

/** The server's error code, or `network`, for any error. */
export const errorCode = (error: unknown) => (error instanceof ApiError ? error.code : 'other');
