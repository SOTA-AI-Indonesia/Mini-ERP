<script lang="ts">
	import type { PublicUser } from '#lib/types.ts';

	interface Props {
		user: PublicUser;
		loggingOut: boolean;
		onLogout: () => void;
	}

	let { user, loggingOut, onLogout }: Props = $props();
</script>

<section class="panel">
	<h2>{user.name}</h2>
	<dl class="profile">
		<dt>Peran</dt>
		<dd>{user.role === 'owner' ? 'Owner' : 'Operator'}</dd>
		<dt>WhatsApp</dt>
		<dd class="mono">{user.whatsapp}</dd>
		<dt>Gmail</dt>
		<dd class="mono">{user.email}</dd>
		{#if user.role === 'owner'}
			<dt>Backup Drive</dt>
			<dd>
				{user.drive_backup_status === 'connected'
					? 'Terhubung'
					: user.drive_backup_status === 'reauth_required'
						? 'Perlu otorisasi ulang'
						: 'Belum aktif'}
			</dd>
		{/if}
	</dl>
	<button class="dash-btn" type="button" onclick={onLogout} disabled={loggingOut}>
		{loggingOut ? 'Keluar…' : 'Keluar'}
	</button>
</section>
