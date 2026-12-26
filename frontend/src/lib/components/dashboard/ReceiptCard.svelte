<script lang="ts">
	import { formatRp } from '#lib/pos/store.svelte.ts';
	import type { SaleTransaction } from '#lib/pos/types.ts';

	interface Props {
		transaction: SaleTransaction;
		allowCancel?: boolean;
		onClose: () => void;
		onCancel?: (txNo: number) => void;
	}

	let { transaction, allowCancel = true, onClose, onCancel }: Props = $props();

	let confirming = $state(false);

	function handleCancelClick() {
		if (!confirming) {
			confirming = true;
			return;
		}
		confirming = false;
		onCancel?.(transaction.no);
	}
</script>

<section class="panel">
	<h2>Struk #{transaction.no}</h2>
	{#each transaction.items as item (item.id)}
		<div class="row">
			<span>{item.name} × {item.qty}</span>
			<span class="mono-val">{formatRp(item.price * item.qty)}</span>
		</div>
	{/each}
	<div class="row">
		<span>Diskon</span>
		<span class="mono-val">{formatRp(transaction.discount)}</span>
	</div>
	<div class="row">
		<span>PPN</span>
		<span class="mono-val">{formatRp(transaction.tax)}</span>
	</div>
	<div class="row total-box">
		<span>Total</span>
		<span>{formatRp(transaction.total)}</span>
	</div>
	<div class="bar">
		<button class="dash-btn" type="button" onclick={onClose}>Tutup</button>
		{#if allowCancel && onCancel}
			<button
				class="dash-btn"
				type="button"
				onclick={handleCancelClick}
				disabled={Boolean(transaction.batchId)}
				title={transaction.batchId ? 'Transaksi sudah tutup buku' : undefined}
			>
				{transaction.batchId
					? 'Sudah tutup buku'
					: confirming
						? 'Klik lagi untuk membatalkan'
						: 'Batalkan transaksi'}
			</button>
		{/if}
	</div>
</section>
