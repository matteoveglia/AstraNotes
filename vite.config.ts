import { sentryVitePlugin } from "@sentry/vite-plugin";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";
import { dirname, resolve } from "node:path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// https://vitejs.dev/config/
export default defineConfig({
	build: {
		// Set limit to 2000 kB
		chunkSizeWarningLimit: 3000,

		sourcemap: true,
	},
	plugins: [
		react(),
		tailwindcss(),
		// Ordinary local builds and CI tests must not initialize Sentry's
		// network-capable upload plugin. A release operator can opt in by
		// explicitly providing a token, with build telemetry disabled.
		...(process.env.SENTRY_AUTH_TOKEN
			? [
					sentryVitePlugin({
						org: "astra-lumen-images-inc",
						project: "astranotes-react",
						authToken: process.env.SENTRY_AUTH_TOKEN,
						telemetry: false,
						sourcemaps: {
							assets: "./dist/**",
						},
					}),
				]
			: []),
	],
	resolve: {
		alias: {
			"@": resolve(__dirname, "./src"),
		},
	},
	test: {
		globals: true,
		environment: "jsdom",
		setupFiles: ["./src/test/setup.ts"],
		css: false,
		coverage: {
			provider: "v8",
			reporter: ["text", "json", "html"],
			exclude: [
				"node_modules/**",
				"dist/**",
				"src/test/**",
				"**/*.d.ts",
				"**/*.test.{ts,tsx}",
				"**/types/**",
			],
		},
		include: [
			"src/**/*.{test,spec}.{ts,tsx}",
			"src/test/store/**/*.{test,spec}.{ts,tsx}",
		],
	},
});
