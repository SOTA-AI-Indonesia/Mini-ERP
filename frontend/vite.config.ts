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
			// Pertahankan Host header asli (changeOrigin: false) agar CSRF,
			// Google OAuth redirect_uri, dan WebAuthn expectedOrigin cocok dengan origin FE.
			'/api': 'http://localhost:8787'
		}
	},
	devtools: { apply: 'serve', clientAuth: true }
});
