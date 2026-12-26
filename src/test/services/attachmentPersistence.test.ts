import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, LocalWorkWouldBeLostError } from "@/store/db";
import { useAppModeStore } from "@/store/appModeStore";
import { switchAppMode } from "@/services/appMode/switchAppMode";
import { playlistStore } from "@/store/playlist";
import {
	readAttachmentBytes,
	restoreStoredAttachment,
} from "@/store/playlist/attachmentPersistence";

const now = "2026-01-01T00:00:00.000Z";
const pid = "fixture-playlist";
const vid = "fixture-version";
const attachment = (id: string, file: File | string) => ({
	id,
	name: id + ".png",
	type: "image/png",
	previewUrl: "blob:expired-document-preview",
	file,
});

describe("durable local attachment data", () => {
	beforeEach(async () => {
		await db.attachments.clear();
		await db.versions.clear();
		await db.playlists.clear();
		await db.playlists.add({
			id: pid,
			name: "Synthetic playlist",
			createdAt: now,
			updatedAt: now,
			localStatus: "draft",
			ftrackSyncStatus: "not_synced",
		});
		await db.versions.add({
			id: vid,
			playlistId: pid,
			name: "Synthetic version",
			version: 1,
			createdAt: now,
			updatedAt: now,
			labelId: "",
			noteStatus: "draft",
			lastModified: 0,
		});
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		await db.attachments.clear();
		await db.versions.clear();
		await db.playlists.clear();
	});

	it("round-trips clipboard/browser attachment bytes without duplicating binary in version metadata", async () => {
		const bytes = Uint8Array.from([1, 17, 255, 0]);
		const file = new File([bytes], "fixture.png", { type: "image/png" });
		await playlistStore.saveAttachments(vid, pid, [attachment("clip", file)]);
		const stored = await db.attachments.get("clip");
		expect(stored).toBeDefined();
		const restored = restoreStoredAttachment(stored!);
		expect(restored.file).toBeInstanceOf(File);
		expect(
			Array.from(
				new Uint8Array(await readAttachmentBytes(restored.file as File)),
			),
		).toEqual(Array.from(bytes));
		expect(restored.previewUrl).toBe("");
		expect(
			(await db.versions.get([pid, vid]))?.attachments?.[0].data,
		).toBeUndefined();
	});

	it("keeps Tauri file paths without reading the selected file", async () => {
		await playlistStore.saveAttachments(vid, pid, [
			attachment("path", "/synthetic/image.png"),
		]);
		const stored = await db.attachments.get("path");
		expect(stored?.data).toBeUndefined();
		expect(restoreStoredAttachment(stored!).file).toBe("/synthetic/image.png");
	});

	it("keeps previously stored bytes if a legacy empty placeholder fails validation", async () => {
		await playlistStore.saveAttachments(vid, pid, [
			attachment("clip", new File(["original"], "fixture.png")),
		]);
		await expect(
			playlistStore.saveAttachments(vid, pid, [
				attachment("clip", new File([], "fixture.png")),
			]),
		).rejects.toThrow("Attachment data is missing");
		const restored = restoreStoredAttachment(
			(await db.attachments.get("clip"))!,
		);
		expect(
			new TextDecoder().decode(
				await readAttachmentBytes(restored.file as File),
			),
		).toBe("original");
	});

	it("rolls back attachment replacement when updating version metadata fails", async () => {
		await playlistStore.saveAttachments(vid, pid, [
			attachment("first", new File(["original"], "fixture.png")),
		]);
		vi.spyOn(db.versions, "update").mockRejectedValueOnce(
			new Error("Synthetic write failure"),
		);
		await expect(
			playlistStore.saveAttachments(vid, pid, [
				attachment("second", new File(["replacement"], "fixture.png")),
			]),
		).rejects.toThrow("Synthetic write failure");
		expect(await db.attachments.get("first")).toBeDefined();
		expect(await db.attachments.get("second")).toBeUndefined();
		expect((await db.versions.get([pid, vid]))?.attachments?.[0].id).toBe(
			"first",
		);
	});

	it("reopens a v0.16.3-shaped IndexedDB profile and preserves Quick Notes and playlist drafts when demo switch is refused", async () => {
		useAppModeStore.getState().setMode("real", { silent: true });
		const quickId = "quick-notes-fixture-project";
		const syncedId = "server-backed-playlist";
		const fixtures = [
			{
				playlistId: quickId,
				versionId: "shared-version",
				content: "# Quick note\n**Keep** this",
				labelId: "quick-label",
				attachmentId: "quick-clip",
			},
			{
				playlistId: syncedId,
				versionId: "shared-version",
				content: "# Synced review\n*Keep* this",
				labelId: "synced-label",
				attachmentId: "synced-clip",
			},
			{
				playlistId: pid,
				versionId: vid,
				content: "# Local note\nKeep this",
				labelId: "local-label",
				attachmentId: "local-legacy-path",
			},
		];
		await db.playlists.bulkAdd([
			{
				id: quickId,
				name: "Quick Notes",
				localStatus: "draft",
				ftrackSyncStatus: "not_synced",
				createdAt: now,
				updatedAt: now,
			},
			{
				id: syncedId,
				ftrackId: "server-ref",
				name: "Synced playlist",
				localStatus: "synced",
				ftrackSyncStatus: "synced",
				createdAt: now,
				updatedAt: now,
			},
		]);
		for (const item of fixtures) {
			await db.versions.put({
				id: item.versionId,
				playlistId: item.playlistId,
				name: "Synthetic version",
				version: 1,
				createdAt: now,
				updatedAt: now,
				noteStatus: "draft",
				draftContent: item.content,
				labelId: item.labelId,
				lastModified: 0,
			});
			if (item.playlistId === pid) {
				// Old v0.16.3 records stored native paths and metadata only.
				await db.attachments.add({
					id: item.attachmentId,
					playlistId: item.playlistId,
					versionId: item.versionId,
					noteId: "",
					name: "legacy.png",
					type: "image/png",
					size: 4,
					createdAt: 0,
					previewUrl: "blob:expired",
					filePath: "/synthetic/legacy.png",
				});
			} else {
				await playlistStore.saveAttachments(item.versionId, item.playlistId, [
					attachment(
						item.attachmentId,
						new File([item.labelId], "synthetic.png"),
					),
				]);
			}
		}

		// Same v7 schema as the released application: close and reopen, not
		// merely inspect in-memory store entries.
		db.close();
		await db.open();
		const verifyProfile = async () => {
			expect(await db.playlists.count()).toBe(3);
			expect(await db.versions.count()).toBe(3);
			expect(await db.attachments.count()).toBe(3);
			for (const item of fixtures) {
				const row = await db.versions.get([item.playlistId, item.versionId]);
				expect(row?.draftContent).toBe(item.content);
				expect(row?.labelId).toBe(item.labelId);
				expect(row?.noteStatus).toBe("draft");
				const savedAttachment = (await db.attachments.get(item.attachmentId))!;
				expect(savedAttachment.playlistId).toBe(item.playlistId);
				expect(savedAttachment.versionId).toBe(item.versionId);
				const restored = restoreStoredAttachment(savedAttachment);
				if (item.playlistId === pid) {
					expect(restored.file).toBe("/synthetic/legacy.png");
				} else {
					expect(
						new TextDecoder().decode(
							await readAttachmentBytes(restored.file as File),
						),
					).toBe(item.labelId);
				}
			}
		};
		await verifyProfile();
		await expect(switchAppMode("demo")).rejects.toBeInstanceOf(
			LocalWorkWouldBeLostError,
		);
		expect(useAppModeStore.getState().appMode).toBe("real");
		await verifyProfile();

		// Synthetic stand-in for separately verified successful publication and
		// playlist sync. Once no protected live work remains, switching works.
		for (const item of fixtures) {
			await db.versions.update([item.playlistId, item.versionId], {
				noteStatus: "published",
			});
		}
		await db.playlists.update(pid, {
			ftrackId: "verified-local-sync",
			localStatus: "synced",
			ftrackSyncStatus: "synced",
		});
		await switchAppMode("demo");
		expect(useAppModeStore.getState().appMode).toBe("demo");
		expect(await db.playlists.count()).toBe(0);
		expect(await db.versions.count()).toBe(0);
		expect(await db.attachments.count()).toBe(0);
	});
});
