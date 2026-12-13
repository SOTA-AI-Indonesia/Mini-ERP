<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import AuthLayout from '#lib/components/AuthLayout.svelte';
	import { ApiError, client, jsonBody, readApiError } from '#lib/api.ts';
	import { normalizeGmail, normalizeWa } from '#lib/validate.ts';
	import type { RegisterPayload, Role } from '#lib/types.ts';

	const OAUTH_ERROR_MESSAGES: Record<string, string> = {
		access_denied: 'Otorisasi Google dibatalkan. Silakan coba lagi.',
		email_mismatch: 'Akun Google yang dipilih tidak cocok dengan alamat Gmail yang kamu masukkan.',
		account_suspended: 'Akun ini sedang ditangguhkan. Hubungi admin SOTA.',
		google_token_exchange_failed: 'Gagal memverifikasi akun Google. Silakan coba lagi.',
		missing_id_token: 'Respons dari Google tidak lengkap. Silakan coba lagi.',
		invalid_id_token: 'Token Google tidak valid. Silakan coba lagi.'
	};

	let name = $state('');
	let wa = $state('');
	let gmail = $state('');
	let role = $state<Role | ''>('');

	let submitting = $state(false);
	let formError = $state('');
	let errors = $state<Partial<Record<'name' | 'wa' | 'gmail' | 'role', string>>>({});

	onMount(() => {
		const oauthError = new URLSearchParams(window.location.search).get('error');
		if (oauthError) {
			formError =
				OAUTH_ERROR_MESSAGES[oauthError] ?? `Verifikasi Google gagal (${oauthError}). Coba lagi.`;
		}
	});

	function validate(): RegisterPayload | null {
		const next: typeof errors = {};

		const cleanName = name.trim().replace(/\s+/g, ' ');
		if (cleanName.length < 2) next.name = 'Nama minimal 2 karakter.';

		const cleanWa = normalizeWa(wa);
		if (!cleanWa) next.wa = 'Nomor WhatsApp tidak valid. Contoh: 0812 3456 7890.';

		const cleanGmail = normalizeGmail(gmail);
		if (!cleanGmail) next.gmail = 'Gunakan alamat Gmail yang valid (@gmail.com).';

		const validRole = role === 'owner' || role === 'operator' ? role : null;
		if (!validRole) next.role = 'Pilih peran kamu.';

		errors = next;
		if (Object.keys(next).length > 0 || !cleanWa || !cleanGmail || !validRole) return null;
		return { name: cleanName, whatsapp: cleanWa, gmail: cleanGmail, role: validRole };
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (submitting) return;
		formError = '';

		const payload = validate();
		if (!payload) return;

		submitting = true;
		try {
			// BE memvalidasi ulang, menyimpan state + PKCE di signed cookie, lalu mengembalikan auth_url Google OAuth
			const res = await client.api.auth.register.init.$post(undefined, jsonBody(payload));
			if (!res.ok) {
				throw await readApiError(res);
			}
			const data = await res.json();
			window.location.assign(data.auth_url);
			// tombol sengaja tetap "submitting" karena halaman sedang berpindah
		} catch (e) {
			submitting = false;
			if (e instanceof ApiError) {
				if (e.fields) errors = { ...errors, ...e.fields };
				if (e.code === 'invalid_name') errors = { ...errors, name: e.message };
				else if (e.code === 'invalid_whatsapp') errors = { ...errors, wa: e.message };
				else if (e.code === 'invalid_gmail') errors = { ...errors, gmail: e.message };
				else if (e.code === 'invalid_role') errors = { ...errors, role: e.message };
				formError = e.message;
			} else {
				formError = 'Tidak dapat terhubung ke server. Periksa koneksi internet kamu.';
			}
		}
	}
</script>

<AuthLayout
	title="Daftar"
	subtitle="Isi data dirimu, lalu lanjutkan dengan akun Google."
	step="Langkah 1 dari 2"
>
	{#if formError}
		<div class="alert error" role="alert">{formError}</div>
	{/if}

	<form onsubmit={(e) => void handleSubmit(e)} novalidate>
		<div class="field">
			<label for="name">Nama lengkap</label>
			<input
				id="name"
				type="text"
				autocomplete="name"
				bind:value={name}
				aria-invalid={errors.name ? 'true' : undefined}
				aria-describedby={errors.name ? 'name-err' : undefined}
			/>
			{#if errors.name}<span class="field-error" id="name-err">{errors.name}</span>{/if}
		</div>

		<div class="field">
			<label for="wa">Nomor WhatsApp</label>
			<input
				id="wa"
				type="tel"
				inputmode="tel"
				autocomplete="tel"
				placeholder="0812 3456 7890"
				bind:value={wa}
				aria-invalid={errors.wa ? 'true' : undefined}
				aria-describedby={errors.wa ? 'wa-err' : 'wa-hint'}
			/>
			{#if errors.wa}
				<span class="field-error" id="wa-err">{errors.wa}</span>
			{:else}
				<span class="hint" id="wa-hint">Format aktif Indonesia, mis. 0812 3456 7890.</span>
			{/if}
		</div>

		<div class="field">
			<label for="gmail">Gmail</label>
			<input
				id="gmail"
				type="email"
				inputmode="email"
				autocomplete="email"
				placeholder="nama@gmail.com"
				bind:value={gmail}
				aria-invalid={errors.gmail ? 'true' : undefined}
				aria-describedby={errors.gmail ? 'gmail-err' : undefined}
			/>
			{#if errors.gmail}<span class="field-error" id="gmail-err">{errors.gmail}</span>{/if}
		</div>

		<div class="field">
			<label for="role">Peran</label>
			<select
				id="role"
				bind:value={role}
				aria-invalid={errors.role ? 'true' : undefined}
				aria-describedby={errors.role ? 'role-err' : undefined}
			>
				<option value="" disabled>Pilih peran…</option>
				<option value="owner">Owner</option>
				<option value="operator">Operator</option>
			</select>
			{#if errors.role}<span class="field-error" id="role-err">{errors.role}</span>{/if}
		</div>

		<button class="btn" type="submit" disabled={submitting}>
			{#if submitting}<span class="spinner" aria-hidden="true"></span>{/if}
			{submitting ? 'Mengalihkan ke Google…' : 'Daftar'}
		</button>
	</form>

	<p class="footer-link">Sudah punya akun? <a href={resolve('/masuk')}>Masuk</a></p>
</AuthLayout>
