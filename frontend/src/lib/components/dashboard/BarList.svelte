<script lang="ts">
	import { formatRp } from '#lib/pos/store.svelte.ts';

	interface Props {
		rows: [string, number][];
	}

	let { rows }: Props = $props();

	let maxVal = $derived(Math.max(1, ...rows.map((r) => r[1])));
</script>

{#if rows.length === 0}
	<p>Belum ada data.</p>
{:else}
	{#each rows as [label, value] (label)}
		<div class="row">
			<span>{label}</span>
			<b>{formatRp(value)}</b>
		</div>
		<div class="track">
			<i style:width="{(value / maxVal) * 100}%"></i>
		</div>
	{/each}
{/if}
