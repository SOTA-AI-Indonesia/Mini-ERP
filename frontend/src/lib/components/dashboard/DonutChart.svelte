<script lang="ts">
	interface Props {
		rows: [string, number][];
		centerLabel?: string;
	}

	let { rows, centerLabel = '7 hari' }: Props = $props();

	const colors = ['var(--d-bar)', 'var(--d-gold)', '#4A5565'];

	let total = $derived(rows.reduce((acc, r) => acc + r[1], 0) || 1);

	let segments = $derived.by(() => {
		let offset = 25;
		return rows.map(([name, value], i) => {
			const pct = (value / total) * 100;
			const seg = {
				name,
				pct,
				rounded: Math.round(pct),
				offset,
				color: colors[i % colors.length]
			};
			offset -= pct;
			return seg;
		});
	});
</script>

<svg class="donut" viewBox="0 0 42 42" role="img" aria-label="Distribusi metode bayar">
	{#each segments as seg (seg.name)}
		<circle
			cx="21"
			cy="21"
			r="15.9"
			pathLength="100"
			fill="none"
			stroke={seg.color}
			stroke-width="6"
			stroke-dasharray="{seg.pct} {100 - seg.pct}"
			stroke-dashoffset={seg.offset}
		/>
	{/each}
	<text x="21" y="22.5" text-anchor="middle" font-size="4">{centerLabel}</text>
</svg>

{#each segments as seg (seg.name)}
	<div class="row">
		<span>
			<span class="key-dot" style:background={seg.color}></span>{seg.name}
		</span>
		<b>{seg.rounded}%</b>
	</div>
{/each}
