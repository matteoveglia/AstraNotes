import { useAppModeStore, type AppMode } from "@/store/appModeStore";
import { clearThumbnailCache } from "@/services/thumbnailService";
import { db } from "@/store/db";

interface SwitchOptions {
	/** Optional callback invoked after the safe DB reset, before reload. */
	onBeforeReset?: () => void;
}

export async function switchAppMode(
	mode: AppMode,
	options?: SwitchOptions,
): Promise<void> {
	const store = useAppModeStore.getState();
	const currentMode = store.appMode;

	if (currentMode === mode) {
		return;
	}

	const previousSeed = store.demoSeedVersion;
	try {
		await db.clearCache({
			protectLocalWork: currentMode === "real",
			beforeReset: () => {
				options?.onBeforeReset?.();
				try {
					clearThumbnailCache();
				} catch (error) {
					console.warn(
						"[switchAppMode] Failed to clear thumbnail cache",
						error,
					);
				}
			},
			beforeReload: () => {
				// The page is about to reload. Avoid triggering old-page
				// listeners before the new mode can initialize from scratch.
				store.setMode(mode, { silent: true });
			},
		});
	} catch (error) {
		if (useAppModeStore.getState().appMode !== currentMode) {
			store.setMode(currentMode, { silent: true });
			store.setDemoSeedVersion(previousSeed);
		}
		console.error("[switchAppMode] Failed to clear application cache", error);
		throw error;
	}
}
