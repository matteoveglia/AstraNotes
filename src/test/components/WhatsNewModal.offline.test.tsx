import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WhatsNewModal } from "@/components/WhatsNewModal";
import type { GitHubRelease } from "@/services/githubService";

const getLatestRelease = vi.hoisted(() =>
	vi.fn<() => Promise<GitHubRelease>>(),
);
vi.mock("@/services/githubService", () => ({
	githubService: { getLatestRelease },
}));
vi.mock("@tauri-apps/api/app", () => ({
	getVersion: vi.fn().mockResolvedValue("0.16.3"),
}));

const release: GitHubRelease = {
	tag_name: "v0.16.3",
	name: "AstraNotes 0.16.3",
	body: "Synthetic release notes",
	published_at: "2025-10-04T00:00:00Z",
	html_url: "https://example.invalid/release",
	prerelease: false,
	draft: false,
};

describe("What's New offline dialog", () => {
	it("renders one recoverable failure, retries only on click, and can close after recovery", async () => {
		getLatestRelease.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		const user = userEvent.setup();
		const close = vi.fn();
		render(<WhatsNewModal autoShow onModalShouldClose={close} />);
		await screen.findByText("Failed to load release notes");
		expect(getLatestRelease).toHaveBeenCalledTimes(1);
		getLatestRelease.mockResolvedValueOnce(release);
		await user.click(screen.getByRole("button", { name: "Try Again" }));
		await screen.findByText("Synthetic release notes");
		expect(getLatestRelease).toHaveBeenCalledTimes(2);
		await user.click(screen.getByRole("button", { name: "Close" }));
		await waitFor(() =>
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
		);
		expect(close).toHaveBeenCalledTimes(1);
	});
});
