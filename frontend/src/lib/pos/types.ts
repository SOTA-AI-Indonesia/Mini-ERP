export type PaymentMethod = 'Tunai' | 'QRIS' | 'Debit';
export type ExpenseCategory = 'Operasional' | 'Listrik dan air' | 'Gaji' | 'Lainnya';

export type DashboardTab =
	| 'owner'
	| 'beranda'
	| 'kasir'
	| 'produk'
	| 'transaksi'
	| 'pelanggan'
	| 'pembelian'
	| 'shift'
	| 'analisis'
	| 'tutup'
	| 'laporan'
	| 'pengeluaran'
	| 'profil';

export interface NavItem {
	id: DashboardTab;
	label: string;
	title: string;
}

export interface Product {
	id: number;
	name: string;
	category: string;
	price: number;
	cost: number;
	stock: number;
}

export interface SaleItem {
	id: number;
	name: string;
	category: string;
	price: number;
	cost: number;
	qty: number;
}

export interface SaleTransaction {
	no: number;
	date: string; // YYYY-MM-DD
	time: string; // HH.mm
	items: SaleItem[];
	discount: number;
	tax: number;
	total: number;
	payment: PaymentMethod;
	customer: string;
	batchId?: string;
}

export interface Customer {
	name: string;
	phone: string;
	points: number;
}

export interface PurchaseOrder {
	id: number;
	date: string;
	supplier: string;
	productId: number;
	productName: string;
	qty: number;
	unitCost: number;
	received: boolean;
}

export interface Expense {
	id: number;
	time: string;
	description: string;
	category: ExpenseCategory;
	amount: number;
}

export interface CashierShift {
	id: number;
	startTxNo: number;
	cashier: string;
	openingCash: number;
	openedAt: string;
	closedAt?: string;
	expectedCash?: number;
	actualCash?: number;
}

export interface ClosingBatch {
	id: string;
	createdAt: string;
	count: number;
	total: number;
	synced: boolean;
}

export interface PosState {
	products: Product[];
	transactions: SaleTransaction[];
	customers: Customer[];
	heldCarts: Record<number, number>[];
	purchaseOrders: PurchaseOrder[];
	expenses: Expense[];
	shifts: CashierShift[];
	batches: ClosingBatch[];
	lastBackupAt: string;
}
