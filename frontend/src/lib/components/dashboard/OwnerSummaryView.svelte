<script lang="ts">
	import { onMount } from 'svelte';
	import AreaChart from './AreaChart.svelte';
	import DonutChart from './DonutChart.svelte';
	import BarList from './BarList.svelte';
	import ClosingHistoryTable from './ClosingHistoryTable.svelte';
	import { ApiError, client, jsonBody, readApiError } from '#lib/api.ts';
	import { calcProfit, formatRp, posStore } from '#lib/pos/store.svelte.ts';
	import type { DriveBackupStatus } from '#lib/types.ts';

	interface Props {
		initialDriveStatus: DriveBackupStatus;
		onNotify: (msg: string, isError?: boolean) => void;
	}

	let { initialDriveStatus, onNotify }: Props = $props();

	let driveStatus = $derived<DriveBackupStatus>(initialDriveStatus);
	let backingUp = $state(false);

	onMount(() => {
		void loadDriveStatus();
	});

	async function loadDriveStatus() {
		try {
			const res = await client.api.drive.status.$get();
			if (res.ok) {
				const data = await res.json();
				driveStatus = data.drive_backup_status;
			}
		} catch {
			/* pakai status awal dari /api/auth/me */
		}
	}

	async function handleBackup() {
		if (backingUp) return;
		backingUp = true;
		onNotify('');
		try {
			const res = await client.api.drive.backup.$post(
				undefined,
				jsonBody({ snapshot: posStore.buildBackupSnapshot() })
			);
			if (res.status === 409) {
				const err = await readApiError(res);
				driveStatus = 'reauth_required';
				onNotify(err.message, true);
				return;
			}
			if (!res.ok) {
				throw await readApiError(res);
			}
			driveStatus = 'connected';
			posStore.setLastBackupNow();
			onNotify('Backup snapshot ke Google Drive berhasil.');
		} catch (e) {
			if (e instanceof ApiError) {
				onNotify(e.message, true);
			} else {
				onNotify('Backup gagal. Periksa koneksi internet kamu.', true);
			}
		} finally {
			backingUp = false;
		}
	}

	let week = $derived(posStore.weekRevenue());
	let days = $derived(week.map(([d]) => d));
	let allWeek = $derived(posStore.state.transactions.filter((t) => days.includes(t.date)));
	let omzet7 = $derived(allWeek.reduce((acc, t) => acc + t.total, 0));
	let laba7 = $derived(allWeek.reduce((acc, t) => acc + calcProfit(t), 0));
	let marginPct = $derived(omzet7 ? Math.round((laba7 / omzet7) * 100) : 0);
	let avgBasket = $derived(omzet7 / (allWeek.length || 1));

	let prev3 = $derived(week.slice(0, 3).reduce((acc, [, v]) => acc + v, 0));
	let last3 = $derived(week.slice(3, 6).reduce((acc, [, v]) => acc + v, 0));
	let trendPct = $derived(prev3 ? Math.round(((last3 - prev3) / prev3) * 100) : 0);

	let profitSeries = $derived<[string, number][]>(
		days.map((d) => [
			d,
			posStore.state.transactions
				.filter((t) => t.date === d)
				.reduce((acc, t) => acc + calcProfit(t), 0)
		])
	);

	let paymentRows = $derived<[string, number][]>(
		(['Tunai', 'QRIS', 'Debit'] as const).map((m) => [
			m,
			allWeek.filter((t) => t.payment === m).reduce((acc, t) => acc + t.total, 0)
		])
	);

	let categoryRows = $derived.by<[string, number][]>(() => {
		const map: Record<string, number> = {};
		for (const tx of allWeek) {
			for (const item of tx.items) {
				map[item.category] = (map[item.category] ?? 0) + item.price * item.qty;
			}
		}
		return Object.entries(map).sort((a, b) => b[1] - a[1]);
	});

	let topProfitRows = $derived.by<[string, number][]>(() => {
		const map: Record<string, number> = {};
		for (const tx of allWeek) {
			for (const item of tx.items) {
				map[item.name] = (map[item.name] ?? 0) + (item.price - item.cost) * item.qty;
			}
		}
		return Object.entries(map)
			.sort((a, b) => b[1] - a[1])
			.slice(0, 5);
	});

	let hourRows = $derived.by<[string, number][]>(() => {
		const map: Record<string, number> = {};
		for (const tx of allWeek) {
			const h = `${tx.time.slice(0, 2)}.00`;
			map[h] = (map[h] ?? 0) + tx.total;
		}
		return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
	});

	let peakHour = $derived([...hourRows].sort((a, b) => b[1] - a[1])[0]);
	let topProduct = $derived(topProfitRows[0]);
	let lowStockCount = $derived(posStore.state.products.filter((p) => p.stock <= 10).length);

	let driveLabel = $derived(
		driveStatus === 'connected'
			? 'Terhubung'
			: driveStatus === 'reauth_required'
				? 'Perlu otorisasi ulang'
				: 'Belum aktif'
	);
</script>

<div class="stats">
	<div class="stat">
		<small>Omzet 7 hari</small>
		<strong>{formatRp(omzet7)}</strong>
	</div>
	<div class="stat">
		<small>Laba kotor 7 hari</small>
		<strong>{formatRp(laba7)}</strong>
	</div>
	<div class="stat">
		<small>Margin kotor</small>
		<strong>{marginPct}%</strong>
	</div>
	<div class="stat">
		<small>Rata-rata belanja</small>
		<strong>{formatRp(avgBasket)}</strong>
	</div>
	<div class="stat">
		<small>Tren 3 hari</small>
		<strong>{trendPct > 0 ? `+${trendPct}%` : `${trendPct}%`}</strong>
	</div>
</div>

<section class="panel">
	<h2>Tren omzet harian</h2>
	<AreaChart rows={week} label="Tren omzet harian 7 hari" />
</section>

<section class="panel">
	<h2>Tren laba kotor harian</h2>
	<AreaChart rows={profitSeries} label="Tren laba kotor harian 7 hari" />
</section>

<section class="panel">
	<h2>Insight usaha</h2>
	<p>
		Omzet 3 hari terakhir (tanpa hari ini) {trendPct >= 0 ? 'naik' : 'turun'}
		{Math.abs(trendPct)}% dibanding 3 hari sebelumnya.
	</p>
	{#if peakHour}
		<p>Jam paling ramai: {peakHour[0]}.</p>
	{/if}
	{#if topProduct}
		<p>Penyumbang laba terbesar: {topProduct[0]}, {formatRp(topProduct[1])}.</p>
	{/if}
	<p>{lowStockCount} produk stoknya 10 atau kurang.</p>
	<small>Dihitung dengan rumus, belum memakai model AI.</small>
</section>

<div class="duo">
	<section class="panel">
		<h2>Metode bayar</h2>
		<DonutChart rows={paymentRows} />
	</section>
	<section class="panel">
		<h2>Omzet per kategori</h2>
		<BarList rows={categoryRows} />
	</section>
</div>

<div class="duo">
	<section class="panel">
		<h2>Laba per produk, 5 teratas</h2>
		<BarList rows={topProfitRows} />
	</section>
	<section class="panel">
		<h2>Omzet per jam</h2>
		<BarList rows={hourRows} />
	</section>
</div>

<section class="panel">
	<h2>Backup Google Drive</h2>
	<p>
		Status: <strong>{driveLabel}</strong>. Backup terakhir: {posStore.state.lastBackupAt}
	</p>
	<div class="bar">
		<button
			class="dash-btn primary"
			type="button"
			onclick={() => void handleBackup()}
			disabled={backingUp}
		>
			{#if backingUp}<span class="spinner" aria-hidden="true"></span>{/if}
			{backingUp ? 'Mengunggah backup…' : 'Backup snapshot sekarang'}
		</button>
	</div>
</section>

<ClosingHistoryTable batches={posStore.state.batches} />
