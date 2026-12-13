<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import AuthLayout from '#lib/components/AuthLayout.svelte';
	import { ApiError, client, readApiError } from '#lib/api.ts';
	import type { PublicUser } from '#lib/types.ts';

	let me = $state<PublicUser | null>(null);
	let error = $state('');
	let loading = $state(true);
	let loggingOut = $state(false);

	async function loadMe() {
		try {
			const res = await client.api.auth.me.$get();
			if (res.status === 401) {
				await goto(resolve('/masuk'));
				return;
			}
			if (!res.ok) {
				throw await readApiError(res);
			}
			const data = await res.json();
			me = data.user;
		} catch (e) {
			if (e instanceof ApiError) {
				error = e.message;
			} else {
				error = 'Tidak dapat terhubung ke server. Periksa koneksi internet kamu.';
			}
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void loadMe();
	});

	async function logout() {
		loggingOut = true;
		try {
			await client.api.auth.logout.$post();
		} finally {
			await goto(resolve('/masuk'));
		}
	}
</script>

<AuthLayout title="Beranda">
	{#if loading}
		<p class="subtitle">Memuat…</p>
	{:else if error}
		<div class="alert error" role="alert">{error}</div>
	{:else if me}
		<p class="subtitle">Halo, {me.name}.</p>
		<dl class="profile">
			<dt>Peran</dt>
			<dd>{me.role === 'owner' ? 'Owner' : 'Operator'}</dd>
			<dt>WhatsApp</dt>
			<dd class="mono">{me.whatsapp}</dd>
			<dt>Gmail</dt>
			<dd class="mono">{me.email}</dd>
			{#if me.role === 'owner'}
				<dt>Backup Drive</dt>
				<dd>
					{me.drive_backup_status === 'connected'
						? 'Terhubung'
						: me.drive_backup_status === 'reauth_required'
							? 'Perlu otorisasi ulang'
							: 'Belum aktif'}
				</dd>
			{/if}
		</dl>
		<button class="btn secondary" type="button" onclick={() => void logout()} disabled={loggingOut}>
			Keluar
		</button>
	{/if}
</AuthLayout>
