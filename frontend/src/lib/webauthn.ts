import type {
	AuthenticationCredentialJSON,
	CreationOptionsJSON,
	RegistrationCredentialJSON,
	RequestOptionsJSON
} from './types.ts';

/* ---------- base64url <-> bytes ---------- */

export function fromB64url(value: string): Uint8Array<ArrayBuffer> {
	const pad = '='.repeat((4 - (value.length % 4)) % 4);
	const b64 = (value + pad).replace(/-/g, '+').replace(/_/g, '/');
	const bin = atob(b64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes;
}

export function toB64url(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer);
	let bin = '';
	for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* ---------- dukungan & error ---------- */

export function isWebAuthnSupported(): boolean {
	return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
}

export type WebAuthnErrorKind = 'cancelled' | 'duplicate' | 'security' | 'unsupported' | 'unknown';

export class WebAuthnError extends Error {
	kind: WebAuthnErrorKind;
	constructor(kind: WebAuthnErrorKind, message: string) {
		super(message);
		this.name = 'WebAuthnError';
		this.kind = kind;
	}
}

function toWebAuthnError(e: unknown): WebAuthnError {
	if (e instanceof WebAuthnError) return e;
	const name = e instanceof DOMException ? e.name : '';
	switch (name) {
		case 'NotAllowedError': // batal, timeout, atau perangkat tidak punya kredensial yang cocok
		case 'AbortError':
			return new WebAuthnError('cancelled', 'Verifikasi dibatalkan atau waktunya habis.');
		case 'InvalidStateError':
			return new WebAuthnError('duplicate', 'Perangkat ini sudah terdaftar untuk akun tersebut.');
		case 'SecurityError':
			return new WebAuthnError(
				'security',
				'Koneksi tidak aman atau alamat situs tidak sesuai. Hubungi admin SOTA.'
			);
		case 'NotSupportedError':
			return new WebAuthnError(
				'unsupported',
				'Perangkat atau browser ini belum mendukung masuk dengan sidik jari, wajah, atau PIN layar.'
			);
		default:
			return new WebAuthnError('unknown', 'Verifikasi perangkat gagal. Coba lagi.');
	}
}

function assertSupported() {
	if (!isWebAuthnSupported()) {
		throw new WebAuthnError(
			'unsupported',
			'Browser ini belum mendukung masuk dengan sidik jari, wajah, atau PIN layar.'
		);
	}
}

/* ---------- pendaftaran perangkat ---------- */

export async function createCredential(
	options: CreationOptionsJSON
): Promise<RegistrationCredentialJSON> {
	assertSupported();
	try {
		const publicKey: PublicKeyCredentialCreationOptions =
			typeof PublicKeyCredential.parseCreationOptionsFromJSON === 'function'
				? PublicKeyCredential.parseCreationOptionsFromJSON(options)
				: {
						...options,
						challenge: fromB64url(options.challenge),
						user: { ...options.user, id: fromB64url(options.user.id) },
						excludeCredentials: options.excludeCredentials?.map((c) => ({
							...c,
							id: fromB64url(c.id)
						}))
					};

		const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
		if (!cred) throw new WebAuthnError('cancelled', 'Verifikasi dibatalkan.');

		const res = cred.response as AuthenticatorAttestationResponse;
		return {
			id: cred.id,
			rawId: toB64url(cred.rawId),
			type: 'public-key',
			authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
			clientExtensionResults: cred.getClientExtensionResults(),
			response: {
				clientDataJSON: toB64url(res.clientDataJSON),
				attestationObject: toB64url(res.attestationObject),
				transports: res.getTransports?.() as AuthenticatorTransport[] | undefined
			}
		};
	} catch (e) {
		throw toWebAuthnError(e);
	}
}

/* ---------- login ---------- */

export async function getAssertion(
	options: RequestOptionsJSON
): Promise<AuthenticationCredentialJSON> {
	assertSupported();
	try {
		const publicKey: PublicKeyCredentialRequestOptions =
			typeof PublicKeyCredential.parseRequestOptionsFromJSON === 'function'
				? PublicKeyCredential.parseRequestOptionsFromJSON(options)
				: {
						...options,
						challenge: fromB64url(options.challenge),
						allowCredentials: options.allowCredentials?.map((c) => ({
							...c,
							id: fromB64url(c.id)
						}))
					};

		const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
		if (!cred) throw new WebAuthnError('cancelled', 'Verifikasi dibatalkan.');

		const res = cred.response as AuthenticatorAssertionResponse;
		return {
			id: cred.id,
			rawId: toB64url(cred.rawId),
			type: 'public-key',
			authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
			clientExtensionResults: cred.getClientExtensionResults(),
			response: {
				clientDataJSON: toB64url(res.clientDataJSON),
				authenticatorData: toB64url(res.authenticatorData),
				signature: toB64url(res.signature),
				userHandle: res.userHandle ? toB64url(res.userHandle) : undefined
			}
		};
	} catch (e) {
		throw toWebAuthnError(e);
	}
}

/** Label default untuk nama perangkat (hanya tampilan, bukan identitas keamanan). */
export function guessDeviceLabel(): string {
	if (typeof navigator === 'undefined') return 'Perangkat';
	const ua = navigator.userAgent;
	const os = /Android/i.test(ua)
		? 'Android'
		: /iPhone|iPad|iPod/i.test(ua)
			? 'iOS'
			: /Windows/i.test(ua)
				? 'Windows'
				: /Mac OS X|Macintosh/i.test(ua)
					? 'macOS'
					: /Linux/i.test(ua)
						? 'Linux'
						: 'Perangkat';
	const browser = /Edg\//.test(ua)
		? 'Edge'
		: /OPR\//.test(ua)
			? 'Opera'
			: /Chrome\//.test(ua)
				? 'Chrome'
				: /Firefox\//.test(ua)
					? 'Firefox'
					: /Safari\//.test(ua)
						? 'Safari'
						: 'Browser';
	return `${browser} di ${os}`;
}
