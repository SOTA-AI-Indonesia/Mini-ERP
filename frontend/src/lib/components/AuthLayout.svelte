<script lang="ts">
	import type { Snippet } from 'svelte';
	import logoLight from '#lib/assets/logo-light.svg';
	import logoDark from '#lib/assets/logo-dark.svg';

	interface Props {
		title: string;
		subtitle?: string;
		step?: string;
		children: Snippet;
	}

	let { title, subtitle, step, children }: Props = $props();
</script>

<svelte:head>
	<title>{title} — SOTA AI Indonesia</title>
</svelte:head>

<main class="shell">
	<section class="card">
		<!-- Logo adaptif terang/gelap mengikuti tema perangkat (brand kit §02) -->
		<div class="brand">
			<picture>
				<source srcset={logoDark} media="(prefers-color-scheme: dark)" />
				<img src={logoLight} alt="Logo SOTA" width="56" height="56" />
			</picture>
			<div class="brand-name">
				SOTA AI Indonesia
				<small>Otomasi Cerdas yang Menyesuaikan Usaha Anda.</small>
			</div>
		</div>

		{#if step}<span class="step">{step}</span>{/if}
		<h1>{title}</h1>
		{#if subtitle}<p class="subtitle">{subtitle}</p>{/if}
		{@render children()}
	</section>

	<footer class="site-footer">
		PT Solusi Otomasi Teknologi Adaptif
		<span class="domain">sota.ai.id</span>
	</footer>
</main>
