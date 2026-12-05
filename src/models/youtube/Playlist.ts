export interface Playlist {
  entries?: PlaylistEntry[];
}

export interface PlaylistEntry {
  id?: string;
  title?: string;
  url?: string;
  webpage_url?: string;
  duration?: number;
  uploader?: string;
  channel?: string;
  categories?: string[];
  track?: string;
  artist?: string;
  artists?: string[];
}
