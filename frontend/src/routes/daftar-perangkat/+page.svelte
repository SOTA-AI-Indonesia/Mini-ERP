<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import AuthLayout from '#lib/components/AuthLayout.svelte';
	import { ApiError, client, jsonBody, readApiError } from '#lib/api.ts';
	import {
		WebAuthnError,
		createCredential,
		guessDeviceLabel,
		isWebAuthnSupported
	} from '#lib/webauthn.ts';

	type Status = 'idle' | 'busy' | 'retry' | 'done' | 'expired';

	let status = $state<Status>('idle');
	let message = $state('');
	let label = $state('');
	let supported = $state(true);
	let redirectTimer: ReturnType<typeof setTimeout> | undefined;

	onMount(() => {
		supported = isWebAuthnSupported();
		label = guessDeviceLabel();
		return () => {
			if (redirectTimer) clearTimeout(redirectTimer);
		};
	});

	async function registerDevice() {
		if (status === 'busy') return;
		status = 'busy';
		message = '';

		try {
			// Challenge baru diambil di setiap percobaan, jadi "Coba Lagi" tidak
			// perlu mengulang Google OAuth (sesi onboarding dari OAuth masih berlaku).
			const optRes = await client.api.auth.webauthn.register.options.$post();
			if (!optRes.ok) {
				throw await readApiError(optRes);
			}
			const options = await optRes.json();

			const credential = await createCredential(options);

			const verifyRes = await client.api.auth.webauthn.register.verify.$post(
				undefined,
				jsonBody({
					device_name: label.trim() || guessDeviceLabel(),
					credential
				})
			);
			if (!verifyRes.ok) {
				throw await readApiError(verifyRes);
			}

			status = 'done';
			redirectTimer = setTimeout(() => {
				void goto(resolve('/'));
			}, 1200);
		} catch (e) {
			if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
				status = 'expired';
				message = 'Sesi pendaftaran sudah berakhir. Silakan ulangi dari awal.';
			} else if (e instanceof WebAuthnError || e instanceof ApiError) {
				status = 'retry';
				message = e.message;
			} else {
				status = 'retry';
				message = 'Tidak dapat terhubung ke server. Periksa koneksi internet kamu.';
			}
		}
	}
</script>

<AuthLayout
	title="Daftarkan perangkat"
	subtitle="Perangkat ini akan dipakai untuk masuk dengan sidik jari, wajah, atau PIN layar."
	step="Langkah 2 dari 2"
>
	<div class="device-icon" aria-hidden="true">🔐</div>

	{#if !supported}
		<div class="alert error" role="alert">
			Browser ini belum mendukung masuk dengan sidik jari, wajah, atau PIN layar. Gunakan browser
			versi terbaru.
		</div>
	{/if}

	{#if status === 'done'}
		<div class="alert success" role="status">Perangkat berhasil didaftarkan. Mengalihkan…</div>
	{:else if status === 'expired'}
		<div class="alert error" role="alert">{message}</div>
		<a class="btn" href={resolve('/daftar')}>Ulangi pendaftaran</a>
	{:else}
		{#if message}
			<div class="alert error" role="alert">{message}</div>
		{/if}

		<form
			onsubmit={(e) => {
				e.preventDefault();
				void registerDevice();
			}}
		>
			<div class="field">
				<label for="label">Nama perangkat</label>
				<input
					id="label"
					type="text"
					maxlength="60"
					bind:value={label}
					disabled={status === 'busy'}
				/>
				<span class="hint">Opsional, membantu kamu mengenali perangkat ini nanti.</span>
			</div>

			<button class="btn" type="submit" disabled={status === 'busy' || !supported}>
				{#if status === 'busy'}<span class="spinner" aria-hidden="true"></span>{/if}
				{status === 'busy'
					? 'Menunggu autentikasi…'
					: status === 'retry'
						? 'Coba Lagi'
						: 'Daftarkan Perangkat'}
			</button>
		</form>
	{/if}
</AuthLayout>
