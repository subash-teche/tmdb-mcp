// Load TMDB API Key from environment or fallback to user's developer key
export const TMDB_API_KEY = process.env.TMDB_API_KEY || '25bc00107840f44965441428e8644833';
export const BASE_URL = 'https://api.themoviedb.org/3';

// Helper function to fetch from TMDB API
export async function fetchFromTMDB(endpoint: string, params: Record<string, string | number> = {}) {
  const url = new URL(`${BASE_URL}${endpoint}`);
  url.searchParams.append('api_key', TMDB_API_KEY);
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null) {
      url.searchParams.append(key, String(val));
    }
  }

  const res = await fetch(url.toString(), {
    headers: {
      'Accept': 'application/json'
    }
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`TMDB API HTTP error ${res.status}: ${errText || res.statusText}`);
  }
  return res.json();
}
