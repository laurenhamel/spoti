export interface Search {
  id: string;
  title: string;
  url: string;
  duration: number;
  uploader?: string;
  channel?: string;
  categories?: string[];
  track?: string;
  artists: string[];
}
