# Escritório

> 🇬🇧 [Read in English](office.md)

Uma tela para todos os seus agentes do Claude Code, de todas as contas e repositórios: iniciar tarefas, responder, ver quem espera você, o que mudou no código e o que foi feito no board.

![Escritório](img/office.png)

É um serviço separado do painel wt-monitor, em `office/`. Precisa de Python 3.9 ou mais novo e git, sem mais nada para instalar. Sozinho ele **só lê**. Terminais, dados da máquina, prioridade e editor vêm do wt-monitor desta máquina, que também decide quem pode agir. Nenhum dos dois faz requisições para fora.

O Escritório é, por enquanto, **exclusivo do Linux**: a detecção de sessões abertas lê `/proc`, e a instalação como serviço usa systemd.

## Usar

```bash
make office          # http://127.0.0.1:8770
make office-demo     # o mesmo, com dados fictícios
make office-open     # abre com o token do wt-monitor: libera terminais, tarefas, prioridade e editor
make office-install  # deixa rodando como serviço de usuário do systemd
```

Para usar uma conta do Claude por repositório, veja [Uma conta por repositório](accounts.pt-BR.md).

Basta abrir o Escritório com o token: o botão **wt-monitor** leva a permissão para o outro painel, sem precisar do `make open-terminals`.

### Como serviço

`make office-install` cria o `wt-office.service`, separado do `wt-monitor.service`. Ele inicia quando você faz login e reinicia se falhar.

```bash
systemctl --user status wt-office      # está rodando?
systemctl --user restart wt-office     # depois de mudar o código ou trocar de branch
journalctl --user -u wt-office -f      # logs
make office-uninstall                  # para e remove
```

`make status`, `make logs` e `make restart` são só do wt-monitor.

Ao contrário do wt-monitor, que é instalado como binário, o Escritório roda direto da pasta do repositório. Se você mover a pasta, rode `make office-install` de novo no lugar novo. Se trocar de branch, ele usa o código dessa branch.

### Atalho na barra do Ubuntu

Abre o Escritório numa janela própria do Chrome, já com o token do wt-monitor, e inicia os dois serviços se estiverem parados. Precisa dos dois serviços instalados (`make install` e `make office-install`) e do `curl`. Rode na pasta do repositório:

```bash
mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons
cp contrib/wt-office.png ~/.local/share/icons/

cat > ~/.local/bin/wt-office-open <<'EOF'
#!/bin/sh
systemctl --user start wt-monitor.service wt-office.service
i=0
until curl -s -o /dev/null http://127.0.0.1:8770/ || [ $i -ge 20 ]; do i=$((i+1)); sleep 0.5; done
exec google-chrome --profile-directory=Default \
  --app="http://127.0.0.1:8770/#monitor=$("$HOME/.local/bin/wt-monitor" --print-token)"
EOF
chmod +x ~/.local/bin/wt-office-open

cat > ~/.local/share/applications/wt-office.desktop <<EOF
[Desktop Entry]
Type=Application
Name=Escritório
Exec=$HOME/.local/bin/wt-office-open
Icon=$HOME/.local/share/icons/wt-office.png
Terminal=false
Categories=Development;
StartupWMClass=chrome-127.0.0.1__-Default
EOF
```

Depois procure **Escritório** nos aplicativos, clique com o botão direito e escolha a opção de fixar na barra.

- **Perfil do Chrome:** para usar outro, troque `Default` nos dois arquivos. No `StartupWMClass`, espaços viram `_`: `Profile 8` fica `chrome-127.0.0.1__-Profile_8`.
- **Outra porta:** troque `8770` no `wt-office-open`.

## As telas

O botão no topo, **wt-monitor | Escritório**, alterna entre os dois painéis e aparece nos dois. Eles são independentes: se o outro estiver desligado, um aviso mostra como ligar.

- **Escritório:** cada agente senta na sala da sua etapa. Quem fez uma pergunta espera ao lado da sua mesa, com bolinha laranja; quem terminou de responder fica ali com bolinha cinza por 6 horas. Clique em alguém para ler a conversa.
- **Conversas:** ficam na lista da esquerda, por repositório, com a conta de cada um. A busca aceita título, branch e código do card.
- **Código:** arquivos alterados no worktree da conversa em relação à branch principal, commitados ou não. Dá para trocar de worktree no topo e abri-lo na sua IDE.
- **Board:** cards que os agentes leram ou alteraram e a lista do que fizeram.
- **Terminais:** os mesmos do wt-monitor, 1, 2 ou 4 lado a lado.
- **Máquina:** CPU, fila, memória e processos por worktree, prioridade, foco, limites de memória, tarefas concluídas e alertas.
- **Nova tarefa:** abre um terminal na pasta escolhida e inicia o Claude com a conta dela. Sem o token, monta o comando para você colar.

### Conversar com um agente

O rodapé da conversa muda conforme a situação dela:

| Situação | O que aparece |
|---|---|
| Aberta num terminal do painel | Um campo para escrever ao agente |
| Esperando uma escolha ou permissão | Um botão que leva ao terminal dela |
| Encerrada | **Retomar aqui**: continua com o mesmo histórico e a mesma conta |
| Aberta em outro terminal | Um aviso. Feche-a lá com `/exit` para retomar por aqui |

![Terminais](img/office-terminals.png)

![Máquina](img/office-machine.png)

![Código](img/office-code.png)

### ClickUp e outros boards

Quem cuida dos cards é o orquestrador de cada projeto, com a conexão que ele já tem. O Escritório não pede token nem acessa o board: reconhece nas conversas as chamadas às ferramentas MCP (ClickUp, Linear, Jira, Trello, Asana) e às bridges HTTP do ClickUp com rotas `/po/tasks/<id>/<ação>`. Por isso o status exibido é o último que um agente viu ou gravou, e mudanças feitas por pessoas direto no board não aparecem.

![Board](img/office-board.png)

### Em que sala cada agente aparece

Vale o nome do agente (`subagent_type`): `review`/`revis` vai para Revisão; `qa`/`test`, para QA; `product`, `plan`, `spec` e parecidos, para Planejamento; `deploy`/`release`, para Entrega; os demais, para Implementação.

## Configuração

| Opção | Variável | Padrão | O que faz |
|---|---|---|---|
| `--port` | `WT_OFFICE_PORT` | `8770` | Porta |
| `--bind` | `WT_OFFICE_BIND` | `127.0.0.1` | Endereço. Fora do loopback, o token é obrigatório |
| `--home` | `WT_OFFICE_HOME` | sua home | Onde procurar `.claude` e `.claude-*` (na variável, separe por `:`) |
| `--days` | `WT_OFFICE_DAYS` | `14` | Idade máxima das conversas |
| `--accounts-file` | `WT_ACCOUNTS_FILE` | `~/.config/wt-monitor/accounts` | Mapa de contas |
| `--monitor-port` | `WT_PORT` | `8765` | Porta do wt-monitor, para o botão de troca |
| `--token-file` | `WT_OFFICE_TOKEN_FILE` | `~/.config/wt-monitor/office-token` | Token, criado no primeiro uso |
| `--require-token` | | desligado | Exige o token também em loopback |

## Em uma VPS ou container

O Escritório precisa rodar na máquina onde os agentes rodam, porque lê as conversas e os repositórios do disco.

**VPS:** o mais seguro é deixá-lo em loopback e abrir um túnel, com a mesma porta nos dois lados:

```bash
ssh -L 8770:127.0.0.1:8770 usuario@servidor
```

Para usar terminais e editor pelo túnel, o wt-monitor também precisa estar rodando no servidor. Para o botão que leva a ele, acrescente `-L 8765:127.0.0.1:8765`.

**Container:** mostra conversas, código e board; as abas Terminais e Máquina ficam indisponíveis, porque o wt-monitor só atende na própria máquina. Monte tudo no mesmo caminho e em modo leitura. Monte só a pasta `projects` de cada conta, porque a credencial do Claude fica ao lado dela.

```bash
docker build -t wt-office office
mkdir -p ~/.config/wt-monitor/office
docker run -d --name wt-office --user "$(id -u):$(id -g)" \
  -p 127.0.0.1:8770:8770 \
  -e WT_OFFICE_HOME="$HOME" -e WT_ACCOUNTS_FILE=/accounts \
  -v ~/.config/wt-monitor/office:/data \
  -v ~/.config/wt-monitor/accounts:/accounts:ro \
  -v ~/dev:"$HOME/dev":ro \
  -v ~/.claude-acme/projects:"$HOME/.claude-acme/projects":ro \
  -v ~/.claude-pessoal/projects:"$HOME/.claude-pessoal/projects":ro \
  wt-office
echo "http://127.0.0.1:8770/#token=$(cat ~/.config/wt-monitor/office/office-token)"
```

O arquivo `accounts` precisa existir antes; sem ele, tire as duas partes que o citam. Para expor na internet, use um proxy com HTTPS na frente: o serviço fala HTTP puro.

## Limitações

- O formato das conversas do Claude Code não é documentado. O status é deduzido e pode errar depois de uma atualização.
- Em container, pedidos de permissão não aparecem como "esperando você", só perguntas.
- Do wt-monitor, ficaram de fora a Arena e o tema claro.
- Um agente sem escrever nada há 15 minutos deixa de contar como trabalhando, mesmo que um comando longo ainda rode.
- Senhas e chaves com formato conhecido são escondidas nas conversas, e arquivos como `.env` e `*.pem` não têm o conteúdo exibido. É uma proteção extra, não uma garantia.
