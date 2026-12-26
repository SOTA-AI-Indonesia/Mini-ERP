<script lang="ts">
	import { formatRp } from '#lib/pos/store.svelte.ts';

	interface Props {
		rows: [string, number][];
		label?: string;
	}

	let { rows, label = 'Grafik penjualan 7 hari' }: Props = $props();

	let maxVal = $derived(Math.max(1, ...rows.map((r) => r[1])) * 1.15);
	let xPos = (i: number) => 40 + i * (620 / Math.max(1, rows.length - 1));
	let yPos = (v: number) => 200 - (v / maxVal) * 180;
	let polylinePoints = $derived(rows.map((r, i) => `${xPos(i)},${yPos(r[1])}`).join(' '));
</script>

<svg class="chart" viewBox="0 0 700 230" role="img" aria-label={label}>
	{#each [0, 0.5, 1] as f (f)}
		<line x1="40" x2="660" y1={200 - f * 180} y2={200 - f * 180} stroke="var(--d-line)" />
	{/each}
	{#if rows.length > 0}
		<polygon points="40,200 {polylinePoints} 660,200" fill="var(--d-bar)" opacity="0.1" />
		<polyline
			points={polylinePoints}
			fill="none"
			stroke="var(--d-bar)"
			stroke-width="3"
			stroke-linejoin="round"
		/>
		{#each rows as [date, value], i (date)}
			{@const isLast = i === rows.length - 1}
			<circle
				cx={xPos(i)}
				cy={yPos(value)}
				r={isLast ? 7 : 4}
				fill={isLast ? 'var(--d-gold)' : 'var(--d-bar)'}
			>
				<title>{date}: {formatRp(value)}</title>
			</circle>
			<text x={xPos(i)} y={yPos(value) - 12} text-anchor="middle">
				{Math.round(value / 1000)}rb
			</text>
			<text x={xPos(i)} y="222" text-anchor="middle">{date.slice(8)}/{date.slice(5, 7)}</text>
		{/each}
	{/if}
</svg>
