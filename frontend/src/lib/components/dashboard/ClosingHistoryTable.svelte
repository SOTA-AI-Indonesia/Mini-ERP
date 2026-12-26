<script lang="ts">
	import { formatRp } from '#lib/pos/store.svelte.ts';
	import type { ClosingBatch } from '#lib/pos/types.ts';

	interface Props {
		batches: ClosingBatch[];
	}

	let { batches }: Props = $props();

	let reversed = $derived([...batches].reverse());
</script>

<section class="panel">
	<h2>Riwayat tutup buku</h2>
	{#if reversed.length === 0}
		<p>Belum ada data.</p>
	{:else}
		<table>
			<thead>
				<tr>
					<th>Batch</th>
					<th>Waktu</th>
					<th>Transaksi</th>
					<th>Total</th>
					<th>Status</th>
				</tr>
			</thead>
			<tbody>
				{#each reversed as batch (batch.id)}
					<tr>
						<td>{batch.id.slice(0, 11)}</td>
						<td>{batch.createdAt}</td>
						<td>{batch.count}</td>
						<td>{formatRp(batch.total)}</td>
						<td>{batch.synced ? 'Tersinkron' : 'Menunggu'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>
