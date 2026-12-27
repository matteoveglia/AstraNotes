// @vitest-environment node
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { Session } from "@ftrack/api";

const require = createRequire(import.meta.url);

describe("ftrack SDK dependency compatibility", () => {
	it.each([
		["ESM", Session],
		["CommonJS", require("@ftrack/api").Session as typeof Session],
	] as const)("initializes a %s session with a v4 token without network access", async (_format, SessionType) => {
		const network = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
			throw new Error("Unexpected network request in synthetic SDK test");
		});
		const call = vi.spyOn(SessionType.prototype, "call").mockResolvedValue([
			{ version: "synthetic" },
			[],
		]);
		try {
			const session = new SessionType(
				"https://example.invalid",
				"synthetic-user",
				"synthetic-key",
				{ autoConnectEventHub: false },
			);
			await session.initializing;
			expect(session.initialized).toBe(true);
			expect(session.clientToken).toMatch(
				/^ftrack-javascript-api--[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
			);
			expect(network).not.toHaveBeenCalled();
		} finally {
			call.mockRestore();
			network.mockRestore();
		}
	});
});
