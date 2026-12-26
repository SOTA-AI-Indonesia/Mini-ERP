<script lang="ts">
	import { formatRp, posStore } from '#lib/pos/store.svelte.ts';
	import type { PaymentMethod } from '#lib/pos/types.ts';

	interface Props {
		onNotify: (msg: string, isError?: boolean) => void;
	}

	let { onNotify }: Props = $props();

	let query = $state('');
	let cart = $state<Record<number, number>>({});
	let discountPct = $state(0);
	let includeTax = $state(false);
	let payment = $state<PaymentMethod>('Tunai');
	let customer = $state('');
	let cashInput = $state('');

	let filteredProducts = $derived(
		posStore.state.products.filter((p) =>
			`${p.name} ${p.category}`.toLowerCase().includes(query.trim().toLowerCase())
		)
	);

	let cartLines = $derived(
		Object.entries(cart)
			.map(([idStr, qty]) => {
				const product = posStore.findProduct(Number(idStr));
				return product && qty > 0 ? { product, qty } : null;
			})
			.filter((x): x is NonNullable<typeof x> => x !== null)
	);

	let totals = $derived.by(() => {
		const sub = cartLines.reduce((acc, line) => acc + line.product.price * line.qty, 0);
		const clampedDisc = Math.min(100, Math.max(0, discountPct || 0));
		const disc = (sub * clampedDisc) / 100;
		const tax = includeTax ? (sub - disc) * 0.11 : 0;
		return { sub, disc, tax, total: Math.round(sub - disc + tax) };
	});

	function addItem(productId: number) {
		const p = posStore.findProduct(productId);
		if (!p) return;
		const current = cart[productId] ?? 0;
		if (current < p.stock) {
			cart = { ...cart, [productId]: current + 1 };
		}
	}

	function removeItem(productId: number) {
		const current = cart[productId] ?? 0;
		if (current <= 1) {
			const next = { ...cart };
			delete next[productId];
			cart = next;
		} else {
			cart = { ...cart, [productId]: current - 1 };
		}
	}

	function handlePay() {
		const res = posStore.checkout({
			cart,
			discountPct,
			includeTax,
			payment,
			customer,
			cashReceived: Number(cashInput || 0)
		});
		onNotify(res.message, !res.ok);
		if (res.ok) {
			cart = {};
			discountPct = 0;
			cashInput = '';
			customer = '';
		}
	}

	function handleHold() {
		if (cartLines.length === 0) return;
		onNotify(posStore.holdCart(cart));
		cart = {};
	}

	function handleTakeHeld(index: number) {
		if (cartLines.length > 0) {
			onNotify('Selesaikan atau tahan keranjang ini dulu.', true);
			return;
		}
		cart = posStore.takeHeldCart(index);
		onNotify('Pesanan yang ditahan dimuat kembali.');
	}
</script>

<div class="grid-auto">
	<section class="panel">
		<div class="bar">
			<input
				class="dash-input"
				type="search"
				placeholder="Cari produk atau kategori"
				bind:value={query}
			/>
		</div>
		<div class="menu">
			{#if filteredProducts.length === 0}
				<p>Produk tidak ditemukan.</p>
			{:else}
				{#each filteredProducts as p (p.id)}
					<button
						type="button"
						onclick={() => addItem(p.id)}
						disabled={(cart[p.id] ?? 0) >= p.stock}
					>
						<b>{p.name}</b>
						{formatRp(p.price)}<br />
						<small>Stok {p.stock}</small>
					</button>
				{/each}
			{/if}
		</div>
	</section>

	<section class="panel">
		<h2>Keranjang</h2>
		{#if cartLines.length === 0}
			<p>Pilih produk untuk mulai.</p>
		{:else}
			{#each cartLines as line (line.product.id)}
				<div class="row">
					<span>{line.product.name} × {line.qty}</span>
					<span>
						<button
							class="dash-btn sm"
							type="button"
							aria-label="Kurangi {line.product.name}"
							onclick={() => removeItem(line.product.id)}
						>
							−
						</button>
						<button
							class="dash-btn sm"
							type="button"
							aria-label="Tambah {line.product.name}"
							onclick={() => addItem(line.product.id)}
						>
							+
						</button>
					</span>
				</div>
			{/each}
		{/if}

		<div class="bar">
			<select class="dash-select" bind:value={customer} aria-label="Pelanggan">
				<option value="">Pelanggan umum</option>
				{#each posStore.state.customers as c (c.name)}
					<option value={c.name}>{c.name}</option>
				{/each}
			</select>
			<label class="inline-opt">
				Diskon %
				<input
					class="dash-input"
					type="number"
					min="0"
					max="100"
					bind:value={discountPct}
					style:width="76px"
				/>
			</label>
			<label class="inline-opt">
				<input type="checkbox" bind:checked={includeTax} />
				PPN 11%
			</label>
		</div>

		<div class="row">
			<span>Subtotal</span>
			<span class="mono-val">{formatRp(totals.sub)}</span>
		</div>
		<div class="row total-box">
			<span>Total</span>
			<span>{formatRp(totals.total)}</span>
		</div>

		<div class="bar">
			<select class="dash-select" bind:value={payment} aria-label="Metode pembayaran">
				<option value="Tunai">Tunai</option>
				<option value="QRIS">QRIS</option>
				<option value="Debit">Debit</option>
			</select>
			{#if payment === 'Tunai'}
				<input
					class="dash-input"
					type="number"
					min="0"
					placeholder="Uang diterima"
					bind:value={cashInput}
				/>
			{/if}
		</div>

		<div class="bar">
			<button class="dash-btn primary" type="button" onclick={handlePay}>Bayar</button>
			<button class="dash-btn" type="button" onclick={handleHold}>Tahan pesanan</button>
			{#each posStore.state.heldCarts as held, i (i)}
				<button class="dash-btn" type="button" onclick={() => handleTakeHeld(i)}>
					Ambil pesanan {i + 1} ({Object.keys(held).length})
				</button>
			{/each}
		</div>
	</section>
</div>
