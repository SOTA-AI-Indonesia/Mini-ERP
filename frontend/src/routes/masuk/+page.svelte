<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import AuthLayout from '#lib/components/AuthLayout.svelte';
	import { ApiError, client, jsonBody, readApiError } from '#lib/api.ts';
	import { WebAuthnError, getAssertion, isWebAuthnSupported } from '#lib/webauthn.ts';

	let busy = $state(false);
	let infoMessage = $state('');
	let formError = $state('');
	let showRegisterHint = $state(false);
	let supported = $state(true);

	onMount(() => {
		supported = isWebAuthnSupported();
		const info = new URLSearchParams(window.location.search).get('info');
		if (info === 'already_registered') {
			infoMessage = 'Akun Google ini sudah terdaftar. Silakan masuk dengan perangkatmu.';
		}
	});

	async function handleLogin() {
		if (busy) return;

		formError = '';
		showRegisterHint = false;
		busy = true;

		try {
			// 1) BE mengembalikan challenge untuk discoverable passkey (1-tap biometric login)
			const optRes = await client.api.auth.webauthn.login.options.$post();
			if (!optRes.ok) {
				throw await readApiError(optRes);
			}
			const options = await optRes.json();

			// 2) Browser menampilkan prompt biometrik / PIN layar perangkat
			const assertion = await getAssertion(options);

			// 3) BE memverifikasi tanda tangan, lalu menerbitkan cookie sesi
			const verifyRes = await client.api.auth.webauthn.login.verify.$post(
				undefined,
				jsonBody({ assertion })
			);
			if (!verifyRes.ok) {
				throw await readApiError(verifyRes);
			}

			await goto(resolve('/'));
		} catch (e) {
			if (e instanceof WebAuthnError) {
				formError = e.message;
				// "cancelled" juga muncul saat perangkat tidak punya kredensial yang cocok,
				// jadi tawarkan jalur pendaftaran perangkat baru.
				showRegisterHint = e.kind === 'cancelled';
			} else if (e instanceof ApiError) {
				formError =
					e.status === 429
						? 'Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.'
						: e.message;
				showRegisterHint = e.code === 'credential_not_found';
			} else {
				formError = 'Tidak dapat terhubung ke server. Periksa koneksi internet kamu.';
			}
		} finally {
			busy = false;
		}
	}
</script>

<AuthLayout
	title="Masuk"
	subtitle="Verifikasi dengan sidik jari, wajah, atau PIN layar perangkat yang sudah terdaftar."
>
	<div class="device-icon" aria-hidden="true">🔐</div>

	{#if !supported}
		<div class="alert error" role="alert">
			Browser ini belum mendukung masuk dengan sidik jari, wajah, atau PIN layar. Gunakan browser
			versi terbaru.
		</div>
	{/if}

	{#if infoMessage}
		<div class="alert success" role="status">{infoMessage}</div>
	{/if}

	{#if formError}
		<div class="alert error" role="alert">
			{formError}
			{#if showRegisterHint}
				<br />Jika perangkat ini belum terdaftar,
				<a href={resolve('/daftar')}>daftarkan perangkat baru</a>.
			{/if}
		</div>
	{/if}

	<button
		class="btn"
		type="button"
		onclick={() => void handleLogin()}
		disabled={busy || !supported}
	>
		{#if busy}<span class="spinner" aria-hidden="true"></span>{/if}
		{busy ? 'Menunggu autentikasi…' : 'Masuk dengan Perangkat'}
	</button>

	<p class="footer-link">Belum punya akun? <a href={resolve('/daftar')}>Daftar</a></p>
</AuthLayout>
