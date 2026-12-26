<script lang="ts">
	import AreaChart from './AreaChart.svelte';
	import DonutChart from './DonutChart.svelte';
	import BarList from './BarList.svelte';
	import ReceiptCard from './ReceiptCard.svelte';
	import { calcProfit, dayOffset, formatRp, posStore } from '#lib/pos/store.svelte.ts';

	interface Props {
		onNotify: (msg: string, isError?: boolean) => void;
	}

	let { onNotify }: Props = $props();

	let selectedTxNo = $state<number | null>(null);

	let week = $derived(posStore.weekRevenue());
	let days = $derived(week.map(([d]) => d));
	let allWeek = $derived(posStore.state.transactions.filter((t) => days.includes(t.date)));
	let today = $derived(posStore.state.transactions.filter((t) => t.date === dayOffset(0)));
	let todayTotal = $derived(today.reduce((acc, t) => acc + t.total, 0));
	let todayProfit = $derived(today.reduce((acc, t) => acc + calcProfit(t), 0));
	let yesterdayTotal = $derived(week[5]?.[1] ?? 0);
	let diffPct = $derived(
		yesterdayTotal ? Math.round(((todayTotal - yesterdayTotal) / yesterdayTotal) * 100) : 0
	);

	let paymentRows = $derived<[string, number][]>(
		(['Tunai', 'QRIS', 'Debit'] as const).map((m) => [
			m,
			allWeek.filter((t) => t.payment === m).reduce((acc, t) => acc + t.total, 0)
		])
	);

	let busyHours = $derived.by(() => {
		const map: Record<string, number> = {};
		for (const tx of allWeek) {
			const h = tx.time.slice(0, 2);
			map[h] = (map[h] ?? 0) + tx.total;
		}
		const entries = Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
		const maxVal = Math.max(1, ...entries.map(([, v]) => v));
		return entries.map(([hour, total]) => ({
			hour,
			total,
			heightPx: (total / maxVal) * 140,
			isMax: total === maxVal
		}));
	});

	let topProducts = $derived.by<[string, number][]>(() => {
		const map: Record<string, number> = {};
		for (const tx of allWeek) {
			for (const item of tx.items) {
				map[item.name] = (map[item.name] ?? 0) + item.price * item.qty;
			}
		}
		return Object.entries(map)
			.sort((a, b) => b[1] - a[1])
			.slice(0, 5);
	});

	let lowStock = $derived(posStore.state.products.filter((p) => p.stock <= 10));
	let recentTx = $derived([...posStore.state.transactions].slice(-5).reverse());
	let activeReceipt = $derived(
		selectedTxNo !== null
			? posStore.state.transactions.find((t) => t.no === selectedTxNo)
			: undefined
	);

	function handleRestock(productId: number) {
		onNotify(posStore.restockProduct(productId, 20));
	}

	function handleCancelTx(txNo: number) {
		const res = posStore.cancelTransaction(txNo);
		if (res.ok) selectedTxNo = null;
		onNotify(res.message, !res.ok);
	}
</script>

<div class="stats">
	<div class="stat">
		<small>Penjualan hari ini</small>
		<strong>{formatRp(todayTotal)}</strong>
	</div>
	<div class="stat">
		<small>Dibanding kemarin</small>
		<strong>{diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`}</strong>
	</div>
	<div class="stat">
		<small>Laba kotor hari ini</small>
		<strong>{formatRp(todayProfit)}</strong>
	</div>
	<div class="stat">
		<small>Transaksi hari ini</small>
		<strong>{today.length}</strong>
	</div>
</div>

<section class="panel">
	<h2>Tren penjualan 7 hari</h2>
	<AreaChart rows={week} />
</section>

<div class="duo">
	<section class="panel">
		<h2>Metode bayar</h2>
		<DonutChart rows={paymentRows} />
	</section>
	<section class="panel">
		<h2>Jam ramai, total 7 hari</h2>
		<div class="cols">
			{#each busyHours as col (col.hour)}
				<div class="col-item" class:max={col.isMax} title={formatRp(col.total)}>
					<i style:height="{col.heightPx}px"></i>
					{col.hour}
				</div>
			{/each}
		</div>
	</section>
</div>

<div class="duo">
	<section class="panel">
		<h2>5 produk terlaris</h2>
		<BarList rows={topProducts} />
	</section>
	<section class="panel">
		<h2>Perlu diisi ulang</h2>
		{#if lowStock.length === 0}
			<p>Semua stok aman.</p>
		{:else}
			{#each lowStock as p (p.id)}
				<div class="row">
					<span>{p.name} <span class="warn-pill">sisa {p.stock}</span></span>
					<button class="dash-btn sm" type="button" onclick={() => handleRestock(p.id)}>
						Tambah 20
					</button>
				</div>
			{/each}
		{/if}
	</section>
</div>

{#if activeReceipt}
	<ReceiptCard
		transaction={activeReceipt}
		onClose={() => (selectedTxNo = null)}
		onCancel={handleCancelTx}
	/>
{/if}

<section class="panel">
	<h2>Transaksi terakhir</h2>
	{#if recentTx.length === 0}
		<p>Belum ada data.</p>
	{:else}
		<table>
			<thead>
				<tr>
					<th>No.</th>
					<th>Tanggal</th>
					<th>Jam</th>
					<th>Bayar</th>
					<th>Total</th>
					<th></th>
				</tr>
			</thead>
			<tbody>
				{#each recentTx as tx (tx.no)}
					<tr>
						<td>{tx.no}</td>
						<td>{tx.date}</td>
						<td>{tx.time}</td>
						<td>{tx.payment}</td>
						<td>{formatRp(tx.total)}</td>
						<td>
							<button class="dash-btn sm" type="button" onclick={() => (selectedTxNo = tx.no)}>
								Lihat struk
							</button>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>
