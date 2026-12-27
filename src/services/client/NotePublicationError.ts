export class PartialNotePublicationError extends Error {
	constructor(
		public readonly noteId: string,
		detail: "attachments" | "label",
	) {
		super(
			`A note was created in ftrack (ID: ${noteId}), but its ${detail} could not be fully saved. Check the existing note in ftrack before retrying to avoid a duplicate.`,
		);
		this.name = "PartialNotePublicationError";
	}
}
