# Lookout Documentation Site

Documentation site for [Lookout Mxv](https://github.com/rvcool5/Lookout-Mxv), built with Next.js and Fumadocs.

## Development

```bash
bun install
bun run dev
```

Open `http://localhost:3000/` in your browser.

## Production build

```bash
bun run build
bun run start
```

## Type check

```bash
bun run types:check
```

## Content

Documentation pages live in `content/docs/` (ordered via `content/docs/meta.json`). Dashboard screenshots are served from `public/screens/`.
