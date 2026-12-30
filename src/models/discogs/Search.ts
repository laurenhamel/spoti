import type { Format } from './Format';
import type { Community, Pagination } from './shared';

export interface SearchResults<TType extends string = string> {
  [key: string]: unknown;
  pagination?: Pagination;
  results: Search<TType>[];
}

export interface Search<TType extends string = string> {
  [key: string]: unknown;
  style: string[];
  thumb: string;
  cover_image: string;
  title: string;
  country: string;
  format: Format[];
  format_quantity: number;
  uri: string;
  community: Community;
  label: string[];
  catno: string;
  year: string;
  genre: string[];
  resouce_url: string;
  type: TType;
  id: number;
}
