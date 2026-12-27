import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@ftrack/api";
import type { Attachment } from "@/components/NoteAttachments";
import { AttachmentService } from "@/services/attachmentService";
import { PartialNotePublicationError } from "@/services/client/NotePublicationError";
import { FtrackNoteService } from "@/services/ftrack/FtrackNoteService";

const fixtureAttachment = (id: string, bytes: string): Attachment => ({
	id,
	file: new File([bytes], id + ".png", { type: "image/png" }),
	name: id + ".png",
	type: "image/png",
	previewUrl: "",
});

function mockSession() {
	const query = vi.fn(async () => ({ data: [{ id: "synthetic-user" }] }));
	const create = vi.fn(async (_type: string, _options: unknown) => ({
		data: { id: "synthetic-note" },
	}));
	const session = { apiUser: "synthetic", query, create } as unknown as Session;
	const notes = new FtrackNoteService();
	vi.spyOn(notes, "getSession").mockResolvedValue(session);
	return { query, create, notes };
}

describe("data-safe note publishing", () => {
	afterEach(() => vi.restoreAllMocks());

	it("rejects a lost or zero-byte attachment before creating a remote note", async () => {
		const { create, notes } = mockSession();
		const upload = vi.spyOn(
			AttachmentService,
			"uploadAttachmentWithCreateComponent",
		);
		const result = await notes.publishNoteWithAttachmentsAPI(
			"version",
			"Text draft",
			[fixtureAttachment("empty", "")],
		);
		expect(result).toBeNull();
		expect(create).not.toHaveBeenCalled();
		expect(upload).not.toHaveBeenCalled();
	});

	it("does not create a note if any required attachment upload failed", async () => {
		const { create, notes } = mockSession();
		vi.spyOn(AttachmentService, "uploadAttachmentWithCreateComponent")
			.mockResolvedValueOnce({
				success: true,
				componentId: "synthetic-component",
			})
			.mockResolvedValueOnce({
				success: false,
				error: new Error("Synthetic upload failure"),
			});
		const result = await notes.publishNoteWithAttachmentsAPI(
			"version",
			"Text draft",
			[fixtureAttachment("first", "a"), fixtureAttachment("second", "b")],
		);
		expect(result).toBeNull();
		expect(create).not.toHaveBeenCalled();
	});

	it("reports partial publication when a note exists but any attachment could not be linked", async () => {
		const { create, notes } = mockSession();
		vi.spyOn(AttachmentService, "uploadAttachmentWithCreateComponent")
			.mockResolvedValueOnce({ success: true, componentId: "component-1" })
			.mockResolvedValueOnce({ success: true, componentId: "component-2" });
		create
			.mockResolvedValueOnce({ data: { id: "synthetic-note" } })
			.mockResolvedValueOnce({ data: { id: "link-1" } })
			.mockRejectedValueOnce(new Error("Synthetic link failure"));
		await expect(
			notes.publishNoteWithAttachmentsAPI("version", "Text draft", [
				fixtureAttachment("first", "a"),
				fixtureAttachment("second", "b"),
			]),
		).rejects.toMatchObject({
			name: "PartialNotePublicationError",
			noteId: "synthetic-note",
			message: expect.stringContaining("before retrying"),
		});
		expect(create.mock.calls.filter(([type]) => type === "Note")).toHaveLength(
			1,
		);
	});

	it("keeps the successful path for complete attachment and label publication", async () => {
		const { create, notes } = mockSession();
		vi.spyOn(
			AttachmentService,
			"uploadAttachmentWithCreateComponent",
		).mockResolvedValueOnce({ success: true, componentId: "component-1" });
		await expect(
			notes.publishNoteWithAttachmentsAPI(
				"version",
				"Text draft",
				[fixtureAttachment("first", "a")],
				"label",
			),
		).resolves.toBe("synthetic-note");
		expect(create.mock.calls.map(([type]) => type)).toEqual([
			"Note",
			"NoteComponent",
			"NoteLabelLink",
		]);
	});

	it("reports partial publication when a requested label cannot be linked", async () => {
		const { create, notes } = mockSession();
		create
			.mockResolvedValueOnce({ data: { id: "synthetic-note" } })
			.mockRejectedValueOnce(new Error("Synthetic label failure"));
		await expect(
			notes.publishNote("version", "Text draft", "label"),
		).rejects.toBeInstanceOf(PartialNotePublicationError);
	});

	it("a retry after a pre-note upload failure creates one note on the exact version with the original Markdown, label and attachment", async () => {
		const { create, notes } = mockSession();
		const upload = vi
			.spyOn(AttachmentService, "uploadAttachmentWithCreateComponent")
			.mockResolvedValueOnce({
				success: false,
				error: new Error("Synthetic first failure"),
			})
			.mockResolvedValueOnce({
				success: true,
				componentId: "synthetic-component",
			});
		const content = "# Keep this\n**Markdown**";
		const attachments = [fixtureAttachment("exact-attachment", "contents")];
		await expect(
			notes.publishNoteWithAttachmentsAPI(
				"exact-version",
				content,
				attachments,
				"exact-label",
			),
		).resolves.toBeNull();
		expect(create).not.toHaveBeenCalled();
		await expect(
			notes.publishNoteWithAttachmentsAPI(
				"exact-version",
				content,
				attachments,
				"exact-label",
			),
		).resolves.toBe("synthetic-note");
		expect(upload).toHaveBeenCalledTimes(2);
		expect(create.mock.calls.filter(([type]) => type === "Note")).toEqual([
			[
				"Note",
				expect.objectContaining({
					parent_id: "exact-version",
					parent_type: "AssetVersion",
					content: "# Keep this\n\n**Markdown**",
					user_id: "synthetic-user",
				}),
			],
		]);
		expect(create).toHaveBeenCalledWith("NoteComponent", {
			note_id: "synthetic-note",
			component_id: "synthetic-component",
		});
		expect(create).toHaveBeenCalledWith("NoteLabelLink", {
			note_id: "synthetic-note",
			label_id: "exact-label",
		});
	});
});
