# Contributing

Thanks for helping! The project is intentionally tiny: Rust standard library only, a single HTML file with no build step, and a separate Office in Python standard library. Please keep it that way unless there is a strong reason.

```bash
make check     # fmt-check + clippy (-D warnings) + tests + page-script syntax check
make e2e       # terminals end-to-end: over HTTP/WebSocket and in headless Chrome (CI runs both)
make run       # serve ~/dev on :8765   (make help lists every target)
```

- **UI work:** `make run`, then open `/?demo` (or `/?demo&mode=fun`) to iterate with fake data. `make js-check` syntax-checks the page script. Respect `prefers-reduced-motion`.
- **Terminals** are security-sensitive: keep them opt-in, keep the token out of every API response, and add a case to `scripts/e2e-terminals.mjs` for anything that touches authorisation. Read [SECURITY.md](SECURITY.md) first. The e2e scripts use a throw-away `HOME` and `WT_TOKEN_FILE`, never your real token.
- **Server work:** keep it dependency-free and loopback-only. OS-specific code belongs behind `src/platform/` (Linux uses `/proc`; macOS uses `libproc`, Mach and `sysctl`), and both Linux and macOS must keep building. A feature may be Linux-only when the OS has no equivalent (as with priority control), but the API/UI must say it is unavailable instead of fabricating zeros. Anything that reads files or accepts input must validate its path/headers (see `preview` and `serve`).
- **Screenshots** in `docs/img/` are generated from the demo data (never from real projects) with `make screenshots` (overview dark/light, arena and the session drawer).
- **Office** (`office/`): Python standard library only, no build step. `make office-demo` runs it with fictional data, `make office-test` runs its tests and `make office-e2e` drives it in a real Chrome (needs playwright; set `PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs` if it is not installed here). Its pictures come from `make office-screenshots`.
- **Hook work:** test `install-hooks.py` against a throw-away directory and a fake `HOME` rather than your real settings: `HOME=$(mktemp -d) make hooks CONFIG_DIRS=$HOME/cfg` (create `cfg/` first).
- Open an issue before large changes. Commit messages in the imperative mood, small focused PRs.

The Office is currently Linux-only: its test that reads `/proc` is skipped on macOS, and the macOS CI runs the core checks and core end-to-end tests. Do not treat a skipped Office test as macOS Office support.

By contributing you agree your work is released under the MIT License.
