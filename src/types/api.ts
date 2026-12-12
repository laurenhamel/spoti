export type ApiModel = 'maest' | 'effnet';

export interface ApiResult {
  filename: string;
  status: "success";
  duration_seconds: number;
  sample_rate: number;
  patch_count: number;
  embedding_dimensions: number;
  top_genres: ApiGenre[];
  all_genres: ApiGenre[];
  embedding?: number[];
}

export interface ApiGenre {
  label: string;
  category: string | null;
  style: string;
  score: number;
}

export interface ApiGenreSelection {
  selected: ApiGenre[];
  candidates: ApiGenre[];
  threshold: number;
}
