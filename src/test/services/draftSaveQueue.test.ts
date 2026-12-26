import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftSaveQueue } from "@/lib/draftSaveQueue";

describe("draft save queue", () => {
	const first = { playlistId: "A", versionId: "v1" };
	const second = { playlistId: "A", versionId: "v2" };
	const otherPlaylist = { playlistId: "B", versionId: "v1" };
	let queue: DraftSaveQueue;

	beforeEach(() => {
		vi.useFakeTimers();
		queue = new DraftSaveQueue();
	});
	afterEach(async () => {
		await queue.discardAll();
		vi.useRealTimers();
	});

	it("keeps independent version and playlist timers without keyup events", async () => {
		const writeFirst = vi.fn().mockResolvedValue(true);
		const writeSecond = vi.fn().mockResolvedValue(true);
		const writeOtherPlaylist = vi.fn().mockResolvedValue(true);
		queue.schedule(first, 150, writeFirst);
		await vi.advanceTimersByTimeAsync(50);
		queue.schedule(second, 150, writeSecond);
		queue.schedule(otherPlaylist, 150, writeOtherPlaylist);
		await vi.advanceTimersByTimeAsync(100);
		expect(writeFirst).toHaveBeenCalledTimes(1);
		expect(writeSecond).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(50);
		expect(writeSecond).toHaveBeenCalledTimes(1);
		expect(writeOtherPlaylist).toHaveBeenCalledTimes(1);
	});

	it("coalesces repeated edits to one target and serializes started writes", async () => {
		const old = vi.fn().mockResolvedValue(true);
		let finish!: (success: boolean) => void;
		const started = vi.fn(
			() =>
				new Promise<boolean>((resolve) => {
					finish = resolve;
				}),
		);
		const latest = vi.fn().mockResolvedValue(true);
		queue.schedule(first, 150, old);
		queue.schedule(first, 150, started);
		await vi.advanceTimersByTimeAsync(150);
		expect(old).not.toHaveBeenCalled();
		expect(started).toHaveBeenCalledTimes(1);
		queue.schedule(first, 150, latest);
		await vi.advanceTimersByTimeAsync(150);
		expect(latest).not.toHaveBeenCalled();
		finish(true);
		await expect(queue.flush(first)).resolves.toBe(true);
		expect(latest).toHaveBeenCalledTimes(1);
	});

	it("flushes pending writes by playlist and retains failures until retry", async () => {
		const failed = vi.fn().mockResolvedValue(false);
		const other = vi.fn().mockResolvedValue(true);
		queue.schedule(first, 150, failed);
		queue.schedule(otherPlaylist, 150, other);
		await expect(queue.flushPlaylist("A")).resolves.toBe(false);
		expect(failed).toHaveBeenCalledOnce();
		expect(other).not.toHaveBeenCalled();
		await expect(queue.flushAll()).resolves.toBe(false);
		expect(other).toHaveBeenCalledOnce();
		queue.schedule(first, 150, vi.fn().mockResolvedValue(true));
		await expect(queue.flushAll()).resolves.toBe(true);
	});

	it("cancels a queued draft and waits for a running write before clear", async () => {
		let finish!: (success: boolean) => void;
		queue.schedule(
			first,
			150,
			() =>
				new Promise<boolean>((resolve) => {
					finish = resolve;
				}),
		);
		await vi.advanceTimersByTimeAsync(150);
		const discarded = vi.fn().mockResolvedValue(true);
		queue.schedule(first, 150, discarded);
		let done = false;
		const waiting = queue.discard(first).then(() => {
			done = true;
		});
		await vi.advanceTimersByTimeAsync(150);
		expect(done).toBe(false);
		expect(discarded).not.toHaveBeenCalled();
		finish(true);
		await waiting;
		expect(done).toBe(true);
	});
});
