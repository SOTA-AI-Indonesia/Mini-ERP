import {
	calcProfit,
	createSeedState,
	dayOffset,
	formatRp,
	nowIso,
	nowLabel,
	nowTimeHHMM
} from './helpers.ts';
import type {
	CashierShift,
	ClosingBatch,
	ExpenseCategory,
	PaymentMethod,
	PosState,
	Product,
	SaleTransaction
} from './types.ts';

export { calcProfit, createSeedState, dayOffset, formatRp, nowLabel };

const STORAGE_KEY = 'waskita_pos_v1';

function loadState(): PosState {
	if (typeof window === 'undefined') return createSeedState();
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as Partial<PosState>;
			const seed = createSeedState();
			return {
				products: Array.isArray(parsed.products) ? parsed.products : seed.products,
				transactions: Array.isArray(parsed.transactions) ? parsed.transactions : seed.transactions,
				customers: Array.isArray(parsed.customers) ? parsed.customers : seed.customers,
				heldCarts: Array.isArray(parsed.heldCarts) ? parsed.heldCarts : [],
				purchaseOrders: Array.isArray(parsed.purchaseOrders) ? parsed.purchaseOrders : [],
				expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
				shifts: Array.isArray(parsed.shifts) ? parsed.shifts : [],
				batches: Array.isArray(parsed.batches) ? parsed.batches : [],
				lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : 'Belum pernah'
			};
		}
	} catch {
		/* abaikan storage rusak */
	}
	return createSeedState();
}

export class PosStore {
	state = $state<PosState>(createSeedState());
	hydrated = $state(false);

	hydrate() {
		if (this.hydrated) return;
		this.state = loadState();
		this.hydrated = true;
	}

	persist() {
		if (typeof window === 'undefined') return;
		try {
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
		} catch {
			/* abaikan quota error */
		}
	}

	findProduct(id: number): Product | undefined {
		return this.state.products.find((p) => p.id === id);
	}

	weekRevenue(): [string, number][] {
		return [6, 5, 4, 3, 2, 1, 0].map((o) => {
			const d = dayOffset(o);
			const total = this.state.transactions
				.filter((t) => t.date === d)
				.reduce((acc, t) => acc + t.total, 0);
			return [d, total];
		});
	}

	openTransactions(): SaleTransaction[] {
		return this.state.transactions.filter((t) => !t.batchId);
	}

	activeShift(): CashierShift | undefined {
		return this.state.shifts.find((s) => !s.closedAt);
	}

	drawerCash(shift: CashierShift): number {
		const cashSales = this.state.transactions
			.filter((t) => t.no > shift.startTxNo && t.payment === 'Tunai')
			.reduce((acc, t) => acc + t.total, 0);
		const cashExpenses = this.state.expenses
			.filter((e) => e.id > shift.id)
			.reduce((acc, e) => acc + e.amount, 0);
		return shift.openingCash + cashSales - cashExpenses;
	}

	restockProduct(id: number, amount = 20): string {
		const p = this.findProduct(id);
		if (!p) return 'Produk tidak ditemukan.';
		p.stock += amount;
		this.persist();
		return `Stok ${p.name} ditambah ${amount}.`;
	}

	saveProduct(input: Omit<Product, 'id'>, editId: number | null): string {
		if (editId !== null) {
			const existing = this.findProduct(editId);
			if (existing) {
				existing.name = input.name;
				existing.category = input.category;
				existing.price = input.price;
				existing.cost = input.cost;
				existing.stock = input.stock;
			}
		} else {
			this.state.products.push({
				id: Date.now(),
				...input
			});
		}
		this.persist();
		return 'Produk disimpan.';
	}

	deleteProduct(id: number): string {
		this.state.products = this.state.products.filter((p) => p.id !== id);
		for (const held of this.state.heldCarts) {
			delete held[id];
		}
		this.persist();
		return 'Produk dihapus.';
	}

	checkout(params: {
		cart: Record<number, number>;
		discountPct: number;
		includeTax: boolean;
		payment: PaymentMethod;
		customer: string;
		cashReceived: number;
	}): { ok: boolean; message: string } {
		const entries = Object.entries(params.cart)
			.map(([id, qty]) => [Number(id), qty] as const)
			.filter(([, qty]) => qty > 0);

		if (entries.length === 0) {
			return { ok: false, message: 'Pilih produk dulu.' };
		}

		const items = entries
			.map(([id, qty]) => {
				const p = this.findProduct(id);
				if (!p) return null;
				return {
					id: p.id,
					name: p.name,
					category: p.category,
					price: p.price,
					cost: p.cost,
					qty
				};
			})
			.filter((item): item is NonNullable<typeof item> => item !== null);

		const subtotal = items.reduce((acc, i) => acc + i.price * i.qty, 0);
		const discount = (subtotal * params.discountPct) / 100;
		const tax = params.includeTax ? (subtotal - discount) * 0.11 : 0;
		const total = Math.round(subtotal - discount + tax);

		if (params.payment === 'Tunai' && params.cashReceived < total) {
			return { ok: false, message: 'Uang diterima masih kurang.' };
		}

		for (const item of items) {
			const p = this.findProduct(item.id);
			if (p) p.stock = Math.max(0, p.stock - item.qty);
		}

		const no = Math.max(0, ...this.state.transactions.map((t) => t.no)) + 1;
		this.state.transactions.push({
			no,
			date: dayOffset(0),
			time: nowTimeHHMM(),
			items,
			discount,
			tax,
			total,
			payment: params.payment,
			customer: params.customer
		});

		const member = this.state.customers.find((c) => c.name === params.customer);
		if (member) {
			member.points += Math.floor(total / 10000);
		}

		this.persist();
		const changeNote =
			params.payment === 'Tunai' ? ` Kembalian ${formatRp(params.cashReceived - total)}.` : '';
		return { ok: true, message: `Transaksi #${no} berhasil.${changeNote}` };
	}

	holdCart(cart: Record<number, number>): string {
		this.state.heldCarts.push({ ...cart });
		this.persist();
		return 'Pesanan ditahan.';
	}

	takeHeldCart(index: number): Record<number, number> {
		const [taken] = this.state.heldCarts.splice(index, 1);
		const sanitized: Record<number, number> = {};
		if (taken) {
			for (const [idStr, qty] of Object.entries(taken)) {
				const id = Number(idStr);
				const p = this.findProduct(id);
				if (p && p.stock > 0) {
					sanitized[id] = Math.min(qty, p.stock);
				}
			}
		}
		this.persist();
		return sanitized;
	}

	cancelTransaction(txNo: number): { ok: boolean; message: string } {
		const tx = this.state.transactions.find((t) => t.no === txNo);
		if (!tx) return { ok: false, message: 'Transaksi tidak ditemukan.' };
		if (tx.batchId) {
			return { ok: false, message: 'Transaksi sudah tutup buku, tidak bisa dibatalkan.' };
		}

		for (const item of tx.items) {
			const p = this.findProduct(item.id);
			if (p) p.stock += item.qty;
		}
		const member = this.state.customers.find((c) => c.name === tx.customer);
		if (member) {
			member.points = Math.max(0, member.points - Math.floor(tx.total / 10000));
		}

		this.state.transactions = this.state.transactions.filter((t) => t.no !== txNo);
		this.persist();
		return { ok: true, message: 'Transaksi dibatalkan, stok dikembalikan.' };
	}

	addCustomer(name: string, phone: string): string {
		this.state.customers.push({ name, phone, points: 0 });
		this.persist();
		return 'Pelanggan ditambahkan.';
	}

	createPurchaseOrder(supplier: string, productId: number, qty: number): string {
		const p = this.findProduct(productId);
		if (!p) return 'Produk tidak ditemukan.';
		this.state.purchaseOrders.push({
			id: Date.now(),
			date: dayOffset(0),
			supplier,
			productId: p.id,
			productName: p.name,
			qty,
			unitCost: p.cost,
			received: false
		});
		this.persist();
		return 'Pesanan disimpan.';
	}

	receivePurchaseOrder(orderId: number): string {
		const po = this.state.purchaseOrders.find((o) => o.id === orderId);
		if (!po || po.received) return 'Pesanan sudah diterima.';
		const p = this.findProduct(po.productId);
		if (!p) return 'Produk ini sudah dihapus.';
		p.stock += po.qty;
		po.received = true;
		this.persist();
		return 'Stok bertambah.';
	}

	addExpense(description: string, category: ExpenseCategory, amount: number): string {
		this.state.expenses.push({
			id: Date.now(),
			time: nowLabel(),
			description,
			category,
			amount
		});
		this.persist();
		return 'Pengeluaran disimpan.';
	}

	openShift(cashier: string, openingCash: number): string {
		this.state.shifts.push({
			id: Date.now(),
			startTxNo: Math.max(0, ...this.state.transactions.map((t) => t.no)),
			cashier,
			openingCash,
			openedAt: nowLabel()
		});
		this.persist();
		return 'Shift dibuka.';
	}

	closeShift(actualCash: number): string {
		const shift = this.activeShift();
		if (!shift) return 'Tidak ada shift aktif.';
		shift.expectedCash = this.drawerCash(shift);
		shift.actualCash = actualCash;
		shift.closedAt = nowLabel();
		this.persist();
		return 'Shift ditutup.';
	}

	createClosingBatch(
		batchId: string
	): { batch: ClosingBatch; salesLogs: SaleTransaction[] } | null {
		const open = this.openTransactions();
		if (open.length === 0) return null;

		for (const tx of open) {
			tx.batchId = batchId;
		}
		const batch: ClosingBatch = {
			id: batchId,
			createdAt: nowLabel(),
			count: open.length,
			total: open.reduce((acc, t) => acc + t.total, 0),
			synced: false
		};
		this.state.batches.push(batch);
		this.persist();
		return { batch, salesLogs: open };
	}

	markBatchSynced(batchId: string) {
		const batch = this.state.batches.find((b) => b.id === batchId);
		if (batch) {
			batch.synced = true;
			this.persist();
		}
	}

	setLastBackupNow() {
		this.state.lastBackupAt = nowLabel();
		this.persist();
	}

	buildBackupSnapshot() {
		return {
			version: 1,
			exported_at: nowIso(),
			products: this.state.products,
			transactions: this.state.transactions,
			customers: this.state.customers,
			purchase_orders: this.state.purchaseOrders,
			expenses: this.state.expenses,
			shifts: this.state.shifts,
			batches: this.state.batches
		};
	}
}

export const posStore = new PosStore();
