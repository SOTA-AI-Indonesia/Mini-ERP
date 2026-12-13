/**
 * Normalisasi no WA ke format 62xxxxxxxxxx (tanpa +, spasi, atau strip).
 * Menerima: 0812-3456-7890, +62 812 3456 7890, 812345678901, 62812...
 * Mengembalikan null kalau bentuknya tidak valid.
 */
export function normalizeWa(input: string): string | null {
	let d = input.replace(/[\s\-().]/g, '');
	if (d.startsWith('+')) d = d.slice(1);
	if (!/^\d+$/.test(d)) return null;

	if (d.startsWith('0')) d = '62' + d.slice(1);
	else if (d.startsWith('8')) d = '62' + d;

	// 628 + 7–11 digit (total 11–15 digit)
	return /^628\d{7,11}$/.test(d) ? d : null;
}

/** Hanya menerima alamat @gmail.com (dipakai sebagai login_hint ke Google OAuth). */
export function normalizeGmail(input: string): string | null {
	const v = input.trim().toLowerCase();
	return /^[a-z0-9._%+-]+@gmail\.com$/.test(v) ? v : null;
}
