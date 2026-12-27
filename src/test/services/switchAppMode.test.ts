import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	db,
	LocalWorkWouldBeLostError,
	type PlaylistRecord,
	type VersionRecord,
} from "@/store/db";
import { useAppModeStore } from "@/store/appModeStore";
import { draftSaveQueue } from "@/lib/draftSaveQueue";

vi.mock("@/services/thumbnailService", () => ({
	clearThumbnailCache: vi.fn(),
}));

import { switchAppMode } from "@/services/appMode/switchAppMode";
import { clearThumbnailCache } from "@/services/thumbnailService";

const timestamp = "2026-01-01T00:00:00.000Z";

function playlist(
	id: string,
	overrides: Partial<PlaylistRecord> = {},
): PlaylistRecord {
	return {
		id,
		name: "Synthetic playlist",
		ftrackId: "server-playlist",
		localStatus: "synced",
		ftrackSyncStatus: "synced",
		createdAt: timestamp,
		updatedAt: timestamp,
		...overrides,
	};
}

function version(
	id: string,
	playlistId: string,
	overrides: Partial<VersionRecord> = {},
): VersionRecord {
	return {
		id,
		playlistId,
		name: "Synthetic shot",
		version: 1,
		createdAt: timestamp,
		updatedAt: timestamp,
		labelId: "",
		noteStatus: "empty",
		lastModified: 0,
		...overrides,
	};
}

async function addAttachment(
	id: string,
	playlistId: string,
	versionId: string,
) {
	await db.attachments.add({
		id,
		playlistId,
		versionId,
		noteId: "",
		name: "synthetic-note.txt",
		type: "text/plain",
		size: 1,
		previewUrl: "",
		createdAt: 0,
	});
}

async function verifyMode(mode: "real" | "demo") {
	expect(useAppModeStore.getState().appMode).toBe(mode);
	expect(
		JSON.parse(localStorage.getItem("app-mode-storage")!).state.appMode,
	).toBe(mode);
}

async function resetFixture() {
	await db.transaction(
		"rw",
		db.playlists,
		db.versions,
		db.attachments,
		async () => {
			await db.attachments.clear();
			await db.versions.clear();
			await db.playlists.clear();
		},
	);
}

describe("safe application mode switches", () => {
	beforeEach(async () => {
		await resetFixture();
		useAppModeStore.getState().setMode("demo", { silent: true });
		useAppModeStore.getState().setMode("real", { silent: true });
		vi.clearAllMocks();
	});

	afterEach(async () => {
		await draftSaveQueue.discardAll();
		vi.restoreAllMocks();
		await resetFixture();
	});

	it("protects a draft on a synced playlist without touching data or UI state", async () => {
		await db.playlists.add(playlist("p1"));
		await db.versions.add(
			version("v1", "p1", {
				noteStatus: "draft",
				draftContent: "Unpublished draft",
			}),
		);
		const closeTabs = vi.fn();
		await expect(
			switchAppMode("demo", { onBeforeReset: closeTabs }),
		).rejects.toBeInstanceOf(LocalWorkWouldBeLostError);
		await verifyMode("real");
		expect((await db.versions.get(["p1", "v1"]))?.draftContent).toBe(
			"Unpublished draft",
		);
		expect(await db.playlists.count()).toBe(1);
		expect(closeTabs).not.toHaveBeenCalled();
		expect(clearThumbnailCache).not.toHaveBeenCalled();
	});

	it("flushes a queued edit before checking for unpublished local work", async () => {
		await db.playlists.add(playlist("p1"));
		await db.versions.add(version("v1", "p1"));
		draftSaveQueue.schedule(
			{ playlistId: "p1", versionId: "v1" },
			60_000,
			async () => {
				await db.versions.update(["p1", "v1"], {
					draftContent: "Pending editor draft",
					noteStatus: "draft",
				});
				return true;
			},
		);
		await expect(switchAppMode("demo")).rejects.toBeInstanceOf(
			LocalWorkWouldBeLostError,
		);
		await verifyMode("real");
		expect((await db.versions.get(["p1", "v1"]))?.draftContent).toBe(
			"Pending editor draft",
		);
	});

	it("does not clear data or switch mode when a pending write fails", async () => {
		await db.playlists.add(playlist("p1"));
		draftSaveQueue.schedule(
			{ playlistId: "p1", versionId: "v1" },
			60_000,
			async () => false,
		);
		await expect(switchAppMode("demo")).rejects.toBeInstanceOf(
			LocalWorkWouldBeLostError,
		);
		await verifyMode("real");
		expect(await db.playlists.count()).toBe(1);
	});

	it("protects an empty explicitly local playlist", async () => {
		await db.playlists.add(
			playlist("p1", {
				ftrackId: undefined,
				localStatus: "draft",
				ftrackSyncStatus: "not_synced",
			}),
		);
		await expect(switchAppMode("demo")).rejects.toBeInstanceOf(
			LocalWorkWouldBeLostError,
		);
		await verifyMode("real");
		expect(await db.playlists.count()).toBe(1);
	});

	it("protects attachment-only notes even when another playlist's same version was published", async () => {
		await db.playlists.bulkAdd([playlist("p1"), playlist("p2")]);
		await db.versions.bulkAdd([
			version("v1", "p1", { noteStatus: "published" }),
			version("v1", "p2"),
		]);
		await addAttachment("a1", "p2", "v1");
		await expect(switchAppMode("demo")).rejects.toBeInstanceOf(
			LocalWorkWouldBeLostError,
		);
		await verifyMode("real");
		expect(await db.attachments.count()).toBe(1);
		expect(await db.versions.count()).toBe(2);
	});

	it("allows switching when only cached published notes and empty Quick Notes exist", async () => {
		await db.playlists.bulkAdd([
			playlist("p1"),
			playlist("quick-notes-project", {
				ftrackId: undefined,
				localStatus: "draft",
				ftrackSyncStatus: "not_synced",
			}),
		]);
		await db.versions.add(
			version("v1", "p1", {
				noteStatus: "published",
				draftContent: "Already published",
			}),
		);
		await addAttachment("a1", "p1", "v1");
		const closeTabs = vi.fn();
		await switchAppMode("demo", { onBeforeReset: closeTabs });
		await verifyMode("demo");
		expect(await db.playlists.count()).toBe(0);
		expect(await db.versions.count()).toBe(0);
		expect(await db.attachments.count()).toBe(0);
		expect(closeTabs).toHaveBeenCalledOnce();
		expect(clearThumbnailCache).toHaveBeenCalledOnce();
	});

	it("allows leaving demo with disposable synthetic local work", async () => {
		useAppModeStore.getState().setMode("demo", { silent: true });
		await db.playlists.add(
			playlist("demo", { ftrackId: undefined, localStatus: "draft" }),
		);
		await db.versions.add(
			version("v1", "demo", {
				noteStatus: "draft",
				draftContent: "Demo draft",
			}),
		);
		await switchAppMode("real");
		await verifyMode("real");
		expect(await db.playlists.count()).toBe(0);
		expect(await db.versions.count()).toBe(0);
	});

	it("keeps the mode and rolls back table clears if cache reset fails", async () => {
		await db.playlists.add(playlist("p1"));
		await db.versions.add(version("v1", "p1", { noteStatus: "published" }));
		await addAttachment("a1", "p1", "v1");
		vi.spyOn(db.versions, "clear").mockRejectedValueOnce(
			new Error("Synthetic reset failure"),
		);
		await expect(switchAppMode("demo")).rejects.toThrow(
			"Synthetic reset failure",
		);
		await verifyMode("real");
		expect(await db.attachments.count()).toBe(1);
		expect(await db.versions.count()).toBe(1);
		expect(await db.playlists.count()).toBe(1);
	});
});
