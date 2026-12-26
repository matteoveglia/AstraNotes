/** Serialize debounced draft writes by their compound playlist/version target. */
interface DraftTarget {
	playlistId: string;
	versionId: string;
}

type SaveDraft = () => Promise<boolean>;
type PendingSave = {
	target: DraftTarget;
	timer: ReturnType<typeof setTimeout>;
	save: SaveDraft;
};
type RunningSave = { target: DraftTarget; result: Promise<boolean> };

const targetKey = ({ playlistId, versionId }: DraftTarget) =>
	JSON.stringify([playlistId, versionId]);

export class DraftSaveQueue {
	private pending = new Map<string, PendingSave>();
	private running = new Map<string, RunningSave>();
	private failed = new Map<string, DraftTarget>();

	schedule(target: DraftTarget, delay: number, save: SaveDraft): void {
		const key = targetKey(target);
		const previous = this.pending.get(key);
		if (previous) clearTimeout(previous.timer);
		this.pending.set(key, {
			target,
			timer: setTimeout(() => void this.flushKey(key), delay),
			save,
		});
	}

	private flushKey(key: string): Promise<boolean> {
		const pending = this.pending.get(key);
		const previous = this.running.get(key);
		if (!pending)
			return previous?.result ?? Promise.resolve(!this.failed.has(key));
		clearTimeout(pending.timer);
		this.pending.delete(key);
		// A later edit must finish after an earlier write for the same target.
		const result = (previous?.result ?? Promise.resolve(true)).then(
			async () => {
				try {
					const success = await pending.save();
					if (success) this.failed.delete(key);
					else this.failed.set(key, pending.target);
					return success;
				} catch {
					this.failed.set(key, pending.target);
					return false;
				}
			},
		);
		this.running.set(key, { target: pending.target, result });
		void result.then(() => {
			if (this.running.get(key)?.result === result) this.running.delete(key);
		});
		return result;
	}

	private matchingKeys(matches: (target: DraftTarget) => boolean): string[] {
		const keys = new Set<string>();
		for (const [key, value] of this.pending)
			if (matches(value.target)) keys.add(key);
		for (const [key, value] of this.running)
			if (matches(value.target)) keys.add(key);
		for (const [key, target] of this.failed) if (matches(target)) keys.add(key);
		return [...keys];
	}

	flush(target: DraftTarget): Promise<boolean> {
		return this.flushKey(targetKey(target));
	}

	private async flushMatching(
		matches: (target: DraftTarget) => boolean,
	): Promise<boolean> {
		// A write may have been queued while awaiting a previous one.
		while (
			[...this.pending.values(), ...this.running.values()].some(({ target }) =>
				matches(target),
			)
		) {
			await Promise.all(
				this.matchingKeys(matches).map((key) => this.flushKey(key)),
			);
		}
		return ![...this.failed.values()].some(matches);
	}

	flushPlaylist(playlistId: string): Promise<boolean> {
		return this.flushMatching((target) => target.playlistId === playlistId);
	}

	flushAll(): Promise<boolean> {
		return this.flushMatching(() => true);
	}

	/** Cancel unsent edits and wait for already-started writes before a deliberate clear. */
	private async discardMatching(
		matches: (target: DraftTarget) => boolean,
	): Promise<void> {
		const keys = this.matchingKeys(matches);
		for (const key of keys) {
			const pending = this.pending.get(key);
			if (pending) clearTimeout(pending.timer);
			this.pending.delete(key);
		}
		await Promise.all(keys.map((key) => this.running.get(key)?.result));
		for (const key of keys) this.failed.delete(key);
	}

	discard(target: DraftTarget): Promise<void> {
		return this.discardMatching(
			(candidate) => targetKey(candidate) === targetKey(target),
		);
	}

	discardPlaylist(playlistId: string): Promise<void> {
		return this.discardMatching((target) => target.playlistId === playlistId);
	}

	discardAll(): Promise<void> {
		return this.discardMatching(() => true);
	}
}

// One queue survives a playlist component unmount/remount during navigation.
export const draftSaveQueue = new DraftSaveQueue();
