<script lang="ts">
	import { onMount } from 'svelte';
	import ClosingHistoryTable from './ClosingHistoryTable.svelte';
	import { ApiError, client, jsonBody, readApiError } from '#lib/api.ts';
	import { formatRp, posStore } from '#lib/pos/store.svelte.ts';
	import { WebAuthnError, getAssertion, isWebAuthnSupported } from '#lib/webauthn.ts';

	interface Props {
		onNotify: (msg: string, isError?: boolean) => void;
	}

	let { onNotify }: Props = $props();

	let busy = $state(false);
	let online = $state(true);
	let webauthnSupported = $state(true);

	onMount(() => {
		online = navigator.onLine;
		webauthnSupported = isWebAuthnSupported();
		const onOnline = () => (online = true);
		const onOffline = () => (online = false);
		window.addEventListener('online', onOnline);
		window.addEventListener('offline', onOffline);
		return () => {
			window.removeEventListener('online', onOnline);
			window.removeEventListener('offline', onOffline);
		};
	});

	let openTx = $derived(posStore.openTransactions());
	let openTotal = $derived(openTx.reduce((acc, t) => acc + t.total, 0));
	let pendingBatches = $derived(posStore.state.batches.filter((b) => !b.synced));

	async function syncBatchWithPasskey(batchId: string) {
		const challengeRes = await client.api.closing.challenge.$post();
		if (!challengeRes.ok) {
			throw await readApiError(challengeRes);
		}
		const options = await challengeRes.json();
		const assertion = await getAssertion(options);

		const salesLogs = posStore.state.transactions.filter((t) => t.batchId === batchId);
		const syncRes = await client.api.closing.sync.$post(
			undefined,
			jsonBody({
				closing_batch_id: batchId,
				webauthn_assertion: assertion,
				sales_logs: salesLogs
			})
		);
		if (!syncRes.ok) {
			throw await readApiError(syncRes);
		}
		posStore.markBatchSynced(batchId);
	}

	async function handleCloseBook() {
		if (busy) return;
		if (openTx.length === 0) {
			onNotify('Belum ada transaksi untuk ditutup.', true);
			return;
		}
		const batchId = crypto.randomUUID();
		const created = posStore.createClosingBatch(batchId);
		if (!created) return;

		if (!navigator.onLine) {
			onNotify('Offline. Batch disimpan di antrean lokal untuk disinkronkan saat online.');
			return;
		}

		busy = true;
		onNotify('');
		try {
			await syncBatchWithPasskey(batchId);
			onNotify(`Tutup buku berhasil (${created.batch.count} transaksi tersinkron).`);
		} catch (e) {
			if (e instanceof WebAuthnError || e instanceof ApiError) {
				onNotify(`Batch tersimpan di antrean: ${e.message}`, true);
			} else {
				onNotify('Sinkronisasi gagal. Batch tersimpan di antrean, coba lagi nanti.', true);
			}
		} finally {
			busy = false;
		}
	}

	async function handleSyncQueue() {
		if (busy) return;
		if (pendingBatches.length === 0) {
			onNotify('Tidak ada antrean batch yang menunggu.');
			return;
		}
		if (!navigator.onLine) {
			onNotify('Masih offline. Hubungkan internet untuk menyinkronkan antrean.', true);
			return;
		}

		busy = true;
		onNotify('');
		try {
			for (const batch of pendingBatches) {
				await syncBatchWithPasskey(batch.id);
			}
			onNotify('Semua batch antrean berhasil tersinkron.');
		} catch (e) {
			if (e instanceof WebAuthnError || e instanceof ApiError) {
				onNotify(e.message, true);
			} else {
				onNotify('Sinkronisasi antrean gagal. Coba lagi.', true);
			}
		} finally {
			busy = false;
		}
	}
</script>

<div class="stats">
	<div class="stat">
		<small>Transaksi belum ditutup</small>
		<strong>{openTx.length}</strong>
	</div>
	<div class="stat">
		<small>Nilai</small>
		<strong>{formatRp(openTotal)}</strong>
	</div>
	<div class="stat">
		<small>Batch menunggu kirim</small>
		<strong>{pendingBatches.length}</strong>
	</div>
	<div class="stat">
		<small>Jaringan</small>
		<strong>{online ? 'Online' : 'Offline'}</strong>
	</div>
</div>

<section class="panel">
	<h2>Verifikasi biometrik &amp; tutup buku</h2>
	<p>
		Tutup buku mengunci transaksi aktif menjadi satu batch dan meminta verifikasi sidik jari, wajah,
		atau PIN layar perangkat ini (Step-Up Passkey).
	</p>
	<div class="bar">
		<button
			class="dash-btn primary"
			type="button"
			onclick={() => void handleCloseBook()}
			disabled={busy || !webauthnSupported || openTx.length === 0}
		>
			{#if busy}<span class="spinner" aria-hidden="true"></span>{/if}
			{busy ? 'Menunggu verifikasi…' : 'Tutup buku'}
		</button>
		<button
			class="dash-btn"
			type="button"
			onclick={() => void handleSyncQueue()}
			disabled={busy || !webauthnSupported || pendingBatches.length === 0}
		>
			Sinkronkan antrean ({pendingBatches.length})
		</button>
	</div>
</section>

<ClosingHistoryTable batches={posStore.state.batches} />
