# Systemd user service (included by the top-level Makefile only on Linux).

install: linux-only build ## Build, install and enable+start the user service (Linux; terminals+control ON)
	install -d $(BIN) $(UNIT_DIR)
	install -m755 target/release/wt-monitor $(BIN)/wt-monitor.new
	mv $(BIN)/wt-monitor.new $(BIN)/wt-monitor
	sed -e 's|@BIN@|$(BIN)|' -e 's|@ROOT@|$(ROOT)|' -e 's|@PORT@|$(PORT)|' -e 's|@FLAGS@|$(INSTALL_FLAGS)|' contrib/$(SERVICE).in > $(UNIT_DIR)/$(SERVICE)
	systemctl --user daemon-reload
	systemctl --user enable $(SERVICE)
	systemctl --user restart $(SERVICE)
	@echo "wt-monitor running at http://127.0.0.1:$(PORT) (watching $(ROOT))"
	@echo "Agent notifications: make hooks   |   start before login: make linger"
	@if [ -n "$(INSTALL_TERMINALS)$(INSTALL_CONTROL)" ]; then echo "Opt-in features ENABLED:$(INSTALL_FLAGS). Open once with: make open-terminals (the token is shared)"; fi
	@if [ -n "$(INSTALL_CONTROL)" ]; then echo "Priority control is ON: restarting the service resets every priority to normal."; fi
	@echo "To install without them: make install TERMINALS= CONTROL="

uninstall: linux-only ## Stop and remove the service and binary (hooks: make hooks-uninstall)
	-systemctl --user disable --now $(SERVICE)
	rm -f $(UNIT_DIR)/$(SERVICE) $(BIN)/wt-monitor
	systemctl --user daemon-reload
	@echo "Removed. The Claude Code hook is separate: make hooks-uninstall"

restart: linux-only ## Restart the service
	systemctl --user restart $(SERVICE)

status: linux-only ## Show the service status (Linux)
	systemctl --user status $(SERVICE) --no-pager

logs: linux-only ## Follow the service logs
	journalctl --user -u $(SERVICE) -n 50 -f
