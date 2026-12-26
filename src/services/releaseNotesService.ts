/**
 * @fileoverview releaseNotesService.ts
 * Suspense-compatible release notes service that handles caching and promise management.
 * Eliminates complex loading state management in WhatsNewModal.
 */

import { githubService, type GitHubRelease } from "./githubService";

// Cache for release data
let cachedRelease: GitHubRelease | null = null;

// Cache for in-flight promise
let releasePromise: Promise<void> | null = null;
let releaseFailure: Error | null = null;

// Cache TTL (1 hour)
const CACHE_TTL = 60 * 60 * 1000;

// Last fetch timestamp
let lastFetchedAt: number | null = null;

/**
 * Suspense-compatible release notes fetch function
 * Throws a promise if the fetch is still in progress, returns release data when ready
 */
export function fetchReleaseDataSuspense(): GitHubRelease {
	// Check cache with TTL
	if (
		cachedRelease &&
		lastFetchedAt &&
		Date.now() - lastFetchedAt < CACHE_TTL
	) {
		console.debug(
			"[ReleaseNotesService] Using fresh cached GitHub release data",
		);
		return cachedRelease;
	}

	// React retries a suspended render when its promise settles. Preserve a
	// failure across those retries, otherwise an offline launch loops requests.
	if (releaseFailure) {
		if (cachedRelease) return cachedRelease;
		throw releaseFailure;
	}

	if (releasePromise) throw releasePromise;

	const pending: Promise<void> = githubService.getLatestRelease().then(
		(release) => {
			// Ignore a result from a request explicitly superseded by Retry.
			if (releasePromise !== pending) return;
			cachedRelease = release;
			lastFetchedAt = Date.now();
			releasePromise = null;
		},
		(error: unknown) => {
			if (releasePromise !== pending) return;
			releaseFailure =
				error instanceof Error
					? error
					: new Error("Could not load release notes");
			releasePromise = null;
			// This handler settles the Suspense promise without rejecting an
			// unobserved chain. The next render uses stale data or throws the
			// stored error to the dialog's ErrorBoundary.
		},
	);
	releasePromise = pending;
	throw pending;
}

/**
 * Force a fresh request, retaining any old successful release as offline fallback.
 */
export function refreshReleaseData(): void {
	lastFetchedAt = null;
	releasePromise = null;
	releaseFailure = null;
}

/**
 * Gets cached release data if available (for non-Suspense usage)
 */
export function getCachedReleaseData(): GitHubRelease | null {
	return cachedRelease;
}

/**
 * Gets cache age in milliseconds (for debugging)
 */
export function getCacheAge(): number | null {
	return lastFetchedAt ? Date.now() - lastFetchedAt : null;
}

/**
 * Check if cache is fresh (within TTL)
 */
export function isCacheFresh(): boolean {
	return !!(
		cachedRelease &&
		lastFetchedAt &&
		Date.now() - lastFetchedAt < CACHE_TTL
	);
}
