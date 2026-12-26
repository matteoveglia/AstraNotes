import type React from "react";
import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Paperclip, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { open } from "@tauri-apps/plugin-dialog";
import { useToast } from "@/components/ui/toast";
import { motion } from "motion/react";
import * as fs from "@tauri-apps/plugin-fs";

// TypeScript declaration for Tauri
declare global {
	interface Window {
		__TAURI__?: any;
	}
}

// Add these constants at the top of the file
const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB absolute maximum
const WARNING_FILE_SIZE = 5 * 1024 * 1024; // 5MB warning threshold

export interface Attachment {
	id: string;
	file: File | string; // Can be a browser File or a Tauri file path string
	name: string;
	type: string;
	previewUrl: string;
	size?: number; // Add size property for proper tracking
}

interface NoteAttachmentsProps {
	attachments: Attachment[];
	onAddAttachments: (newAttachments: Attachment[]) => void;
	onRemoveAttachment: (id: string) => void;
	disabled?: boolean;
}

export const NoteAttachments: React.FC<NoteAttachmentsProps> = ({
	attachments,
	onAddAttachments,
	onRemoveAttachment,
	disabled = false,
}) => {
	const [_isDragging, setIsDragging] = useState(false);
	const [showAttachments, setShowAttachments] = useState(false);
	const [shouldOpenUpward, setShouldOpenUpward] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const dropdownRef = useRef<HTMLDivElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const toast = useToast();

	// Check if panel should open upward to avoid overflow
	useEffect(() => {
		if (showAttachments && buttonRef.current) {
			const checkPosition = () => {
				const rect = buttonRef.current!.getBoundingClientRect();
				const viewportHeight = window.innerHeight;
				const spaceBelow = viewportHeight - rect.bottom;
				const panelHeight = 300; // Approximate panel height with padding

				// Only open upward if there's insufficient space below AND sufficient space above
				const shouldOpen = spaceBelow < panelHeight && rect.top > panelHeight;
				setShouldOpenUpward(shouldOpen);
			};

			// Use requestAnimationFrame to ensure layout is complete
			requestAnimationFrame(checkPosition);
		}
	}, [showAttachments]);

	// Add click outside listener
	useEffect(() => {
		function handleClickOutside(event: MouseEvent) {
			// Only close dropdown if it's open and click was outside dropdown and button
			if (
				showAttachments &&
				dropdownRef.current &&
				buttonRef.current &&
				!dropdownRef.current.contains(event.target as Node) &&
				!buttonRef.current.contains(event.target as Node)
			) {
				setShowAttachments(false);
			}
		}

		// Add global event listeners
		document.addEventListener("mousedown", handleClickOutside);

		// Cleanup on unmount
		return () => {
			document.removeEventListener("mousedown", handleClickOutside);
		};
	}, [showAttachments]);

	// Helper function to determine mime type from file name
	const getFileTypeFromName = (fileName: string): string => {
		const extension = fileName.split(".").pop()?.toLowerCase() || "";
		const imageTypes: Record<string, string> = {
			jpg: "image/jpeg",
			jpeg: "image/jpeg",
			png: "image/png",
			gif: "image/gif",
			webp: "image/webp",
		};
		return imageTypes[extension] || "image/*";
	};

	// Check if we're in a Tauri environment
	const isTauri =
		typeof window !== "undefined" &&
		"window" in globalThis &&
		window.__TAURI__ !== undefined;

	// Handle file selection from the file picker
	const handleFileSelection = async (files: FileList | null) => {
		if (!files || files.length === 0) return;

		const newAttachments: Attachment[] = [];
		const oversizedFiles: string[] = [];
		const largeFiles: string[] = [];

		for (let i = 0; i < files.length; i++) {
			const file = files[i];
			const fileSize = file.size;

			// Check if file exceeds maximum size
			if (fileSize > MAX_FILE_SIZE) {
				oversizedFiles.push(
					`${file.name} (${(fileSize / (1024 * 1024)).toFixed(2)} MB)`,
				);
				continue;
			}

			// Track large files for warning
			if (fileSize > WARNING_FILE_SIZE) {
				largeFiles.push(
					`${file.name} (${(fileSize / (1024 * 1024)).toFixed(2)} MB)`,
				);
			}

			if (file.type.startsWith("image/")) {
				const id = `attachment-${Date.now()}-${i}`;
				const previewUrl = URL.createObjectURL(file);

				newAttachments.push({
					id,
					file,
					name: file.name,
					type: file.type,
					previewUrl,
					size: fileSize,
				});
			}
		}

		// Show warnings if any files were too large
		if (oversizedFiles.length > 0) {
			toast.showError(
				`The following files exceed the 15MB limit: ${oversizedFiles.join(", ")}`,
			);
		}

		// Show warnings for large files that were accepted but may cause performance issues
		if (largeFiles.length > 0) {
			toast.showWarning(
				`The following files are large and may cause performance issues: ${largeFiles.join(", ")}`,
			);
		}

		if (newAttachments.length > 0) {
			onAddAttachments(newAttachments);
		}
	};

	// Handle click on the attachment button
	const handleAttachmentClick = async () => {
		if (!isTauri) {
			// In browser, use the standard file input
			fileInputRef.current?.click();
			return;
		}

		try {
			// Open file dialog using Tauri plugin
			const selected = await open({
				multiple: true,
				filters: [
					{
						name: "Images",
						extensions: ["png", "jpg", "jpeg", "gif", "webp"],
					},
				],
			});

			const paths = Array.isArray(selected)
				? selected
				: selected
					? [selected]
					: [];
			const newAttachments: Attachment[] = [];

			for (let index = 0; index < paths.length; index++) {
				const path = paths[index];
				const fileName = path.split(/[/\\]/).pop() || "file";
				const attachment: Attachment = {
					id: `attachment-${Date.now()}-${index}`,
					file: path,
					name: fileName,
					type: getFileTypeFromName(fileName),
					previewUrl: "",
				};

				// Match browser selection: validate size and readability before
				// persisting the path or adding anything to note state.
				if (await generateTauriPreview(path, attachment)) {
					newAttachments.push(attachment);
				}
			}

			if (newAttachments.length > 0) {
				onAddAttachments(newAttachments);
			}
		} catch {
			toast.showError("Could not select attachments");
		}
	};

	// Validate and prepare the preview before adding an attachment.
	const generateTauriPreview = async (
		filePath: string,
		attachment: Attachment,
	): Promise<boolean> => {
		try {
			const fileInfo = await fs.stat(filePath);
			if (
				!fileInfo.isFile ||
				!Number.isFinite(fileInfo.size) ||
				fileInfo.size < 0
			) {
				toast.showError(`Could not read ${attachment.name}`);
				return false;
			}

			const showOversized = () => {
				toast.showError(
					`File ${attachment.name} exceeds the 15MB limit`,
				);
			};

			if (fileInfo.size > MAX_FILE_SIZE) {
				showOversized();
				return false;
			}

			const fileData = await fs.readFile(filePath);
			// Protect the note state even if the file changed after stat().
			if (fileData.byteLength > MAX_FILE_SIZE) {
				showOversized();
				return false;
			}

			attachment.size = fileData.byteLength;
			if (fileData.byteLength > WARNING_FILE_SIZE) {
				toast.showWarning(
					`File ${attachment.name} is large (${(fileData.byteLength / (1024 * 1024)).toFixed(2)} MB) and may cause performance issues`,
				);
			}

			const arrayBuffer = new ArrayBuffer(fileData.byteLength);
			new Uint8Array(arrayBuffer).set(fileData);
			const blob = new Blob([arrayBuffer], { type: attachment.type });
			try {
				attachment.previewUrl = URL.createObjectURL(blob);
			} catch {
				// A readable, validated file is still attachable without a preview.
				attachment.previewUrl = "";
			}

			return true;
		} catch {
			toast.showError(`Could not read ${attachment.name}`);
			return false;
		}
	};

	// Handle drag events
	const handleDragOver = (e: React.DragEvent) => {
		e.preventDefault();
		setIsDragging(true);
	};

	const handleDragLeave = () => {
		setIsDragging(false);
	};

	const handleDrop = (e: React.DragEvent) => {
		e.preventDefault();
		setIsDragging(false);
		handleFileSelection(e.dataTransfer.files);
	};

	// Handle paste events
	const handlePaste = (e: React.ClipboardEvent) => {
		// Prevent handling if the parent NoteInput component will handle it
		if (e.currentTarget !== e.target) {
			return;
		}

		const items = e.clipboardData.items;
		const files = [] as File[];

		for (let i = 0; i < items.length; i++) {
			if (items[i].kind === "file" && items[i].type.startsWith("image/")) {
				const file = items[i].getAsFile();
				if (file) {
					files.push(file);
				}
			}
		}

		if (files.length > 0) {
			const dataTransfer = new DataTransfer();
			files.forEach((file) => dataTransfer.items.add(file));
			handleFileSelection(dataTransfer.files);
		}
	};

	return (
		<div
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
			onPaste={handlePaste}
		>
			<div className="relative flex items-center">
				<Button
					ref={buttonRef}
					type="button"
					variant="outline"
					size="sm"
					className={cn(
						"flex items-center space-x-1",
						disabled && "opacity-50 cursor-not-allowed",
					)}
					onClick={() => setShowAttachments(!showAttachments)}
					disabled={disabled}
				>
					<Paperclip className="h-4 w-4" />
					<span>
						Attachments {attachments.length > 0 && `(${attachments.length})`}
					</span>
				</Button>

				{/* Hidden file input for browser file selection */}
				<input
					type="file"
					ref={fileInputRef}
					className="hidden"
					accept="image/*"
					multiple
					onChange={(e) => handleFileSelection(e.target.files)}
					disabled={disabled}
				/>

				{/* Attachment Dropdown Content */}
				{showAttachments && (
					<motion.div
						ref={dropdownRef}
						className={cn(
							"absolute left-0 z-50 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-600 rounded-md shadow-xl p-3 w-72",
							shouldOpenUpward ? "bottom-full mb-2" : "top-full mt-2",
						)}
						initial={{ opacity: 0, scale: 0.95, y: 0 }}
						animate={{ opacity: 1, scale: 1, y: 0 }}
						exit={{ opacity: 0, scale: 0.95, y: 0 }}
						transition={{ type: "spring", duration: 0.25 }}
					>
						<div className="flex flex-col space-y-2">
							<div className="flex justify-between items-center">
								<h3 className="text-sm font-semibold">Attachments</h3>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={() => setShowAttachments(false)}
									className="h-6 w-6 p-0"
								>
									<X className="h-4 w-4" />
								</Button>
							</div>

							{/* Attachment List */}
							<div className="space-y-2 max-h-64 overflow-y-auto">
								{attachments.length === 0 ? (
									<div className="text-xs text-muted-foreground py-2">
										Drop images or click to add
									</div>
								) : (
									attachments.map((attachment) => (
										<div
											key={attachment.id}
											className="flex items-center justify-between border border-zinc-200 dark:border-zinc-600 rounded-md p-2 bg-zinc-50 dark:bg-zinc-700"
										>
											<div className="flex items-center space-x-2">
												<img
													src={attachment.previewUrl}
													alt={attachment.name}
													className="h-8 w-8 object-cover rounded-sm"
												/>
												<span className="text-xs truncate max-w-[150px]">
													{attachment.name}
												</span>
											</div>
											{!disabled && (
												<Button
													type="button"
													variant="ghost"
													size="sm"
													onClick={() => onRemoveAttachment(attachment.id)}
													className="h-6 w-6 p-0"
												>
													<X className="h-3 w-3" />
												</Button>
											)}
										</div>
									))
								)}
							</div>

							{/* Add Attachment Button */}
							{!disabled && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={handleAttachmentClick}
									className="w-full"
								>
									Add Attachment
								</Button>
							)}
						</div>
					</motion.div>
				)}
			</div>
		</div>
	);
};
