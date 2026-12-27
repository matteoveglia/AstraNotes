import { vi, type Mock } from "vitest";
import type {
	CreatePlaylistRequest,
	CreatePlaylistResponse,
	SyncVersionsResponse,
	Playlist,
	PlaylistCategory,
	Project,
	AssetVersion,
} from "@/types";
import type { PlaylistServiceContract } from "@/services/client/types";

type PlaylistServiceMocks = {
	[K in keyof PlaylistServiceContract]: Mock<PlaylistServiceContract[K]>;
};

const buildCreateResponse = (
	request: CreatePlaylistRequest,
): CreatePlaylistResponse => ({
	id: `mock-${request.name}`,
	name: request.name,
	type: request.type,
	success: true,
});

export const createPlaylistServiceMock = (
	overrides: Partial<PlaylistServiceMocks> = {},
): { service: PlaylistServiceContract; mocks: PlaylistServiceMocks } => {
	const mocks: PlaylistServiceMocks = {
		getProjects: vi.fn<PlaylistServiceContract["getProjects"]>(async () => [] as Project[]),
		getPlaylists: vi.fn<PlaylistServiceContract["getPlaylists"]>(async () => [] as Playlist[]),
		getLists: vi.fn<PlaylistServiceContract["getLists"]>(async () => [] as Playlist[]),
		getPlaylistCategories: vi.fn<PlaylistServiceContract["getPlaylistCategories"]>(async () => [] as PlaylistCategory[]),
		getListCategories: vi.fn<PlaylistServiceContract["getListCategories"]>(async () => [] as PlaylistCategory[]),
		getPlaylistVersions: vi.fn<PlaylistServiceContract["getPlaylistVersions"]>(async () => [] as AssetVersion[]),
		createReviewSession: vi.fn<PlaylistServiceContract["createReviewSession"]>(async (request: CreatePlaylistRequest) =>
			buildCreateResponse({ ...request, type: "reviewsession" }),
		),
		createList: vi.fn<PlaylistServiceContract["createList"]>(async (request: CreatePlaylistRequest) =>
			buildCreateResponse({ ...request, type: "list" }),
		),
		addVersionsToPlaylist: vi.fn<PlaylistServiceContract["addVersionsToPlaylist"]>(
			async (
				playlistId: string,
				versionIds: string[],
			): Promise<SyncVersionsResponse> => ({
				playlistId,
				syncedVersionIds: [...versionIds],
				failedVersionIds: [],
				success: true,
			}),
		),
	};

	Object.assign(mocks, overrides);

	const service: PlaylistServiceContract = {
		getProjects: (...args) => mocks.getProjects(...args),
		getPlaylists: (...args) => mocks.getPlaylists(...args),
		getLists: (...args) => mocks.getLists(...args),
		getPlaylistCategories: (...args) => mocks.getPlaylistCategories(...args),
		getListCategories: (...args) => mocks.getListCategories(...args),
		getPlaylistVersions: (...args) => mocks.getPlaylistVersions(...args),
		createReviewSession: (...args) => mocks.createReviewSession(...args),
		createList: (...args) => mocks.createList(...args),
		addVersionsToPlaylist: (...args) => mocks.addVersionsToPlaylist(...args),
	};

	return { service, mocks };
};
