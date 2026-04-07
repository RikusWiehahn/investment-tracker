# Finance Tracker

Desktop-first personal finance tracker built with Tauri + React + TypeScript.  
Data is stored locally in SQLite and never depends on a cloud backend.

## What This App Does

`Finance Tracker` helps you track net worth month by month:

- Manage asset and liability positions.
- Record monthly snapshots (value, capital added, capital removed).
- View dashboard-level net worth trends.
- Analyze positions with ROI and month-over-month changes.
- Define asset classes and target allocation percentages.
- Track monthly valuation metrics (z-scores) per asset class.

## Product Areas

- `Dashboard`: high-level net worth and trend chart.
- `Positions`: create/edit/close/delete positions with tags.
- `Monthly update`: enter monthly snapshots for all positions.
- `Analytics`: charts, position metrics, portfolio-level views.
- `Asset classes`: manage classes, targets, and market metrics.

## Tech Stack

- `Tauri v2` (desktop shell)
- `React 19` + `TypeScript`
- `Vite`
- `React Router`
- `TailwindCSS v4`
- `Recharts`
- `@tauri-apps/plugin-sql` (SQLite)

## Local Development

### Prerequisites

- Node.js `18+` (or current LTS)
- npm
- Rust toolchain (`rustup`, `cargo`)
- Tauri system dependencies for your OS: [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

### Install

```bash
npm install
```

### Run web app in browser

```bash
npm run dev
```

### Run desktop app (Tauri)

```bash
npm run native
```

## Build

### Build web bundle only

```bash
npm run build:web
```

### Build desktop binaries

```bash
npm run build
```

### Open macOS build output

```bash
npm run open
```

## Data Storage

- SQLite database URL: `sqlite:finance-tracker-v2.db`
- Primary tables:
	- `positions`
	- `snapshots`
	- `asset_classes`
	- `allocation_targets`
	- `monthly_market_metrics`
- Schema migrations are defined in `src-tauri/src/lib.rs` and run by the SQL plugin.

## Repository Structure

```text
src/
  components/     # shared UI components
  lib/            # analytics + database access + types
  pages/          # route-level screens
src-tauri/
  src/lib.rs      # Tauri bootstrap + SQLite migrations
```

## Scripts

- `npm run dev` - start Vite dev server
- `npm run native` - run Tauri app in development
- `npm run build:web` - typecheck + build frontend
- `npm run build` - produce desktop build via Tauri
- `npm run preview` - preview production web build
- `npm run icons` - generate app icons from `app-icon.png`
- `npm run open` - open macOS build artifact
