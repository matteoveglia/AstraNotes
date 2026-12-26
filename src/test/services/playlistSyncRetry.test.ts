import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/store/db";
import {
	PlaylistRepository,
	PlaylistCache,
	PlaylistSync,
} from "@/store/playlist";
import type { PlaylistServiceContract } from "@/services/client/types";

const pid = "synthetic-playlist";
const now = "2026-01-01T00:00:00.000Z";

describe("resume ftrack playlist sync without duplicates", () => {
	const repository = new PlaylistRepository();
	const cache = new PlaylistCache();
	const service = {
		getPlaylists: vi.fn(async () => []),
		getLists: vi.fn(async () => []),
		createReviewSession: vi.fn(async () => ({
			id: "remote-playlist",
			name: "Review",
			type: "reviewsession",
			success: true,
		})),
		addVersionsToPlaylist: vi.fn(),
		getPlaylistVersions: vi.fn(),
	};
	const sync = new PlaylistSync(
		repository,
		cache,
		service as unknown as PlaylistServiceContract,
	);
	beforeEach(async () => {
		vi.clearAllMocks();
		await db.playlists.clear();
		await db.versions.clear();
		await db.attachments.clear();
		await db.playlists.add({
			id: pid,
			name: "Review",
			type: "reviewsession",
			localStatus: "draft",
			ftrackSyncStatus: "not_synced",
			projectId: "project",
			createdAt: now,
			updatedAt: now,
		});
		for (const id of ["v1", "v2"]) {
			await db.versions.add({
				id,
				playlistId: pid,
				name: id,
				version: 1,
				createdAt: now,
				updatedAt: now,
				labelId: "keep-label",
				draftContent: "# Keep local note " + id,
				noteStatus: "draft",
				lastModified: 0,
			});
		}
	});
	afterEach(async () => {
		await db.playlists.clear();
		await db.versions.clear();
		await db.attachments.clear();
		cache.destroy();
		sync.destroy();
	});

	it("remembers the created remote ID after partial upload and retries only missing versions", async () => {
		service.addVersionsToPlaylist.mockResolvedValueOnce({
			playlistId: "remote-playlist",
			syncedVersionIds: ["v1"],
			failedVersionIds: ["v2"],
			success: false,
		});
		await expect(sync.syncPlaylist(pid)).rejects.toThrow(
			"Failed to sync versions",
		);
		expect((await db.playlists.get(pid))?.ftrackId).toBe("remote-playlist");
		expect((await db.playlists.get(pid))?.localStatus).toBe("draft");
		expect((await db.playlists.get(pid))?.ftrackSyncStatus).toBe("failed");

		service.getPlaylistVersions.mockResolvedValueOnce([{ id: "v1" }]);
		service.addVersionsToPlaylist.mockResolvedValueOnce({
			playlistId: "remote-playlist",
			syncedVersionIds: ["v2"],
			failedVersionIds: [],
			success: true,
		});
		await sync.syncPlaylist(pid);
		expect(service.createReviewSession).toHaveBeenCalledTimes(1);
		expect(service.addVersionsToPlaylist.mock.calls).toEqual([
			["remote-playlist", ["v1", "v2"], "reviewsession"],
			["remote-playlist", ["v2"], "reviewsession"],
		]);
		expect((await db.playlists.get(pid))?.ftrackSyncStatus).toBe("synced");
		expect((await db.versions.get([pid, "v2"]))?.draftContent).toBe(
			"# Keep local note v2",
		);
		expect((await db.versions.get([pid, "v2"]))?.labelId).toBe("keep-label");
	});
});
