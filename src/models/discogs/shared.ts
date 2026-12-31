export interface Pagination {
  pagination: {
    per_page: number;
    page: number;
    urls: {
      last: string;
      next: string;
    };
    items: number;
  };
}

export interface Community {
  want: number;
  have: number;
}
