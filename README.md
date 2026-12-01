# Spotify Downloader API

A modular, production-ready REST API built with **TypeScript** and **Hono** that resolves Spotify track metadata and downloadable audio links using `@coflyn/scrapr` as the extraction engine, with multi-provider fallback, strict URL/SSRF validation, API key authentication, rate limiting, and **Netlify Functions** deployment support.

## Features

- **Multi-Provider Fallback Engine**: Automatically cascades across 4 Scrapr Spotify providers in order:
  1. `spotidown`
  2. `spotmate`
  3. `soundloaders`
  4. `spotisaver`
- **Provider Abstraction Layer**: Cleanly enable/disable or extend providers via configuration (`DISABLED_PROVIDERS`) or code without changing controllers or routes.
- **Strict Input & Output Validation**:
  - Accepts only canonical `https://open.spotify.com/track/<id>` URLs (including `/intl-*/track/<id>`) and `spotify:track:<id>` URIs.
  - Rejects unknown domains, HTTP URLs, malformed inputs, non-track links (albums, playlists, artists, episodes), embedded credentials, custom ports, and SSRF targets (`localhost`, loopback, link-local, private IP ranges).
  - Validates and filters provider download URLs to exclude non-audio assets (cover images) and non-GET-downloadable placeholder endpoints (`https://spotimate.app/action`, `https://spotisaver.net/api/download_track.php`).
- **Response Normalization**: Normalizes heterogeneous provider payloads without fabricating missing metadata.
- **Security & Reliability**:
  - Optional constant-time `x-api-key` authentication (`API_AUTH_ENABLED`).
  - Bounded in-memory rate limiting with `X-RateLimit-*` and `Retry-After` headers.
  - Per-provider (`PROVIDER_TIMEOUT_MS`) and overall extraction (`EXTRACTION_TIMEOUT_MS`) timeouts.
  - Outgoing payload cap (`MAX_RESPONSE_BYTES`), security headers, environment-driven CORS, and sanitized error responses.
  - Structured Pino logging with sensitive header redaction.
- **Serverless Ready**: Built for **Netlify Functions** with no local filesystem writes, no long-lived background workers, and no heavy headless browser dependencies.

## Technology Stack

- **Runtime**: Node.js (`>=20`)
- **Language**: TypeScript (`strict` mode)
- **Framework**: Hono (`@hono/node-server` for local dev, Web Standard `fetch` handler for Netlify Functions)
- **Extraction Engine**: `@coflyn/scrapr` (`^1.4.1`)
- **Validation**: Zod (`^4.6.7`)
- **HTTP Client**: Axios (`^1.21.1`)
- **Logging**: Pino (`^10.4.0`)
- **Testing**: Vitest (`^5.1.2`)
- **Deployment**: Netlify Functions

## Project Structure

```text
spotify_api/
├── netlify/
│   └── functions/
│       └── api.mts                   # Netlify Functions entry point
├── public/
│   └── robots.txt                    # Publish directory for Netlify static assets
├── src/
│   ├── config/
│   │   └── env.ts                    # Zod-validated environment configuration
│   ├── middlewares/
│   │   ├── auth.middleware.ts        # Constant-time API key authentication
│   │   ├── error.middleware.ts       # Global error sanitizer, request logger, response size guard
│   │   └── rate-limit.middleware.ts  # Bounded fixed-window rate limiter
│   ├── modules/
│   │   └── spotify/
│   │       ├── spotify.controller.ts # HTTP request handlers
│   │       ├── spotify.engine.ts     # Fallback orchestration & normalization
│   │       ├── spotify.providers.ts  # Scrapr provider wrappers & timeouts
│   │       ├── spotify.routes.ts     # Hono route definitions
│   │       ├── spotify.service.ts    # Validation, bounded short-TTL cache, service API
│   │       ├── spotify.types.ts      # TypeScript interfaces
│   │       └── spotify.validator.ts  # Spotify URL & SSRF validation
│   ├── types/
│   │   └── scrapr.d.ts               # Ambient module declaration for @coflyn/scrapr
│   ├── utils/
│   │   ├── errors.ts                 # Typed AppError & error codes
│   │   ├── logger.ts                 # Redacted Pino logger
│   │   └── response.ts               # Standardized JSON response helpers
│   ├── app.ts                        # Hono app factory & middleware wiring
│   └── server.ts                     # Local Node.js HTTP server entry point
├── tests/
│   ├── integration/
│   │   └── spotify.integration.test.ts
│   ├── spotify.test.ts
│   └── validation.test.ts
├── .env.example
├── .gitignore
├── eslint.config.mjs
├── netlify.toml
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── vitest.integration.config.ts
└── README.md
```

## Installation

```bash
git clone https://github.com/Justdhif/api_downloader.git
cd api_downloader
npm install
cp .env.example .env
```

> **Tip**: `@coflyn/scrapr` lists Playwright and Puppeteer as `optionalDependencies` for non-Spotify scrapers. The Spotify providers only use `axios` and `cheerio`, so [netlify.toml](netlify.toml) sets `external_node_modules = ["@coflyn/scrapr"]` for clean bundling.

## Local Development

Start the development server with hot reload:

```bash
npm run dev
```

Or build and run compiled JavaScript:

```bash
npm run build
npm start
```

Or emulate Netlify Functions locally with the Netlify CLI:

```bash
npx netlify dev
```

The standalone server listens on `http://localhost:3000` by default (configurable via `PORT`).

## Environment Variables

All environment variables are validated at startup via Zod in [env.ts](src/config/env.ts).

| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `production`, or `test` |
| `PORT` | `3000` | Local HTTP server port |
| `LOG_LEVEL` | `info` | Pino log level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`) |
| `API_AUTH_ENABLED` | `false` | Set `"true"` to require `x-api-key` on `/api/spotify/*` endpoints |
| `API_KEY` | `""` | Secret API key (required and non-empty when `API_AUTH_ENABLED=true`) |
| `CORS_ORIGIN` | `*` | `"*"` or comma-separated allowed `http://`/`https://` origins |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate limit window in milliseconds |
| `RATE_LIMIT_MAX` | `30` | Max requests per client IP or API key per window |
| `PROVIDER_TIMEOUT_MS` | `12000` | Timeout per extraction provider in milliseconds |
| `EXTRACTION_TIMEOUT_MS` | `30000` | Total extraction budget across all fallback providers (`>= PROVIDER_TIMEOUT_MS`) |
| `MAX_RESPONSE_BYTES` | `1048576` | Max outgoing response payload size in bytes (1 MB default, max 4 MB) |
| `DISABLED_PROVIDERS` | `""` | Comma-separated providers to disable (`spotidown,spotmate,soundloaders,spotisaver`) |
| `CACHE_TTL_MS` | `0` | Optional in-memory cache TTL in ms (`0` disables; max `300000`, auto-clamped to JWT `exp`) |

## API Endpoints

> When `API_AUTH_ENABLED=true`, include the header `x-api-key: <YOUR_API_KEY>` on all `/api/spotify/*` requests. `/api/health` remains accessible for uptime probes.

### `GET /api/health`

Checks API availability.

**Response (`200 OK`)**

```json
{
  "success": true,
  "message": "Spotify Downloader API is running"
}
```

### `GET /api/spotify/methods`

Lists enabled Spotify extraction methods in fallback priority order.

**Response (`200 OK`)**

```json
{
  "success": true,
  "methods": [
    "spotidown",
    "spotmate",
    "soundloaders",
    "spotisaver"
  ]
}
```

### `GET /api/spotify/track?url=<SPOTIFY_URL>`

Resolves track metadata and normalized downloadable audio URLs.

**Query Parameters**

- `url` (required): A valid Spotify track URL (`https://open.spotify.com/track/<22-char-id>`) or URI (`spotify:track:<22-char-id>`).

**Response (`200 OK`)**

```json
{
  "success": true,
  "data": {
    "title": "Rick Astley - Never Gonna Give You Up",
    "artist": "Rick Astley",
    "album": "Whenever You Need Somebody",
    "thumbnail": "https://i.scdn.co/image/ab67616d0000b273baf89eb11ec7c657805d2da0",
    "type": "audio",
    "trackCount": 1,
    "downloads": [
      {
        "url": "https://rapid.spotidown.app/v2?token=...",
        "type": "audio",
        "quality": "320kbps"
      }
    ]
  },
  "provider": "spotidown"
}
```

*(Optional fields such as `artist`, `album`, `thumbnail`, and `trackCount` are included only when supplied by the winning provider.)*

### `GET /api/spotify/download?url=<SPOTIFY_URL>`

Resolves downloadable audio URLs and available track metadata. Does **not** buffer or claim the audio file itself was downloaded by the server.

**Response (`200 OK`)**

```json
{
  "success": true,
  "message": "Audio download URLs resolved; file has not been downloaded by the server",
  "data": {
    "title": "Rick Astley - Never Gonna Give You Up",
    "artist": "Rick Astley",
    "thumbnail": "https://i.scdn.co/image/ab67616d0000b273baf89eb11ec7c657805d2da0",
    "type": "audio",
    "downloads": [
      {
        "url": "https://rapid.spotidown.app/v2?token=...",
        "type": "audio",
        "quality": "320kbps"
      }
    ],
    "primaryDownload": {
      "url": "https://rapid.spotidown.app/v2?token=...",
      "type": "audio",
      "quality": "320kbps"
    }
  },
  "provider": "spotidown"
}
```

## Request Examples

### cURL

```bash
# Health check
curl -s http://localhost:3000/api/health

# List active extraction methods (with API key when auth is enabled)
curl -s -H "x-api-key: your-secret-key" \
  http://localhost:3000/api/spotify/methods

# Extract track metadata and download links
curl -s -G \
  -H "x-api-key: your-secret-key" \
  --data-urlencode "url=https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT" \
  http://localhost:3000/api/spotify/track

# Resolve primary download URL
curl -s -G \
  -H "x-api-key: your-secret-key" \
  --data-urlencode "url=spotify:track:4cOdK2wGLETKBW3PvgPWqT" \
  http://localhost:3000/api/spotify/download
```

### JavaScript (`fetch`)

```javascript
const baseUrl = "http://localhost:3000";
const spotifyUrl = "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT";

const res = await fetch(
  `${baseUrl}/api/spotify/track?url=${encodeURIComponent(spotifyUrl)}`,
  {
    headers: {
      "x-api-key": "your-secret-key", // omit if API_AUTH_ENABLED=false
    },
  },
);

const payload = await res.json();
if (!payload.success) {
  throw new Error(`${payload.error.code}: ${payload.error.message}`);
}

console.log("Provider:", payload.provider);
console.log("Audio URL:", payload.data.downloads[0].url);
```

## Error Codes

All error responses follow a consistent sanitized schema:

```json
{
  "success": false,
  "error": {
    "code": "EXTRACTION_FAILED",
    "message": "Unable to extract audio from this Spotify URL"
  }
}
```

| Code | HTTP Status | Meaning |
| --- | --- | --- |
| `INVALID_URL` | `400` | Missing, empty, oversized, or malformed `url` query parameter |
| `INVALID_SPOTIFY_URL` | `400` | Non-HTTPS URL, non-Spotify domain, SSRF vector, or non-track resource (album/playlist/artist) |
| `INVALID_API_KEY` | `401` | Missing or invalid `x-api-key` header when `API_AUTH_ENABLED=true` |
| `NOT_FOUND` | `404` | Unknown API route |
| `PAYLOAD_TOO_LARGE` | `413` | Serialized response exceeds `MAX_RESPONSE_BYTES` |
| `RATE_LIMITED` | `429` | Client exceeded `RATE_LIMIT_MAX` within `RATE_LIMIT_WINDOW_MS` |
| `PROVIDER_ERROR` | `502` | Internal provider error classification |
| `EXTRACTION_FAILED` | `502` | All enabled providers failed or returned no valid audio URLs |
| `PROVIDER_TIMEOUT` | `504` | All attempted providers timed out before completing |
| `INTERNAL_SERVER_ERROR` | `500` | Unexpected sanitized server error |

## Testing

Run unit tests (uses mocked providers; never hits third-party services):

```bash
npm test
```

Run typechecking and linting:

```bash
npm run typecheck
npm run lint
```

Run the opt-in live integration test against real Scrapr providers:

```bash
npm run test:integration
```

## Deployment to Netlify

This project includes [netlify.toml](netlify.toml) and [netlify/functions/api.mts](netlify/functions/api.mts), routing incoming API requests to the Hono function handler.

### Deploy via GitHub Continuous Deployment

1. Push this repository to GitHub.
2. In the Netlify Dashboard, choose **Add new project → Import an existing project → GitHub** and select the repository.
3. Netlify reads [netlify.toml](netlify.toml) automatically (`command = "npm run build"`, `publish = "public"`, `functions.directory = "netlify/functions"`).
4. Configure environment variables in Netlify Dashboard (**Project configuration → Environment variables**, scoped to **Functions**):
   - `NODE_ENV=production`
   - `API_AUTH_ENABLED=true`
   - `API_KEY=<strong-random-secret>`
   - `CORS_ORIGIN=https://your-frontend.example.com`
   - Optional: `DISABLED_PROVIDERS`, `PROVIDER_TIMEOUT_MS`, `EXTRACTION_TIMEOUT_MS`, `RATE_LIMIT_MAX`, `CACHE_TTL_MS`
5. Trigger a deploy (or push to `main`).

### Deploy via Netlify CLI

```bash
npm i -g netlify-cli
netlify login
netlify init
netlify env:set API_AUTH_ENABLED true
netlify env:set API_KEY your-strong-secret-key --secret
netlify deploy --prod
```

*(Note: Remember to keep `.netlify/` ignored in `.gitignore`.)*

### Netlify Functions Platform Considerations

- **Payload Limits**: Synchronous Netlify Functions have a **6 MB** buffered payload limit (~4.5 MB effective binary size) and **60-second** execution timeout (`20 MB` for streamed responses). Returning resolved download URLs rather than proxying/buffering MP3 audio keeps JSON responses tiny and fast.
- **Response Headers**: Security and CORS headers are set directly on Hono `Response` objects (Netlify `[[headers]]` / `_headers` apply only to static CDN files, not Function responses).
- **Stateless Execution**: In-memory rate limiting and optional caching are per-instance; for strict global rate limiting across concurrent invocations, configure Netlify's built-in `config.rateLimit` or an external store.

## Known Limitations & Upstream Provider Notes

1. **Upstream Scraping Fragility**: All providers depend on third-party websites (`spotidown.app`, `spotimate.app`, `spotisaver.net`) whose markup, anti-bot challenges (reCAPTCHA/Turnstile), IP rate limits, or signatures can change without notice.
2. **Spotisaver Direct URL Behavior**: In `@coflyn/scrapr@1.4.1`, `spotify.spotisaver` populates `downloads[0].url` as `https://spotisaver.net/api/download_track.php?id=<trackId>` (which returns HTTP `403` HTML on direct `GET`) while the actual MP3 bytes in Scrapr are fetched via `result.getAudioBuffer()` using a signed `POST` request. For reliability, `isSafeExternalHttpsUrl` filters out `spotisaver.net/api/download_track.php` and prioritizes `spotidown`, `spotmate`, and `soundloaders`, which return direct-GET MP3 links.
3. **Spotmate & Soundloaders Upstream Overlap**: In `@coflyn/scrapr@1.4.1`, both `spotify.spotmate` and `spotify.soundloaders` scrape `https://spotimate.app`. When `/action/track` fails, Scrapr's built-in fallback returns `https://spotimate.app/action`. This API explicitly filters out `https://spotimate.app/action` so false positives never pass validation.
4. **Short-Lived Signed URLs**: Providers such as `spotidown` and `spotmate` return signed JWT download URLs (`exp` typically ~1 hour). Clients should download promptly rather than storing URLs long-term.
5. **Copyright & Usage**: This API only resolves publicly exposed third-party extractor links and does not bypass DRM, Spotify authentication, or encryption. Ensure usage complies with applicable copyright laws and platform terms.
