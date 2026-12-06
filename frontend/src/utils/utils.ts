export const mediaTypeHumanReadable = (mediaType: string) => {
	switch (mediaType) {
		case "channel_archive":
			return "Channels";
		case "liked_videos":
			return "Liked videos";
		default:
			return mediaType;
	}
};
