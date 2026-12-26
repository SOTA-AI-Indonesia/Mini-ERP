import { svelteDevtools } from '@sveltejs/vite-devtools-svelte';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		svelteDevtools(),
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({
				fallback: 'index.html'
			})
		})
	],
	server: {
		proxy: {
			// Teruskan X-Forwarded-Host/Proto agar backend di port 8787 mengetahui origin FE (localhost:5173)
			// untuk Google OAuth redirect_uri dan WebAuthn expectedOrigin.
			'/api': {
				target: 'http://localhost:8787',
				xfwd: true
			}
		}
	},
	devtools: { apply: 'serve', clientAuth: true }
});
