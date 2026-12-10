<script lang="ts">
	import { onMount } from 'svelte';
	import { client } from '#lib';

	let message = $state<string>('');
	let error = $state<string>('');
	let loading = $state(true);

	async function fetchHello() {
		loading = true;
		error = '';
		try {
			const res = await client.api.hello.$get();
			if (!res.ok) {
				throw new Error(`HTTP ${res.status}`);
			}
			const data = await res.json();
			message = data.message;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to fetch API';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void fetchHello();
	});
</script>

<h1>Welcome to SvelteKit</h1>
<p>
	{#if loading}
		Loading from backend...
	{:else if error}
		Error: {error}
	{:else}
		Backend response: {message}
	{/if}
</p>
<button type="button" onclick={() => void fetchHello()}>Refetch</button>
