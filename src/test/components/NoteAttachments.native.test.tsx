import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NoteAttachments, type Attachment } from "@/components/NoteAttachments";

const mocks = vi.hoisted(() => ({
	open: vi.fn(),
	stat: vi.fn(),
	readFile: vi.fn(),
	showError: vi.fn(),
	showWarning: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: mocks.open }));
vi.mock("@tauri-apps/plugin-fs", () => ({
	stat: mocks.stat,
	readFile: mocks.readFile,
}));
vi.mock("@/components/ui/toast", () => ({
	useToast: () => ({
		showError: mocks.showError,
		showWarning: mocks.showWarning,
	}),
}));

describe("native attachment selection", () => {
	const limit = 15 * 1024 * 1024;
	const originalCreate = Object.getOwnPropertyDescriptor(
		URL,
		"createObjectURL",
	);

	beforeEach(() => {
		vi.resetAllMocks();
		window.__TAURI__ = {};
		Object.defineProperty(URL, "createObjectURL", {
			configurable: true,
			value: vi.fn(() => "blob:synthetic-preview"),
		});
	});

	afterEach(() => {
		delete window.__TAURI__;
		if (originalCreate) {
			Object.defineProperty(URL, "createObjectURL", originalCreate);
		} else {
			Reflect.deleteProperty(URL, "createObjectURL");
		}
	});

	function select(onAddAttachments: Mock<(attachments: Attachment[]) => void>) {
		render(
			<NoteAttachments
				attachments={[]}
				onAddAttachments={onAddAttachments}
				onRemoveAttachment={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Attachments" }));
		fireEvent.click(screen.getByRole("button", { name: "Add Attachment" }));
	}

	it("adds only validated, readable paths and never reads an oversized file", async () => {
		mocks.open.mockResolvedValue([
			"/tmp/large.png",
			"/tmp/missing.png",
			"C:\\demo\\valid.png",
		]);
		mocks.stat.mockImplementation(async (path: string) => {
			if (path.includes("large"))
				return { isFile: true, size: limit + 1 };
			if (path.includes("missing"))
				throw new Error("synthetic missing file");
			return { isFile: true, size: 3 };
		});
		mocks.readFile.mockResolvedValue(new Uint8Array([1, 2, 3]));
		const onAdd = vi.fn<(attachments: Attachment[]) => void>();
		select(onAdd);

		await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
		expect(onAdd).toHaveBeenCalledWith([
			expect.objectContaining({
				file: "C:\\demo\\valid.png",
				name: "valid.png",
				size: 3,
				previewUrl: "blob:synthetic-preview",
			}),
		]);
		expect(mocks.readFile).toHaveBeenCalledTimes(1);
		expect(mocks.readFile).toHaveBeenCalledWith("C:\\demo\\valid.png");
		expect(mocks.showError).toHaveBeenCalledTimes(2);
	});

	it("does not add a file before validation or if its actual bytes exceed the limit", async () => {
		mocks.open.mockResolvedValue("/tmp/growing.png");
		mocks.stat.mockResolvedValue({ isFile: true, size: 3 });
		let finishRead!: (value: Uint8Array) => void;
		mocks.readFile.mockImplementation(
			() =>
				new Promise<Uint8Array>((resolve) => {
					finishRead = resolve;
				}),
		);
		const onAdd = vi.fn<(attachments: Attachment[]) => void>();
		select(onAdd);
		await waitFor(() => expect(mocks.readFile).toHaveBeenCalledTimes(1));
		expect(onAdd).not.toHaveBeenCalled();

		finishRead(new Uint8Array(limit + 1));
		await waitFor(() => expect(mocks.showError).toHaveBeenCalledTimes(1));
		expect(onAdd).not.toHaveBeenCalled();
	});
});
