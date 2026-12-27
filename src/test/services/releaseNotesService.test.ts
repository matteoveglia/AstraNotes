import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GitHubRelease } from "@/services/githubService";

const getLatestRelease = vi.hoisted(() =>
	vi.fn<() => Promise<GitHubRelease>>(),
);
vi.mock("@/services/githubService", () => ({
	githubService: { getLatestRelease },
}));

const release: GitHubRelease = {
	tag_name: "v0.16.3",
	name: "AstraNotes 0.16.3",
	body: "Offline fixture",
	published_at: "2025-10-04T00:00:00Z",
	html_url: "https://example.invalid/release",
	prerelease: false,
	draft: false,
};

function suspend(read: () => GitHubRelease): Promise<void> {
	try {
		read();
	} catch (error) {
		expect(error).toBeInstanceOf(Promise);
		return error as Promise<void>;
	}
	throw new Error("Expected a suspended read");
}

describe("release notes offline handling", () => {
	beforeEach(() => {
		vi.resetModules();
		getLatestRelease.mockReset();
	});

	it("settles once and does not refetch on repeated Suspense retries after failure", async () => {
		const offline = new TypeError("Failed to fetch");
		getLatestRelease.mockRejectedValueOnce(offline);
		const { fetchReleaseDataSuspense, refreshReleaseData } =
			await import("@/services/releaseNotesService");
		const pending = suspend(fetchReleaseDataSuspense);
		expect(suspend(fetchReleaseDataSuspense)).toBe(pending);
		await expect(pending).resolves.toBeUndefined();
		for (let i = 0; i < 3; i++) {
			expect(fetchReleaseDataSuspense).toThrow(offline);
		}
		expect(getLatestRelease).toHaveBeenCalledTimes(1);
		getLatestRelease.mockResolvedValueOnce(release);
		refreshReleaseData();
		await suspend(fetchReleaseDataSuspense);
		expect(fetchReleaseDataSuspense()).toEqual(release);
		expect(getLatestRelease).toHaveBeenCalledTimes(2);
	});

	it("returns the prior successful release when a refresh fails offline", async () => {
		getLatestRelease.mockResolvedValueOnce(release);
		const { fetchReleaseDataSuspense, refreshReleaseData, isCacheFresh } =
			await import("@/services/releaseNotesService");
		await suspend(fetchReleaseDataSuspense);
		expect(fetchReleaseDataSuspense()).toEqual(release);
		refreshReleaseData();
		getLatestRelease.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await suspend(fetchReleaseDataSuspense);
		expect(fetchReleaseDataSuspense()).toEqual(release);
		expect(fetchReleaseDataSuspense()).toEqual(release);
		expect(getLatestRelease).toHaveBeenCalledTimes(2);
		expect(isCacheFresh()).toBe(false);
	});

	it("ignores a superseded request settling after a retry", async () => {
		let rejectOld!: (reason: Error) => void;
		getLatestRelease.mockImplementationOnce(
			() =>
				new Promise((_resolve, reject) => {
					rejectOld = reject;
				}),
		);
		const { fetchReleaseDataSuspense, refreshReleaseData } =
			await import("@/services/releaseNotesService");
		const old = suspend(fetchReleaseDataSuspense);
		refreshReleaseData();
		getLatestRelease.mockResolvedValueOnce(release);
		await suspend(fetchReleaseDataSuspense);
		rejectOld(new Error("obsolete request"));
		await old;
		expect(fetchReleaseDataSuspense()).toEqual(release);
	});
});
