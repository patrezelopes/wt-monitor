# launchd user agent (included by the top-level Makefile only on macOS).

LAUNCH_AGENTS     ?= $(HOME)/Library/LaunchAgents
LAUNCHD_LABEL     ?= wt-monitor
LAUNCHCTL_DOMAIN  ?= gui/$(shell id -u)
PLIST             := $(LAUNCH_AGENTS)/$(LAUNCHD_LABEL).plist
LOG_DIR           ?= $(HOME)/Library/Logs
MAC_TERMINALS_ARG = $(if $(INSTALL_TERMINALS),<string>--terminals</string>,)
SERVICE_PATH      := $(BIN):$(HOME)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin

launchd-render:
	install -d "$(LAUNCH_AGENTS)" "$(LOG_DIR)"
	sed -e 's|@BIN@|$(BIN)|' -e 's|@ROOT@|$(ROOT)|' -e 's|@PORT@|$(PORT)|' \
		-e 's|@TERMINALS_ARGS@|$(MAC_TERMINALS_ARG)|' -e 's|@LOGDIR@|$(LOG_DIR)|' \
		-e 's|@LABEL@|$(LAUNCHD_LABEL)|' -e 's|@PATH@|$(SERVICE_PATH)|' \
		contrib/wt-monitor.plist.in > "$(PLIST).new"
	plutil -lint "$(PLIST).new" >/dev/null
	mv "$(PLIST).new" "$(PLIST)"

install: build launchd-render ## Build, install and start as a LaunchAgent (macOS; terminals ON unless TERMINALS= is empty)
	install -d "$(BIN)"
	install -m755 target/release/wt-monitor "$(BIN)/wt-monitor.new"
	mv "$(BIN)/wt-monitor.new" "$(BIN)/wt-monitor"
	@launchctl bootout "$(LAUNCHCTL_DOMAIN)/$(LAUNCHD_LABEL)" >/dev/null 2>&1 || true
	launchctl bootstrap "$(LAUNCHCTL_DOMAIN)" "$(PLIST)"
	@echo "wt-monitor running at http://127.0.0.1:$(PORT) (watching $(ROOT))"
	@echo "Agent notifications: make hooks"
	@if [ -n "$(INSTALL_TERMINALS)" ]; then echo "Terminals ENABLED. Open once with: make open-terminals"; fi
	@echo "To install without terminals: make install TERMINALS="

uninstall: ## Stop and remove the LaunchAgent and binary (hooks: make hooks-uninstall)
	@launchctl bootout "$(LAUNCHCTL_DOMAIN)/$(LAUNCHD_LABEL)" >/dev/null 2>&1 || true
	rm -f "$(PLIST)" "$(BIN)/wt-monitor"
	@echo "Removed. The Claude Code hook is separate: make hooks-uninstall"

restart: ## Restart the LaunchAgent
	launchctl kickstart -k "$(LAUNCHCTL_DOMAIN)/$(LAUNCHD_LABEL)"

status: ## Show the LaunchAgent status
	launchctl print "$(LAUNCHCTL_DOMAIN)/$(LAUNCHD_LABEL)"

logs: ## Follow the wt-monitor LaunchAgent logs
	touch "$(LOG_DIR)/wt-monitor.log" "$(LOG_DIR)/wt-monitor.err.log"
	tail -n 50 -f "$(LOG_DIR)/wt-monitor.log" "$(LOG_DIR)/wt-monitor.err.log"

launchd-test: ## Check LaunchAgent rendering without loading it
	@set -e; tmp=$$(mktemp -d); trap 'rm -rf "$$tmp"' EXIT; \
	$(MAKE) -s --no-print-directory launchd-render LAUNCH_AGENTS="$$tmp" LOG_DIR="$$tmp" BIN="/tmp/fakebin" ROOT="/tmp/example root" PORT="8123"; \
	grep -q '<string>/tmp/fakebin/wt-monitor</string>' "$$tmp/$(LAUNCHD_LABEL).plist"; \
	grep -q '<string>/tmp/example root</string>' "$$tmp/$(LAUNCHD_LABEL).plist"; \
	grep -q '<string>--terminals</string>' "$$tmp/$(LAUNCHD_LABEL).plist"; \
	$(MAKE) -s --no-print-directory launchd-render LAUNCH_AGENTS="$$tmp" LOG_DIR="$$tmp" BIN="/tmp/fakebin" ROOT="/tmp/example root" PORT="8123" TERMINALS=; \
	! grep -q -- '--terminals' "$$tmp/$(LAUNCHD_LABEL).plist"

check: launchd-test

.PHONY: launchd-render launchd-test
