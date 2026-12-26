import { beforeEach, describe, expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => {
	type Deferred = {
		promise: Promise<void>;
		resolve: () => void;
		reject: (reason: Error) => void;
	};
	const sessions: MockSession[] = [];
	class MockSession {
		apiUser: string;
		serverUrl: string;
		initializing: Promise<void>;
		deferred: Deferred;
		query = vi.fn(async () => ({ data: [{ id: "user:" + this.apiUser }] }));
		create = vi.fn(async (_entity: string, _data: unknown) => ({
			data: { id: "synthetic-note" },
		}));
		constructor(serverUrl: string, apiUser: string) {
			this.serverUrl = serverUrl;
			this.apiUser = apiUser;
			let resolve!: Deferred["resolve"];
			let reject!: Deferred["reject"];
			this.initializing = new Promise<void>((accept, decline) => {
				resolve = accept;
				reject = decline;
			});
			this.deferred = { promise: this.initializing, resolve, reject };
			sessions.push(this);
		}
	}
	return { sessions, MockSession };
});

vi.mock("@ftrack/api", () => ({ Session: fixtures.MockSession }));
vi.mock("@/utils/errorHandling", () => ({ safeConsoleError: vi.fn() }));
vi.mock("@/services/attachmentService", () => ({ AttachmentService: {} }));

import { BaseFtrackClient } from "@/services/ftrack/BaseFtrackClient";
import { FtrackNoteService } from "@/services/ftrack/FtrackNoteService";
import { FtrackPlaylistService } from "@/services/ftrack/FtrackPlaylistService";

const settings = (apiUser: string) => ({
	serverUrl: "https://" + apiUser + ".example.test",
	apiUser,
	apiKey: "synthetic-no-real-key",
});

describe("ftrack credential/session isolation", () => {
	const client = new BaseFtrackClient();

	beforeEach(() => {
		client.updateSettings(settings("first"));
		fixtures.sessions.length = 0;
	});

	it("does not reinstall an old session that finishes initialising after new credentials", async () => {
		const pendingOld = client.getSession();
		const oldRejected = expect(pendingOld).rejects.toThrow(
			"Failed to initialise",
		);
		const old = fixtures.sessions[0];
		client.updateSettings(settings("second"));
		const pendingNew = client.getSession();
		const current = fixtures.sessions[1];
		current.deferred.resolve();
		await expect(pendingNew).resolves.toBe(current);
		old.deferred.resolve();
		await oldRejected;
		await expect(client.getSession()).resolves.toBe(current);
		expect(fixtures.sessions).toHaveLength(2);
	});

	it("an old failed handshake cannot reset a newer successful session", async () => {
		const pendingOld = client.getSession();
		const oldRejected = expect(pendingOld).rejects.toThrow(
			"Failed to initialise",
		);
		const old = fixtures.sessions[0];
		client.updateSettings(settings("second"));
		const pendingNew = client.getSession();
		const current = fixtures.sessions[1];
		current.deferred.resolve();
		await expect(pendingNew).resolves.toBe(current);
		old.deferred.reject(new Error("Synthetic old handshake failure"));
		await oldRejected;
		await expect(client.getSession()).resolves.toBe(current);
		expect(fixtures.sessions).toHaveLength(2);
	});

	it("notes use the current session's user identity and cannot reuse an earlier user's ID", async () => {
		const notes = new FtrackNoteService();
		const first = notes.publishNote("version", "Synthetic note");
		fixtures.sessions[0].deferred.resolve();
		await first;
		expect(fixtures.sessions[0].create).toHaveBeenCalledWith(
			"Note",
			expect.objectContaining({ user_id: "user:first" }),
		);

		client.updateSettings(settings("second"));
		const second = notes.publishNote("version", "Synthetic note");
		fixtures.sessions[1].deferred.resolve();
		await second;
		expect(fixtures.sessions[1].query).toHaveBeenCalledWith(
			'select id from User where username is "second"',
		);
		expect(fixtures.sessions[1].create).toHaveBeenCalledWith(
			"Note",
			expect.objectContaining({ user_id: "user:second" }),
		);
	});

	it("playlist creation uses the current session's user identity", async () => {
		const playlists = new FtrackPlaylistService();
		const request = {
			name: "Synthetic review",
			projectId: "project",
			type: "reviewsession" as const,
		};
		const first = playlists.createReviewSession(request);
		fixtures.sessions[0].deferred.resolve();
		expect((await first).id).toBe("synthetic-note");
		expect(fixtures.sessions[0].create).toHaveBeenCalledWith(
			"ReviewSession",
			expect.objectContaining({ created_by_id: "user:first" }),
		);

		client.updateSettings(settings("second"));
		const second = playlists.createReviewSession(request);
		fixtures.sessions[1].deferred.resolve();
		await second;
		expect(fixtures.sessions[1].query).toHaveBeenCalledWith(
			'select id from User where username is "second"',
		);
		expect(fixtures.sessions[1].create).toHaveBeenCalledWith(
			"ReviewSession",
			expect.objectContaining({ created_by_id: "user:second" }),
		);
	});

	it("returns the ftrack SDK data envelope ID for lists and rejects a missing ID", async () => {
		const playlists = new FtrackPlaylistService();
		const request = {
			name: "Synthetic list",
			projectId: "project",
			type: "list" as const,
		};
		const first = playlists.createList(request);
		fixtures.sessions[0].deferred.resolve();
		expect((await first).id).toBe("synthetic-note");
		fixtures.sessions[0].create.mockResolvedValueOnce({ data: { id: "" } });
		await expect(playlists.createList(request)).rejects.toThrow(
			"did not return an ID",
		);
	});
});
