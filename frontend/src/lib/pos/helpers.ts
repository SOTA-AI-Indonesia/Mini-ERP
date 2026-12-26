import type { PaymentMethod, PosState, Product, SaleTransaction } from './types.ts';

export function formatRp(value: number): string {
	return 'Rp' + Math.round(value).toLocaleString('id-ID');
}

export function dayOffset(offset = 0): string {
	const d = new Date();
	d.setDate(d.getDate() - offset);
	return d.toLocaleDateString('sv');
}

export function nowLabel(): string {
	return new Date().toLocaleString('id-ID', {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit'
	});
}

export function nowTimeHHMM(): string {
	return new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export function nowIso(): string {
	return new Date().toISOString();
}

export function calcProfit(tx: SaleTransaction): number {
	return tx.items.reduce((acc, item) => acc + (item.price - item.cost) * item.qty, 0) - tx.discount;
}

export function createSeedState(): PosState {
	const seedProducts: [string, string, number, number, number][] = [
		['Beras 5 kg', 'Sembako', 75000, 68000, 14],
		['Minyak goreng 1 L', 'Sembako', 19000, 16500, 8],
		['Gula pasir 1 kg', 'Sembako', 18000, 15500, 22],
		['Telur 1 kg', 'Sembako', 29000, 26000, 5],
		['Mi instan', 'Makanan', 3500, 2900, 96],
		['Kopi saset', 'Minuman', 2000, 1500, 120],
		['Air mineral 600 ml', 'Minuman', 4000, 2500, 7],
		['Sabun mandi', 'Kebersihan', 5000, 3800, 31]
	];

	const products: Product[] = seedProducts.map(([name, category, price, cost, stock], index) => ({
		id: index + 1,
		name,
		category,
		price,
		cost,
		stock
	}));

	const methods: PaymentMethod[] = ['Tunai', 'QRIS', 'Debit'];
	const transactions: SaleTransaction[] = [];
	const today = dayOffset(0);

	for (let o = 6; o >= 0; o--) {
		const date = dayOffset(o);
		const count = 5 + ((o * 3) % 4);
		for (let j = 0; j < count; j++) {
			const items = [0, 1, 2].map((x) => {
				const p = products[(o + j * 3 + x * 2) % products.length];
				return {
					id: p.id,
					name: p.name,
					category: p.category,
					price: p.price,
					cost: p.cost,
					qty: 1 + ((j + x) % 3)
				};
			});
			const total = items.reduce((acc, i) => acc + i.price * i.qty, 0);
			transactions.push({
				no: transactions.length + 1,
				date,
				time: `${String(8 + j).padStart(2, '0')}.15`,
				items,
				discount: 0,
				tax: 0,
				total,
				payment: methods[j % 3],
				customer: '',
				batchId: date < today ? 'contoh' : undefined
			});
		}
	}

	return {
		products,
		transactions,
		customers: [
			{ name: 'Bu Sari', phone: 'contoh', points: 24 },
			{ name: 'Pak Budi', phone: 'contoh', points: 11 }
		],
		heldCarts: [],
		purchaseOrders: [],
		expenses: [],
		shifts: [],
		batches: [],
		lastBackupAt: 'Belum pernah'
	};
}
