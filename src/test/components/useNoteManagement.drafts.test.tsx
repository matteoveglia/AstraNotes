import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Playlist } from "@/types";
import { useNoteManagement } from "@/features/notes/hooks/useNoteManagement";
import { draftSaveQueue } from "@/lib/draftSaveQueue";

const store = vi.hoisted(() => ({
	saveDraft: vi.fn().mockResolvedValue(undefined),
	saveNoteStatus: vi.fn().mockResolvedValue(undefined),
	saveAttachments: vi.fn().mockResolvedValue(undefined),
	clearAttachments: vi.fn().mockResolvedValue(undefined),
}));
const toast = vi.hoisted(() => ({ showError: vi.fn() }));
vi.mock("@/store/playlist", () => ({ playlistStore: store }));
vi.mock("@/store/db", () => ({
	db: {
		versions: {
			where: () => ({ equals: () => ({ toArray: async () => [] }) }),
		},
		attachments: {
			where: () => ({ equals: () => ({ toArray: async () => [] }) }),
		},
	},
}));
vi.mock("@/services/client", () => ({ noteClient: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("@/utils/network", () => ({ useApiWithNotifications: vi.fn() }));
vi.mock("@/utils/errorHandling", () => ({ useErrorHandler: vi.fn() }));

const playlist = (id: string): Playlist => ({
	id,
	name: id,
	title: id,
	versions: [],
	notes: [],
	createdAt: "",
	updatedAt: "",
});

const playlists = {
	p: playlist("p"),
	old: playlist("old"),
	new: playlist("new"),
};

describe("note draft scheduling across editors", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.clearAllMocks();
	});
	afterEach(async () => {
		await draftSaveQueue.discardAll();
		vi.useRealTimers();
	});

	it("persists two rapid input/paste edits without requiring a keyboard event", async () => {
		const { result } = renderHook(() => useNoteManagement(playlists.p));
		await act(async () => {});
		await act(async () => {
			await result.current.saveNoteDraft("v1", "first", "L1");
			await result.current.saveNoteDraft("v2", "second", "L2");
			await vi.advanceTimersByTimeAsync(400);
		});
		expect(store.saveDraft).toHaveBeenCalledWith("p", "v1", "first", "L1");
		expect(store.saveDraft).toHaveBeenCalledWith("p", "v2", "second", "L2");
		expect(store.saveNoteStatus).toHaveBeenCalledWith(
			"v1",
			"p",
			"draft",
			"first",
			"L1",
		);
		expect(store.saveNoteStatus).toHaveBeenCalledWith(
			"v2",
			"p",
			"draft",
			"second",
			"L2",
		);
		expect(store.saveAttachments).toHaveBeenCalledWith("v1", "p", []);
		expect(store.saveAttachments).toHaveBeenCalledWith("v2", "p", []);
	});

	it("flushes the old playlist and exact version on navigation, and flushes pending edits on unmount", async () => {
		const { result, rerender, unmount } = renderHook(
			({ id }) =>
				useNoteManagement(id === "old" ? playlists.old : playlists.new),
			{ initialProps: { id: "old" } },
		);
		await act(async () => {});
		await act(async () => {
			await result.current.saveNoteDraft("same", "old draft", "L1");
		});
		rerender({ id: "new" });
		await act(async () => {
			await result.current.saveNoteDraft("same", "new draft", "L2");
		});
		unmount();
		await expect(draftSaveQueue.flushAll()).resolves.toBe(true);
		expect(store.saveDraft).toHaveBeenCalledWith(
			"old",
			"same",
			"old draft",
			"L1",
		);
		expect(store.saveDraft).toHaveBeenCalledWith(
			"new",
			"same",
			"new draft",
			"L2",
		);
	});

	it("flushes a pasted edit on focusout before its timer and prevents a queued edit from resurrecting a cleared note", async () => {
		const { result } = renderHook(() => useNoteManagement(playlists.p));
		await act(async () => {});
		await act(async () => {
			await result.current.saveNoteDraft("v1", "pasted draft", "L1");
			document.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
			await draftSaveQueue.flushAll();
		});
		expect(store.saveDraft).toHaveBeenCalledWith(
			"p",
			"v1",
			"pasted draft",
			"L1",
		);
		await act(async () => {
			await result.current.saveNoteDraft("v2", "obsolete draft", "L2");
			await result.current.clearNoteDraft("v2");
			await vi.advanceTimersByTimeAsync(400);
		});
		expect(store.saveDraft).not.toHaveBeenCalledWith(
			"p",
			"v2",
			"obsolete draft",
			"L2",
		);
		expect(store.saveDraft).toHaveBeenCalledWith("p", "v2", "", "");
	});
});
