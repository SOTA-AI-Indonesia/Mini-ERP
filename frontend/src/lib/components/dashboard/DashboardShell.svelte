<script lang="ts">
	import type { Snippet } from 'svelte';
	import '#lib/styles/dashboard.css';
	import logoLight from '#lib/assets/logo-light.svg';
	import logoDark from '#lib/assets/logo-dark.svg';
	import type { DashboardTab, NavItem } from '#lib/pos/types.ts';
	import type { PublicUser } from '#lib/types.ts';

	interface Props {
		user: PublicUser;
		navItems: NavItem[];
		activeTab: DashboardTab;
		title: string;
		statusMessage?: string;
		statusError?: boolean;
		onSelectTab: (tab: DashboardTab) => void;
		children: Snippet;
	}

	let {
		user,
		navItems,
		activeTab,
		title,
		statusMessage = '',
		statusError = false,
		onSelectTab,
		children
	}: Props = $props();
</script>

<svelte:head>
	<title>SOTA Kasir: {user.role === 'owner' ? 'Owner' : 'Operator'} — {title}</title>
</svelte:head>

<div class="dash-app">
	<aside>
		<picture>
			<source srcset={logoDark} media="(prefers-color-scheme: dark)" />
			<img src={logoLight} alt="Logo SOTA" width="72" height="72" />
		</picture>
		<b>SOTA Kasir</b>
		<small>{user.name}</small>
		<span class="role-tag">{user.role === 'owner' ? 'Owner' : 'Operator'}</span>

		<nav aria-label="Navigasi dashboard">
			{#each navItems as item (item.id)}
				<button type="button" class:on={activeTab === item.id} onclick={() => onSelectTab(item.id)}>
					{item.label}
				</button>
			{/each}
		</nav>
	</aside>

	<main>
		<h1>{title}</h1>
		{#if statusMessage}
			<div class="dash-msg" class:err={statusError} role="status">{statusMessage}</div>
		{/if}
		<div class="dash-view">
			{@render children()}
		</div>
	</main>

	<footer>sota.ai.id · Otomasi Cerdas yang Menyesuaikan Usaha Anda.</footer>
</div>
