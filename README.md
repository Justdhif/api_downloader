# Media Downloader API

A modular, extensible multi-platform **Media Downloader REST API** built with **TypeScript** and **Hono**, powered by `@coflyn/scrapr` as the extraction engine and ready for **Netlify Functions**.

Designed with a reusable `src/core/` extraction, validation, caching, timeout, and security layer so platforms such as **Spotify** (included), **TikTok**, **Instagram**, **YouTube**, and others can be added as clean independent modules under `src/modules/<platform>/`.

## Features

- **Platform-Agnostic Core (`src/core/extraction/`)**:
  - `FallbackExtractionEngine`: Controlled per-provider & total timeout fallback chain across any media platform (`audio`, `video`, `image`, `media`).
  - `createScraprProviders`: Unified provider wrapper supporting global (`spotisaver`) or platform-scoped (`spotify:spotisaver`, `tiktok:savetik`) disable flags via `DISABLED_PROVIDERS`.
  - `parseSafePlatformUrl` & `isSafeExternalHttpsUrl`: Strict HTTPS allowlist validation, SSRF protection (blocks `localhost`, loopback, link-local, and private IP ranges), and synthetic non-download URL filtering.
  - `BoundedExtractionCache`: Bounded in-memory TTL cache with automatic JWT `exp` clamping.
- **Modular Platform Registry (`src/modules/index.ts`)**:
  - **Spotify** (`/api/spotify/*`): `spotidown` → `spotmate` → `soundloaders` → `spotisaver`
  - **TikTok** (`/api/tiktok/*`): `snaptik` → `tiktokio` → `tikdownloader` → `ssstik`
  - **Instagram** (`/api/instagram/*`): `indown` → `snapsave` → `direct`
  - Adding other Scrapr platforms only requires adding a folder under `src/modules/<platform>/` and registering it in [src/modules/index.ts](src/modules/index.ts).
- **Security & Reliability**:
  - Optional constant-time `x-api-key` authentication (`API_AUTH_ENABLED`) automatically applied to all registered platform routes.
  - Bounded in-memory rate limiting with `X-RateLimit-*`, `Retry-After`, and Netlify `x-nf-client-connection-ip` support.
  - Outgoing payload cap (`MAX_RESPONSE_BYTES`), security headers, environment-driven CORS, and sanitized error responses.
  - Structured Pino logging with sensitive header redaction.
- **Serverless Ready**: Configured for **Netlify Functions** (`netlify/functions/api.mts` + `netlify.toml`).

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
api_downloader/
├── netlify/
│   └── functions/
│       └── api.mts                     # Netlify Functions entry point
├── public/
│   └── robots.txt                      # Publish directory for Netlify static assets
├── src/
│   ├── config/
│   │   └── env.ts                      # Zod-validated environment configuration
│   ├── core/
│   │   ├── extraction/
│   │   │   ├── cache.ts                # Bounded TTL cache with JWT exp clamping
│   │   │   ├── engine.ts               # Generic multi-provider fallback & normalizer
│   │   │   ├── providers.ts            # Reusable Scrapr provider factory
│   │   │   ├── service.ts              # Shared MediaService
│   │   │   ├── timeout.ts              # Deterministic timeout wrapper
│   │   │   ├── types.ts                # Shared media/provider/extraction types
│   │   │   └── url-safety.ts           # SSRF protection, HTTPS allowlist, JWT expiry parser
│   │   ├── http/
│   │   │   └── media-routes.ts         # Reusable Hono media route builder
│   │   └── lyrics/
│   │       ├── lrc-parser.ts           # LRC timestamp parser & title/artist extractor
│   │       └── lrclib.service.ts       # LRCLIB client with best-effort fallback
│   ├── middlewares/
│   │   ├── auth.middleware.ts          # Constant-time API key authentication
│   │   ├── error.middleware.ts         # Error sanitizer, request logger, response size guard
│   │   └── rate-limit.middleware.ts    # Bounded fixed-window rate limiter
│   ├── modules/
│   │   ├── instagram/                  # Instagram post/reel/TV extraction module
│   │   │   ├── index.ts
│   │   │   ├── instagram.providers.ts
│   │   │   └── instagram.validator.ts
│   │   ├── lyrics/
│   │   │   └── lyrics.routes.ts        # Standalone GET /api/lyrics endpoint
│   │   ├── spotify/                    # Spotify track extraction + lyrics enrichment
│   │   │   ├── index.ts
│   │   │   ├── spotify.controller.ts
│   │   │   ├── spotify.providers.ts
│   │   │   ├── spotify.routes.ts
│   │   │   ├── spotify.service.ts
│   │   │   └── spotify.validator.ts
│   │   ├── tiktok/                     # TikTok video/photo/shortlink module
│   │   │   ├── index.ts
│   │   │   ├── tiktok.providers.ts
│   │   │   └── tiktok.validator.ts
│   │   └── index.ts                    # Central platform module registry
│   ├── types/
│   │   └── scrapr.d.ts                 # Ambient module declaration for @coflyn/scrapr
│   ├── utils/
│   │   ├── errors.ts                   # Typed AppError & error codes
│   │   ├── logger.ts                   # Redacted Pino logger
│   │   └── response.ts                 # Standardized JSON response helpers
│   ├── app.ts                          # Hono app factory & middleware wiring
│   └── server.ts                       # Local Node.js HTTP server entry point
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

## Extending with New Platforms (TikTok, Instagram, etc.)

To add a new platform module (for example `src/modules/tiktok/`):

1. Create `tiktok.validator.ts` using `parseSafePlatformUrl(rawUrl, { allowedHosts: ["www.tiktok.com", "vt.tiktok.com", "vm.tiktok.com"], platformLabel: "TikTok" })`.
2. Create `tiktok.providers.ts` using `createScraprProviders("tiktok", [...], env.DISABLED_PROVIDERS)` pointing to `scrapr.tiktok.*`.
3. Create `tiktok.service.ts`, `tiktok.controller.ts`, `tiktok.routes.ts`, and `src/modules/tiktok/index.ts` reusing `FallbackExtractionEngine` and `BoundedExtractionCache`.
4. Register `createTikTokModule(...)` in [src/modules/index.ts](src/modules/index.ts) — it is automatically exposed at `/api/tiktok/*`, listed in `GET /api/platforms`, and protected by auth, rate limiting, CORS, and error handling.

## Installation

```bash
git clone https://github.com/Justdhif/api_downloader.git
cd api_downloader
npm install
cp .env.example .env
```

## Local Development

```bash
npm run dev       # Hot reload server (tsx watch)
npm run build     # Compile TypeScript to dist/
npm start         # Run compiled Node server
npx netlify dev   # Emulate Netlify Functions locally
```

## Environment Variables

Validated at startup via Zod in [src/config/env.ts](src/config/env.ts).

| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `production`, or `test` |
| `PORT` | `3000` | Local HTTP server port |
| `LOG_LEVEL` | `info` | Pino log level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`) |
| `API_AUTH_ENABLED` | `false` | Set `"true"` to require `x-api-key` on platform routes |
| `API_KEY` | `""` | Secret API key (required when `API_AUTH_ENABLED=true`) |
| `CORS_ORIGIN` | `*` | `"*"` or comma-separated allowed `http://`/`https://` origins |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Rate limit window in milliseconds |
| `RATE_LIMIT_MAX` | `30` | Max requests per client IP or API key per window |
| `PROVIDER_TIMEOUT_MS` | `12000` | Timeout per extraction provider in milliseconds |
| `EXTRACTION_TIMEOUT_MS` | `30000` | Total extraction budget across fallback providers (`>= PROVIDER_TIMEOUT_MS`) |
| `MAX_RESPONSE_BYTES` | `1048576` | Max outgoing JSON response payload size in bytes (1 MB default, max 4 MB) |
| `MAX_STREAM_BYTES` | `18874368` | Max audio stream size in bytes (18 MB default, max 20 MB for Netlify Functions) |
| `DISABLED_PROVIDERS` | `""` | Comma-separated provider IDs (`spotisaver` or `spotify:spotisaver`) |
| `CACHE_TTL_MS` | `0` | Optional in-memory cache TTL in ms (`0` disables; max `300000`, clamped to JWT `exp`) |
| `LYRICS_ENABLED` | `true` | Enable best-effort LRCLIB synced lyrics enrichment on Spotify audio endpoints |
| `LYRICS_TIMEOUT_MS` | `4000` | Timeout in ms for LRCLIB lyrics lookup |
| `SOCIAL_META_ENABLED` | `true` | Enable best-effort engagement stats (`likes`, `views`, `comments`) on TikTok/Instagram |
| `SOCIAL_META_TIMEOUT_MS` | `4000` | Timeout in ms for TikTok/Instagram metadata enrichment |

## API Endpoints

### `GET /` & `GET /api`

Returns API overview, authentication status (`authRequired`), core routes, and registered platforms with their endpoint templates.

### `GET /api/health`

```json
{
  "success": true,
  "message": "Media Downloader API is running"
}
```

### `GET /api/platforms`

Lists all registered platform modules and their active extraction methods:

```json
{
  "success": true,
  "platforms": [
    {
      "id": "spotify",
      "basePath": "/api/spotify",
      "methods": ["spotidown", "spotmate", "soundloaders", "spotisaver"]
    },
    {
      "id": "tiktok",
      "basePath": "/api/tiktok",
      "methods": ["snaptik", "tiktokio", "tikdownloader", "ssstik"]
    },
    {
      "id": "instagram",
      "basePath": "/api/instagram",
      "methods": ["indown", "snapsave", "direct"]
    }
  ]
}
```

### Spotify Endpoints (`/api/spotify/*`)

- `GET /api/spotify/methods` — Lists active Spotify methods.
- `GET /api/spotify/track?url=<SPOTIFY_URL>` — Extracts track metadata, audio download URLs, and optional timestamped `lyrics` from LRCLIB (`?lyrics=false` to skip).
- `GET /api/spotify/download?url=<SPOTIFY_URL>` — Returns resolved audio URLs (`primaryDownload` + `downloads`) and optional timestamped `lyrics` (`lines` with `time`, `startTime`, `endTime`, `text`, plus `rawLrc`) without server-side file buffering.

### Unified Play & Audio Stream Endpoints (Discord Bot Ready)

- `GET /api/play?q=<URL_OR_SONG_QUERY>` (aliases: `url`, `query`) — Accepts a Spotify track link, YouTube link, or `"title + artist"` text query. Returns track metadata (`title`, `artist`, `album`, `thumbnail`, `duration`), playable `audio` info (`url`, `quality`, `mimeType`, `streamPath`), and optional timestamped `lyrics`.
- `GET /api/audio/stream?q=<URL_OR_SONG_QUERY>` — Streams the validated MP3 audio directly (`ReadableStream`, `audio/mpeg`, `Content-Disposition: attachment`) without buffering the entire file in memory (capped at `MAX_STREAM_BYTES`, 20 MB max for Netlify Functions streaming).

### YouTube Audio Endpoints (`/api/youtube/*`)

- `GET /api/youtube/methods` — Lists active YouTube audio methods (`ytmp3gg`, `ytmp3`).
- `GET /api/youtube/media?url=<YOUTUBE_URL>` — Extracts YouTube audio metadata and MP3 download URLs.
- `GET /api/youtube/download?url=<YOUTUBE_URL>` — Returns `primaryDownload` + `downloads`.

### Lyrics Endpoint (`/api/lyrics`)

- `GET /api/lyrics?track=<TITLE>&artist=<ARTIST>&duration=<SECONDS>` — Searches LRCLIB directly for synced LRC (or plain) lyrics.

### TikTok Endpoints (`/api/tiktok/*`)

- `GET /api/tiktok/methods` — Lists active TikTok methods (`snaptik`, `tiktokio`, `tikdownloader`, `ssstik`).
- `GET /api/tiktok/media?url=<TIKTOK_URL>` (alias: `/post`) — Extracts video/slideshow/audio metadata, engagement `stats` (`likes`, `views`, `comments`, `shares`, `saves`), `authorProfile`, `mediaType`, `previews` (`thumbnail`, `photos[]`, `videos[]`, `audios[]`), and `downloads` (`?meta=false` to skip extra stats lookup).
- `GET /api/tiktok/download?url=<TIKTOK_URL>` — Returns `primaryDownload` + `downloads` alongside `stats` and `previews`.

### Instagram Endpoints (`/api/instagram/*`)

- `GET /api/instagram/methods` — Lists active Instagram methods (`indown`, `snapsave`, `direct`).
- `GET /api/instagram/media?url=<INSTAGRAM_URL>` (aliases: `/post`, `/reel`) — Extracts post, reel, TV, or carousel metadata, `stats` (`likes`, `views`, `comments`), `authorProfile`, `mediaType`, `previews` (`thumbnail`, `photos[]` with 1+ images, `videos[]`), and `downloads` (`?meta=false` to skip extra stats lookup).
- `GET /api/instagram/download?url=<INSTAGRAM_URL>` — Returns `primaryDownload` + `downloads` alongside `stats` and `previews`.

## Error Codes

| Code | HTTP Status | Meaning |
| --- | --- | --- |
| `INVALID_URL` | `400` | Missing, empty, oversized, or malformed `url` query parameter |
| `INVALID_QUERY` | `400` | Missing, empty, or oversized search query `q` |
| `INVALID_PLATFORM_URL` | `400` | URL violates platform domain/HTTPS/SSRF rules |
| `INVALID_SPOTIFY_URL` | `400` | Invalid Spotify domain, protocol, or non-track resource |
| `INVALID_TIKTOK_URL` | `400` | Invalid TikTok domain, protocol, or unsupported path |
| `INVALID_INSTAGRAM_URL` | `400` | Invalid Instagram domain, protocol, or non-post/reel/tv URL |
| `INVALID_YOUTUBE_URL` | `400` | Invalid YouTube domain, protocol, or unsupported video path |
| `INVALID_API_KEY` | `401` | Missing or invalid `x-api-key` header when `API_AUTH_ENABLED=true` |
| `NOT_FOUND` | `404` | Unknown API route |
| `PAYLOAD_TOO_LARGE` | `413` | Serialized response exceeds `MAX_RESPONSE_BYTES` |
| `RATE_LIMITED` | `429` | Client exceeded `RATE_LIMIT_MAX` within `RATE_LIMIT_WINDOW_MS` |
| `PROVIDER_ERROR` | `502` | Internal provider error classification |
| `EXTRACTION_FAILED` | `502` | All enabled providers failed or returned no valid media URLs |
| `PROVIDER_TIMEOUT` | `504` | All attempted providers timed out before completing |
| `INTERNAL_SERVER_ERROR` | `500` | Unexpected sanitized server error |

## Testing

```bash
npm test              # Unit tests (mocked providers)
npm run typecheck     # TypeScript strict check
npm run lint          # ESLint check
npm run test:integration  # Live integration test against Scrapr
```

## Deployment to Netlify

1. Push repository to GitHub (`https://github.com/Justdhif/api_downloader`).
2. In Netlify Dashboard → **Add new project → Import an existing project → GitHub** → select `Justdhif/api_downloader`.
3. Build settings are loaded automatically from [netlify.toml](netlify.toml).
4. Set environment variables under **Project configuration → Environment variables** (scope **Functions**).
5. Deploy.
