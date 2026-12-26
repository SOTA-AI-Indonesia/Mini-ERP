<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import AuthLayout from '#lib/components/AuthLayout.svelte';
	import DashboardShell from '#lib/components/dashboard/DashboardShell.svelte';
	import OwnerSummaryView from '#lib/components/dashboard/OwnerSummaryView.svelte';
	import OperatorHomeView from '#lib/components/dashboard/OperatorHomeView.svelte';
	import CashierView from '#lib/components/dashboard/CashierView.svelte';
	import ClosingView from '#lib/components/dashboard/ClosingView.svelte';
	import ProfileView from '#lib/components/dashboard/ProfileView.svelte';
	import { ApiError, client, readApiError } from '#lib/api.ts';
	import { posStore } from '#lib/pos/store.svelte.ts';
	import type { DashboardTab, NavItem } from '#lib/pos/types.ts';
	import type { PublicUser } from '#lib/types.ts';

	const OWNER_NAV: NavItem[] = [
		{ id: 'owner', label: 'Ringkasan', title: 'Ringkasan' },
		{ id: 'profil', label: 'Profil', title: 'Profil' }
	];

	const OPERATOR_NAV: NavItem[] = [
		{ id: 'beranda', label: 'Beranda', title: 'Beranda' },
		{ id: 'kasir', label: 'Kasir', title: 'Kasir' },
		{ id: 'tutup', label: 'Tutup buku', title: 'Tutup buku' },
		{ id: 'profil', label: 'Profil', title: 'Profil' }
	];

	let me = $state<PublicUser | null>(null);
	let error = $state('');
	let loading = $state(true);
	let loggingOut = $state(false);
	let activeTab = $state<DashboardTab>('beranda');
	let statusMessage = $state('');
	let statusError = $state(false);

	let navItems = $derived(me?.role === 'owner' ? OWNER_NAV : OPERATOR_NAV);
	let activeTitle = $derived(navItems.find((n) => n.id === activeTab)?.title ?? 'Beranda');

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
			activeTab = data.user.role === 'owner' ? 'owner' : 'beranda';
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
		posStore.hydrate();
		void loadMe();
	});

	function notify(msg: string, isError = false) {
		statusMessage = msg;
		statusError = isError;
	}

	function selectTab(tab: DashboardTab) {
		activeTab = tab;
		statusMessage = '';
		statusError = false;
	}

	async function logout() {
		loggingOut = true;
		try {
			await client.api.auth.logout.$post();
		} finally {
			await goto(resolve('/masuk'));
		}
	}
</script>

{#if loading || error || !me}
	<AuthLayout title="Beranda">
		{#if loading}
			<p class="subtitle">Memuat…</p>
		{:else if error}
			<div class="alert error" role="alert">{error}</div>
		{/if}
	</AuthLayout>
{:else}
	<DashboardShell
		user={me}
		{navItems}
		{activeTab}
		title={activeTitle}
		{statusMessage}
		{statusError}
		onSelectTab={selectTab}
	>
		{#if activeTab === 'owner'}
			<OwnerSummaryView initialDriveStatus={me.drive_backup_status} onNotify={notify} />
		{:else if activeTab === 'beranda'}
			<OperatorHomeView onNotify={notify} />
		{:else if activeTab === 'kasir'}
			<CashierView onNotify={notify} />
		{:else if activeTab === 'tutup'}
			<ClosingView onNotify={notify} />
		{:else if activeTab === 'profil'}
			<ProfileView user={me} {loggingOut} onLogout={() => void logout()} />
		{/if}
	</DashboardShell>
{/if}
