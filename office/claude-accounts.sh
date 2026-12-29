# Uma conta do Claude Code por pasta. Adicione ao ~/.bashrc ou ~/.zshrc:
#   source /caminho/para/wt-monitor/office/claude-accounts.sh
#
# O mapa fica em ~/.config/wt-monitor/accounts, uma linha por pasta:
#   ~/dev/acme = acme            (usa ~/.claude-acme)
#   ~/dev/acme/site = pessoal    (a pasta mais específica vence)
#   ~/dev/oss = default          (usa ~/.claude)
# Fora das pastas do mapa, o ambiente fica como está.

# Imprime a conta da pasta atual (nada quando ela não está no mapa).
claude_account() {
  _wt_map="${WT_ACCOUNTS_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/wt-monitor/accounts}"
  [ -r "$_wt_map" ] || return 0
  WT_PWD="$PWD" awk '
    BEGIN { pwd = ENVIRON["WT_PWD"]; home = ENVIRON["HOME"]; best = -1 }
    /^[ \t]*#/ { next }
    {
      i = index($0, "="); if (!i) next
      dir = substr($0, 1, i - 1); acc = substr($0, i + 1)
      gsub(/^[ \t]+|[ \t\r]+$/, "", dir); gsub(/^[ \t]+|[ \t\r]+$/, "", acc)
      if (dir == "~" || substr(dir, 1, 2) == "~/") dir = home substr(dir, 2)
      if (length(dir) > 1) sub(/\/+$/, "", dir)
      if (acc !~ /^[A-Za-z0-9_.-]+$/ || substr(dir, 1, 1) != "/") next
      if ((pwd == dir || dir == "/" || index(pwd, dir "/") == 1) && length(dir) > best) { best = length(dir); out = acc }
    }
    END { if (best >= 0) print out }' "$_wt_map"
}

claude() {
  _wt_acc="$(claude_account)"
  case "$_wt_acc" in
    "") command claude "$@" ;;
    default) (unset CLAUDE_CONFIG_DIR; command claude "$@") ;;
    *) CLAUDE_CONFIG_DIR="$HOME/.claude-$_wt_acc" command claude "$@" ;;
  esac
}
