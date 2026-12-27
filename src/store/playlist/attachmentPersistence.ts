import type { NoteAttachment } from "@/store/db";
import type { Attachment } from "@/components/NoteAttachments";

/** IndexedDB can clone plain ArrayBuffer bytes across browsers and WebViews. */
export async function readAttachmentBytes(file: Blob): Promise<ArrayBuffer> {
	if (file.size === 0) {
		throw new Error("Attachment data is missing; reattach the original file.");
	}
	if (typeof file.arrayBuffer === "function") {
		return file.arrayBuffer();
	}
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			if (reader.result instanceof ArrayBuffer) {
				resolve(reader.result);
			} else {
				reject(new Error("Could not read attachment bytes."));
			}
		};
		reader.onerror = () =>
			reject(reader.error || new Error("Could not read attachment."));
		reader.onabort = () => reject(new Error("Attachment read was cancelled."));
		reader.readAsArrayBuffer(file);
	});
}

/** Recreate a File from stored bytes, keeping Tauri paths intact. */
export function restoreStoredAttachment(record: NoteAttachment): Attachment {
	const data = record.data;
	const file = record.filePath
		? record.filePath
		: new File(
				data instanceof Blob ||
					Object.prototype.toString.call(data) === "[object ArrayBuffer]"
					? [data as Blob | ArrayBuffer]
					: [],
				record.name,
				{ type: record.type },
			);

	return {
		id: record.id,
		file,
		name: record.name,
		type: record.type,
		size: record.size,
		// Object URLs are document-scoped; never reuse stale URLs after reload.
		previewUrl: "",
	};
}
