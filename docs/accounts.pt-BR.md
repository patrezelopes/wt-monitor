# Uma conta do Claude por repositório

> 🇬🇧 [Read in English](accounts.md)

Trabalha com a conta da empresa num repositório e com a pessoal em outro? Aqui cada pasta usa a sua conta do Claude Code, sem sair e entrar de novo, e uma tela única mostra as conversas de todas.

![Contas por pasta](img/office-accounts.png)

## Como funciona

O Claude Code guarda login, configurações e conversas numa pasta. A variável `CLAUDE_CONFIG_DIR` escolhe qual. Com uma pasta por conta, elas convivem na mesma máquina:

| Conta | Pasta |
|---|---|
| `default` (padrão) | `~/.claude` |
| `acme` | `~/.claude-acme` |
| `pessoal` | `~/.claude-pessoal` |

## Configurar

**1. Diga qual conta cada pasta usa**, em `~/.config/wt-monitor/accounts`:

```
# pasta = conta
~/dev/acme = acme
~/dev/pessoal = pessoal
~/dev/acme/site = pessoal
~/dev/oss = default
```

A regra vale para as subpastas e a pasta mais específica vence: `~/dev/acme/site` usa `pessoal`, o resto de `~/dev/acme` usa `acme`. O nome da conta aceita letras, números, `.`, `_` e `-`.

**2. Ative a troca no terminal**, acrescentando ao `~/.bashrc` (ou `~/.zshrc`):

```bash
source ~/caminho/para/wt-monitor/office/claude-accounts.sh
```

Abra um terminal novo. A partir daí, `claude` escolhe a conta pela pasta em que você está. Fora do mapa, nada muda.

**3. Entre em cada conta uma vez:**

```bash
cd ~/dev/acme && claude auth login
cd ~/dev/pessoal && claude auth login
```

**4. Confira:**

```bash
cd ~/dev/acme
claude_account        # acme
claude auth status    # a conta conectada
```

No [Escritório](office.pt-BR.md), **Contas por pasta** mostra o mapa e as contas usadas de verdade. Em laranja ficam as pastas com conversas abertas numa conta diferente da que o mapa pede.

## Bom saber

- **Worktrees fora do repositório** (em `/tmp`, por exemplo) precisam de uma linha própria no mapa. Dentro do repositório, já estão cobertos.
- **Outros programas:** a troca é uma função do shell. Um editor ou script que execute o `claude` diretamente precisa definir `CLAUDE_CONFIG_DIR` por conta própria.
- **Configurações são por conta:** skills, regras e hooks globais de `~/.claude` não aparecem nas outras. O `make hooks` instala o hook do wt-monitor em todas.
- **Já tem outra troca no `.bashrc`?** Use só uma. Dentro das pastas do mapa, esta função vence a variável já definida.
- **Conversas antigas** ficam na conta em que foram abertas.
