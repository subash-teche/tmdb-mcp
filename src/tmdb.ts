const BASE_URL = 'https://api.themoviedb.org/3';
const FALLBACK_API_KEY = '25bc00107840f44965441428e8644833';

export type TmdbParams = Record<string, string | number | null | undefined>;
export type TmdbFetcher = (endpoint: string, params?: TmdbParams) => Promise<unknown>;

export function createTmdbFetcher(
  apiKey = process.env.TMDB_API_KEY || FALLBACK_API_KEY,
  fetchImplementation: typeof fetch = globalThis.fetch
): TmdbFetcher {
  return async (endpoint, params = {}) => {
    const url = new URL(`${BASE_URL}${endpoint}`);
    url.searchParams.append('api_key', apiKey);

    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.append(key, String(value));
      }
    }

    const response = await fetchImplementation(url.toString(), {
      headers: {
        Accept: 'application/json'
      }
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `TMDB API HTTP error ${response.status}: ${errorText || response.statusText}`
      );
    }

    return response.json();
  };
}

export const fetchFromTMDB = createTmdbFetcher();
