import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@ftrack/api";
import { AttachmentService } from "@/services/attachmentService";

const { httpFetch } = vi.hoisted(() => ({ httpFetch: vi.fn() }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: httpFetch }));

describe("legacy attachment upload failure", () => {
	afterEach(() => {
		httpFetch.mockReset();
		vi.restoreAllMocks();
	});

	it("does not create a component location or return success if all file uploads fail", async () => {
		const syntheticSecret = "synthetic-api-key-not-a-real-key";
		httpFetch
			.mockRejectedValueOnce(new Error("Synthetic failed URL: " + syntheticSecret))
			.mockResolvedValueOnce(new Response(null, { status: 500 }))
			.mockRejectedValueOnce(new Error("Synthetic signed URL: " + syntheticSecret));
		const create = vi.fn(async (_type: string, _options: unknown) => ({
			data: { id: "synthetic-component" },
		}));
		const session = {
			serverUrl: "https://example.invalid",
			apiUser: "synthetic",
			apiKey: syntheticSecret,
			create,
		} as unknown as Session;
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		const progress = vi.fn();
		const result = await AttachmentService.uploadWebUIStyleAttachment(
			session,
			{
				id: "fixture",
				name: "fixture.png",
				type: "image/png",
				previewUrl: "",
				file: new File(["fixture"], "fixture.png", { type: "image/png" }),
			},
			progress,
		);
		expect(httpFetch).toHaveBeenCalledTimes(3);
		expect(result.success).toBe(false);
		expect(result.componentId).toBeUndefined();
		expect(create.mock.calls.map(([type]) => type)).toEqual(["FileComponent"]);
		expect(progress).not.toHaveBeenCalledWith(100);
		for (const args of errors.mock.calls) {
			for (const arg of args) {
				expect(String(arg)).not.toContain(syntheticSecret);
			}
		}
	});
});
