# wt-monitor

Um pequeno painel local que mostra **o que cada um dos seus worktrees do Git está fazendo**: CPU, memória, threads, afinidade de CPU e — se você usa o [Claude Code](https://claude.com/claude-code) — no que cada sessão de agente está trabalhando e quando ela termina uma tarefa.

Um único binário, **sem dependências** (só a biblioteca padrão do Rust), para Linux e macOS. No Linux lê o `/proc`; no macOS usa `libproc`, Mach e `sysctl`. A interface é um único HTML embutido no binário.

> 🇬🇧 [Read in English](README.md)

| Visão geral (escuro) | Visão geral (claro) |
|---|---|
| ![visão geral](docs/img/overview.png) | ![visão geral, claro](docs/img/overview-light.png) |

| Detalhe da sessão: agentes, skill e quem fala com quem | Arena (o visual divertido) |
|---|---|
| ![sessão](docs/img/session.png) | ![arena](docs/img/arena.png) |

| Terminais iniciados pelo painel (opt-in), quatro lado a lado | Aba Prioridade (opt-in): nível de CPU, foco e limites de memória |
|---|---|
| ![terminais](docs/img/terminals.png) | ![prioridade](docs/img/priority.png) |

## Escritório: todas as contas e repositórios numa tela

Use **uma conta do Claude por repositório** e acompanhe todas juntas: agentes trabalhando, perguntas esperando você, conversas, alterações no código e o que os agentes fizeram no ClickUp.

![Escritório](docs/img/office.png)

| Código alterado em cada conversa | Contas por pasta |
|---|---|
| ![código](docs/img/office-code.png) | ![contas](docs/img/office-accounts.png) |

```bash
make office          # http://127.0.0.1:8770   (make office-demo para testar com dados fictícios)
make office-open     # uma vez por navegador: libera iniciar tarefas, terminais e a IDE
make office-install  # deixa rodando como serviço, iniciado no login
```

- **[Primeiros passos](docs/getting-started.pt-BR.md)**: instalar, conectar os agentes e acompanhar a primeira tarefa.
- **[Configurar uma conta por repositório](docs/accounts.pt-BR.md)**: um arquivo simples `pasta = conta`, e o `claude` troca sozinho.
- **[Guia do Escritório](docs/office.pt-BR.md)**: as telas, serviço, atalho na barra, configuração, VPS e container.

Terminais, uso da máquina, prioridade e a sua IDE também estão lá, fornecidos pelo wt-monitor. O Escritório é um serviço separado, opcional e, por enquanto, **só para Linux**. O restante desta página trata do painel wt-monitor.

## Recursos

- **Visão por worktree** – os processos são agrupados pelo diretório mais próximo que contém `.git` (arquivo nos worktrees ligados, pasta nos repositórios normais). Branch, status, CPU %, memória, threads e gráficos de 60 s; afinidade e último núcleo usado aparecem no Linux.
- **Agentes, skills e subagentes** – nos worktrees com Claude Code mostra quais agentes estão rodando (o principal e cada subagente em execução, com tipo e modelo), a **skill** em uso, a ferramenta em que cada subagente está e **quem fala com quem** (delegações, `SendMessage`, conclusões). Cada worktree recebe um status derivado: *trabalhando*, *aguardando você*, *ocioso* ou *no limite* (veja [Como o status é derivado](docs/architecture.md#status)).
- **Detalhe da sessão** – clique num worktree para abrir uma gaveta com abas: visão geral, agentes (topologia + conversa entre agentes), feed de atividade ao vivo (pedidos, mensagens do agente, ferramentas e resultados) e processos.
- **Dois visuais, um botão** – *Visão geral*, uma tabela densa no estilo dos painéis modernos (escuro e claro, segue o sistema), e *Arena*, em que cada worktree é um robozinho com seus subagentes ligados a ele e pacotes de mensagem viajando entre eles. Digita quando está ocupado, dorme quando está parado, comemora ao terminar uma tarefa e ganha XP/níveis. Respeita `prefers-reduced-motion`.
- **Abrir no seu editor** – a gaveta da sessão tem o botão *Abrir no code*, que abre o worktree no editor instalado na máquina (VS Code, Cursor, VSCodium, Windsurf ou Zed; ou o que `WT_EDITOR` indicar). Usa o mesmo token dos terminais, então exige `--terminals` ou `--control` (já ligados no `make install`).
- **Retomar uma sessão** – a gaveta da sessão tem o botão *Retomar sessão*, que abre um terminal novo e roda `claude --resume` na conversa mais recente do worktree, mesmo depois de o Claude ter encerrado. Exige os terminais habilitados.
- **Terminais (opt-in)** – abra terminais de verdade — um shell de login, ou o `claude` — dentro do painel, agrupados por worktree e exibidos 1, 2 ou 4 por vez. Só terminais **iniciados pelo painel** são gerenciados. Veja [Terminais](#terminais-opt-in).
- **Contenção de CPU** – cada worktree mostra quanto tempo passou *esperando por um core* (fila %), ao lado da pressão de CPU do sistema (PSI), com alerta quando um worktree é sufocado. Veja [Priorizar o trabalho](#priorizar-o-trabalho-cpu-e-memória).
- **Priorizar o trabalho (opt-in)** – dê prioridade alta ou baixa de CPU a um worktree, coloque um em **Foco** e limite ou proteja a memória dele, tudo reversível, para que uma tarefa prioritária não seja atrasada pelas outras. Nada é encerrado. Usa cgroup v2; veja abaixo.
- **Filtros, busca e fixados** – filtre por status, busque por worktree, branch, agente ou skill (`Ctrl K`) e marque com ★ os worktrees que importam; eles ficam no topo mesmo sem processos.
- **Notificações do desktop** (via `notify-send` no Linux e `osascript` no macOS) para CPU/memória altas em um worktree, memória alta do sistema, **quando um agente termina uma tarefa** (com a última mensagem dele) e **quando um agente espera você**: um pedido de permissão ou uma pergunta sem resposta.
- **Barras de CPU por core**, memória do sistema e load.

### Suporte por sistema

| Área | Linux | macOS |
|---|---|---|
| Worktrees, processos, CPU, memória, agentes, transcripts e hooks | sim | sim |
| Terminais, abrir no editor e notificações do desktop | sim | sim |
| Fila de CPU, PSI e alertas de disputa | sim | não — exibidos como indisponíveis |
| Afinidade de CPU e último núcleo usado | sim | não — exibidos como indisponíveis |
| Controle de prioridade de CPU/memória | cgroup v2 | indisponível, sem substituto |
| Iniciar com o login (`make install`) | serviço de usuário do systemd | LaunchAgent do launchd |
| Escritório | sim | só Linux por enquanto |

## Como isso se diferencia?

O wt-monitor ocupa um lugar diferente de ferramentas como o [Orca](https://github.com/stablyai/orca) e o [Compozy](https://github.com/compozy/compozy). Elas são ambientes de trabalho e orquestradores: você roda seus agentes *dentro* delas (o Orca é um IDE desktop com um worktree por tarefa; o Compozy é um daemon dono das sessões, tarefas e automações). O wt-monitor é um **observador** leve:

- Ele acompanha os agentes que você **já roda**, em qualquer terminal, sem mudar o seu jeito de trabalhar.
- Ele mostra o que os agentes fazem (subagentes, skills, quem fala com quem) **ao lado do que a máquina faz** (CPU, memória e afinidade de CPU por worktree).
- É um único binário, sem dependências de Rust, sem requisições de rede e com o servidor só em loopback.
- Só é dono dos terminais que **ele mesmo inicia**, e só se você habilitar.

O que o painel deliberadamente **não** tenta ser (o [Escritório](docs/office.pt-BR.md), opcional, mostra diffs): editor, navegador embutido, revisor de diff, cliente SSH, aplicativo móvel ou agendador. Se você precisa disso, use uma ferramenta feita para isso; nada impede usar as duas (não testamos).

Esta comparação se baseia nos READMEs e na documentação públicos dos projetos em outubro de 2026. Se algo estiver desatualizado, [abra uma issue](https://github.com/patrezelopes/wt-monitor/issues).

## Início rápido

Primeira vez aqui? O **[guia de primeiros passos](docs/getting-started.pt-BR.md)** vai da instalação até acompanhar a primeira tarefa, com imagens. A versão curta:

Requisitos: Linux ou macOS, Rust (`cargo`) e `git`. Para as notificações do desktop, o Linux usa `notify-send` (pacote `libnotify-bin`); o macOS usa o `osascript` do sistema.

```bash
git clone https://github.com/patrezelopes/wt-monitor && cd wt-monitor
make run                                # monitora ~/dev na porta 8765
make run ROOT=~/code PORT=9000          # ou escolha a pasta raiz e a porta
```

Abra <http://127.0.0.1:8765> (`make open`). Para ver a interface com dados fictícios, acrescente `?demo` — por exemplo <http://127.0.0.1:8765/?demo&mode=fun>.

Tudo é um alvo do `make` — veja [Alvos do make](#alvos-do-make) ou rode `make help`.

### Iniciar com o Ubuntu (serviço de usuário do systemd, só Linux)

```bash
make install            # compila, instala em ~/.local/bin e ativa + inicia o serviço de usuário
make status             # está rodando?   (make logs para acompanhar os logs)
make linger             # opcional: sobe no boot, antes do login
```

`make install ROOT=~/code PORT=9000` grava outra raiz/porta na unit. Para remover: `make uninstall`.

### macOS

O painel, os terminais, as notificações e o editor funcionam no macOS. Para rodar em primeiro plano, use `make run` (acrescente `TERMINALS=1` para habilitar os terminais) e `make open`. O `make install` instala o binário e um **LaunchAgent do launchd** que inicia o painel quando você entra no sistema, com os terminais habilitados por padrão (use `TERMINALS=` para desligar). Use `make status`, `make logs`, `make restart` e `make uninstall` para gerenciar. O agente fica em `~/Library/LaunchAgents/wt-monitor.plist`; os logs ficam em `~/Library/Logs/wt-monitor.log` e `wt-monitor.err.log`. O LaunchAgent inicia no login, não antes do login, e o Escritório não é suportado no macOS.

O `make install` também aceita `ROOT=`, `PORT=` e `PREFIX=`; `CONTROL=` não tem efeito no macOS. O LaunchAgent usa o domínio `gui/<uid>` do launchd por padrão; use `LAUNCHCTL_DOMAIN=user/<uid>` se instalar a partir de uma sessão sem interface gráfica.

Fila de CPU, PSI, afinidade e controle de prioridade são exclusivos do Linux. A API manda `null` para os sensores que não existem e o painel explica isso em vez de mostrar zero. `--control` é aceito, mas informa que o controle de prioridade está indisponível; nada é alterado no sistema.

## Notificações dos agentes (hook do Claude Code)

O Claude Code pode rodar um comando quando um agente termina de responder (o hook `Stop`). O `hook/wt-agent-hook` envia a última mensagem do agente ao painel, que a exibe e dispara uma notificação.

```bash
make hooks                              # todas as pastas ~/.claude e ~/.claude-*  (idempotente)
make hooks CONFIG_DIRS=~/.claude        # ou só as pastas indicadas
make hook-test                          # evento falso de "tarefa concluída", para ver funcionando
make hooks-uninstall                    # remove o hook
```

O script é copiado para `~/.local/bin/wt-agent-hook` e um hook `Stop` é adicionado a cada `settings.json`, com backup `settings.json.bak-wt-monitor` antes. Sessões do Claude já abertas podem precisar ser reiniciadas. Se o painel estiver fora do ar, o hook sai em silêncio e nunca bloqueia o agente. Veja [docs/agent-hook.md](docs/agent-hook.md).

## Configuração

Linha de comando: `wt-monitor [raiz=~/dev] [porta=8765] [--terminals] [--control]` (ou `ROOT=`/`PORT=`/`TERMINALS=1`/`CONTROL=1` com `make`). `wt-monitor --print-token` imprime o token de autorização dos terminais (criando-o se preciso) e sai. As configurações são variáveis de ambiente (use `Environment=` na unit do systemd):

| Variável | Padrão | Significado |
|---|---|---|
| `WT_CPU_PCT` | `300` | Limite de CPU por worktree (100 = um core) |
| `WT_CPU_SECS` | `20` | Segundos acima do limite de CPU antes de alertar |
| `WT_MEM_GB` | `4` | Limite de memória por worktree (soma do RSS) |
| `WT_SYS_MEM_PCT` | `90` | Limite de uso de memória do sistema |
| `WT_WAIT_PCT` | `30` | Só Linux. Limite do alerta de fila: % do tempo pronto de um worktree gasto esperando por um core |
| `WT_WAIT_SECS` | `15` | Só Linux. Segundos acima desse limite antes de alertar |
| `WT_TERMINALS` | _(desligado)_ | `1` habilita os terminais, igual a `--terminals` |
| `WT_CONTROL` | _(desligado)_ | Só Linux. `1` habilita o controle de prioridade, igual a `--control` |
| `WT_EDITOR` | o primeiro de `code`, `cursor`, `codium`, `windsurf`, `zed` encontrado | Comando do editor do botão *Abrir no…* da gaveta, ex.: `cursor` ou `code --new-window` |
| `WT_NOTIFY_CMD` | _(desligado)_ | Comando de shell executado a cada notificação, ex.: para repassá-la ao Home Assistant. Veja [Notificações externas](#notificações-externas-home-assistant-alexa) |
| `WT_NOTIFY_EVENTS` | _(todos)_ | Eventos repassados ao `WT_NOTIFY_CMD`, separados por vírgula: `ask`, `done`, `cpu`, `wait`, `mem`, `sysmem` |
| `WT_TOKEN_FILE` | `$XDG_CONFIG_HOME/wt-monitor/token`, senão `~/.config/wt-monitor/token` | Onde fica o token dos terminais (modo `0600`) |

Cada alerta dispara uma vez, rearma quando o valor volta ao normal e espera pelo menos 2 minutos antes de repetir. O hook respeita `WT_PORT` se você mudou a porta.

### Notificações externas (Home Assistant, Alexa)

O wt-monitor não faz requisições de rede por conta própria. Para receber notificações em outro lugar (Home Assistant, um anúncio na Alexa, o celular), defina `WT_NOTIFY_CMD`: ele é executado com `sh -c` junto com cada notificação do desktop, com `WT_EVENT` (`ask` quando um agente espera sua resposta ou permissão, `done`, `cpu`, `wait`, `mem`, `sysmem`), `WT_WORKTREE`, `WT_TITLE`, `WT_BODY` (texto puro), `WT_URGENT` (`0`/`1`) e `WT_NOTIFY_JSON` (tudo isso num objeto JSON) no ambiente. Roda em segundo plano e é interrompido após 10 s; falhas vão para o log do serviço. O comando vem só do ambiente.

`WT_EVENT=wait` só acontece no Linux, onde a fila de CPU é medida.

Para o Home Assistant, [`contrib/home-assistant`](contrib/home-assistant) tem um [passo a passo](contrib/home-assistant/README.pt-BR.md), um script que faz POST do JSON num webhook e uma automação que anuncia num Echo pelo [Alexa Media Player](https://github.com/alandtse/alexa_media_player):

```bash
install -m755 contrib/home-assistant/wt-notify-ha.sh ~/.local/bin/
echo 'http://homeassistant.local:8123/api/webhook/<seu-webhook-id>' > ~/.config/wt-monitor/ha-webhook
chmod 600 ~/.config/wt-monitor/ha-webhook
systemctl --user edit wt-monitor   # adicione: [Service] Environment=WT_NOTIFY_CMD=%h/.local/bin/wt-notify-ha.sh WT_NOTIFY_EVENTS=ask
```

Parâmetros de URL: `?mode=sober|fun|term` (`term` só com os terminais habilitados), `?theme=dark|light`, `?layout=1|2|4` (painéis de terminal lado a lado), `?demo` e, com `?demo`, também `?open=<nome do worktree>&tab=agents|activity|procs|overview|prio`; `?demo&mode=term&layout=4` mostra terminais simulados.

## Terminais (opt-in)

O painel pode abrir terminais por conta própria. Isso vem **desligado por padrão**: permite que uma página web inicie shells como você, então leia antes o [SECURITY.md](SECURITY.md).

```bash
make run TERMINALS=1          # ou: wt-monitor --terminals   (WT_TERMINALS=1 também funciona)
make install                  # Linux: serviço do systemd (terminais+controle LIGADOS); macOS: LaunchAgent (terminais LIGADOS)
make install TERMINALS=       # igual, sem os terminais (CONTROL= desliga o controle no Linux)
make open-terminals           # abre o painel com o token de uso único no link
```

No macOS o `make install` cria um LaunchAgent; rode `make open-terminals` depois para autorizar o navegador.

Um segredo aleatório de 256 bits é criado no primeiro uso em `~/.config/wt-monitor/token` (modo `0600`) e nunca é devolvido pela API. O `make open-terminals` abre `http://127.0.0.1:8765/#token=…` uma vez; o navegador guarda o token (o fragmento nunca é enviado ao servidor) e o link some da barra de endereço. Sem o token, a aba *Terminais* explica como obtê-lo e os botões ficam desativados.

- **Aba "Terminais"**: escolha um worktree e clique em *Novo terminal* (um shell de login naquele worktree, então valem o seu `PATH`, o `nvm` e a troca de conta por pasta; usa `/bin/bash` no Linux ou `/bin/zsh` no macOS quando `$SHELL` não está definido, como nos serviços de usuário do systemd) ou *Novo Claude* (o mesmo shell, com `claude` já digitado). A gaveta da sessão tem os mesmos dois botões, mais *Retomar sessão*, que roda `claude --resume <id>` na transcrição mais recente do worktree.
- **Conjuntos**: os terminais ficam agrupados por worktree em abas; o seletor `1 / 2 / 4` mostra essa quantidade lado a lado. Fechar uma aba encerra o grupo de processos do terminal.
- **Copiar e colar**: com texto selecionado, Ctrl+C copia (sem seleção continua sendo `^C`); Ctrl+Shift+C sempre copia e Ctrl+Shift+V cola. O botão *Copiar* no topo de cada painel copia a seleção, ou o terminal inteiro quando nada está selecionado. Se o programa captura o mouse (Claude Code, `vim`, `htop`), segure **Shift** ao arrastar para selecionar.
- **Reconexão**: os terminais vivem no servidor, não na página. Recarregue ou reabra o navegador e eles voltam com os últimos 256 KB de saída; os encerrados continuam listados por 10 minutos com o código de saída. No máximo 16 ao mesmo tempo.
- Só terminais **iniciados pelo painel** são gerenciados; ele nunca se conecta a terminais que você abriu em outro lugar.

O PTY e o WebSocket são implementados só com a biblioteca padrão (sem crates); o emulador de terminal é o [xterm.js](vendor/xterm/README.md), embutido no binário.

## Alvos do make

`make` sem argumentos mostra esta lista. Variáveis que você pode sobrescrever: `ROOT` (padrão `~/dev`), `PORT` (`8765`), `PREFIX` (`~/.local`), `TERMINALS` / `CONTROL` (`1` habilita o recurso opt-in correspondente), `CONFIG_DIRS` (pastas de config do Claude para o hook; padrão: todas).

| Alvo | O que faz |
|---|---|
| `make build` | Compila o binário otimizado |
| `make run` | Roda em primeiro plano em `ROOT`/`PORT` (`TERMINALS=1` habilita os terminais) |
| `make open-terminals` | Abre o painel com o token de uso único dos terminais no link |
| `make open-control` | Só Linux. O mesmo link: os controles de prioridade usam o mesmo token |
| `make open` | Abre o painel no navegador padrão |
| `make test` | Testes unitários |
| `make fmt` / `make fmt-check` | Formata / confere a formatação |
| `make lint` | `clippy`, avisos viram erros |
| `make js-check` | Confere a sintaxe do script da página (precisa do `node`) |
| `make check` | `fmt-check`, `lint`, `test`, `js-check`, testes do Escritório (o teste que lê `/proc` é pulado fora do Linux) e, no macOS, a geração do LaunchAgent |
| `make e2e` | Testes de ponta a ponta dos terminais, do controle de prioridade (move processos reais entre cgroups e os restaura) e num Chrome headless de verdade (o CI roda `check` e `e2e`; o teste de controle é ignorado onde os cgroups não são delegados) |
| `make install` | Compila, instala em `PREFIX/bin` e inicia o serviço de usuário: systemd no Linux, LaunchAgent no macOS. Terminais vêm LIGADOS a menos que `TERMINALS=`; no Linux o controle de prioridade também vem ligado |
| `make uninstall` | Para e remove o serviço e o binário |
| `make restart` / `status` / `logs` | Gerencia o serviço (`logs` acompanha o `journalctl` no Linux ou segue `~/Library/Logs/wt-monitor*.log` no macOS) |
| `make linger` | Só Linux. Sobe o serviço no boot, antes do login |
| `make hooks` | Instala o hook `Stop` do Claude Code (faz backup de cada `settings.json`) |
| `make hooks-uninstall` | Remove o hook |
| `make hook-test` | Envia um evento falso de "tarefa concluída" ao painel em execução |
| `make screenshots` | Regenera `docs/img/*.png` com os dados de demonstração (precisa do Chrome) |
| `make clean` | Remove os artefatos de build |

## Priorizar o trabalho (CPU e memória)

Duas partes, com riscos bem diferentes:

**Medir a contenção (sempre ligado, só leitura).** O painel mostra quando um worktree está *esperando* por um core: a parte do tempo pronto-para-rodar que ele passou na fila do escalonador (`/proc/<pid>/schedstat`, somando as threads de cada processo), exibida como **fila %** em cada linha e na gaveta, além da **pressão de CPU** do sistema (PSI, `/proc/pressure/cpu`) num cartão. Um worktree que espera demais (`WT_WAIT_PCT`, `WT_WAIT_SECS`) dispara o alerta *CPU disputada*. Se você só quer saber *quem está sufocando quem*, isto basta.

As duas partes são exclusivas do Linux. No macOS esses sensores não existem; os campos ficam `null`, a interface explica que estão indisponíveis e nenhum alerta de disputa é disparado.

**Agir sobre isso (opt-in, `--control`).** A aba *Prioridade* da gaveta muda como o kernel divide a máquina, usando cgroup v2 na fatia que o seu usuário já controla (`user@UID.service`, onde o systemd delega `cpu` e `memory`):

| Controle | O que faz | Reversível |
|---|---|---|
| **Prioridade de CPU** baixa / normal / alta | `cpu.weight` 25 / 100 / 400. Só pesa quando os cores estão disputados; com CPU sobrando ninguém é freado. | sim, na hora |
| **Foco** | Um worktree recebe peso 1000 e todos os outros 20, até você desligar. | sim, um clique |
| **Limite de memória** (suave) | `memory.high`: ao passar, o kernel freia o worktree e empurra as páginas dele para o swap. **Nada é encerrado**; o painel nunca define `memory.max`. | sim |
| **Proteger memória** | `memory.low`: sob pressão, o kernel tira memória dos outros primeiro. | sim |

```bash
make run CONTROL=1        # ou: wt-monitor --control   (WT_CONTROL=1 também funciona)
make install              # o serviço já vem com ele LIGADO (CONTROL= desliga)
make open-control         # o mesmo link com token dos terminais
```

Como funciona e o que saber:

- Cada worktree que precisa de um ajuste diferente do padrão ganha o próprio cgroup (`wtm-<hash>`), ao lado do `app.slice`, e compete com os seus outros aplicativos em pé de igualdade. Os processos são movidos para lá a cada segundo (os novos também) e **devolvidos ao cgroup de onde vieram** quando você volta ao normal. Um worktree em *normal* e sem limites não tem cgroup nenhum.
- **Limites de memória só contam a memória alocada depois que o processo entra no cgroup**: o que ele já usa não é cobrado do grupo novo. Os terminais abertos pelo painel são colocados no grupo *antes* de qualquer comando rodar, então eles e tudo o que iniciarem ficam limitados desde o primeiro byte. Para processos que já estavam rodando, o limite vale para o crescimento futuro deles.
- Processos movidos para fora de um escopo do systemd (por exemplo, uma aba do GNOME Terminal) deixam de estar nesse escopo enquanto estão priorizados; voltam quando você retorna ao normal. Reiniciar o painel zera todas as prioridades (processos que não puderem ser devolvidos ficam num grupo próprio, com pesos neutros, até terminarem).
- Exige cgroup v2 com `cpu` e `memory` delegados ao seu usuário (o padrão no Ubuntu/Fedora atuais com sessão systemd de usuário). Caso contrário, a aba explica por que está indisponível e nada é alterado. O `memory.low` precisa ainda da opção de montagem `memory_recursiveprot` (o systemd a ativa por padrão).
- Cada mudança exige o mesmo token dos terminais; veja o [SECURITY.md](SECURITY.md).

## Exemplos de skills e agentes

A pasta [`examples/`](examples/README.md) traz versões genéricas, prontas para copiar, de três papéis que combinam com este painel: **PO intake** (pedido → spec → tarefas), **Agile coach** (o único papel dono do board de tarefas) e **Orquestração de agentes** (implementadores em paralelo, um worktree cada, mais revisores e QA). Copie para `.claude/skills` e `.claude/agents`; ao rodá-los, o painel mostra a skill e os subagentes. Os arquivos estão em inglês.

## Um worktree por conjunto de cores

Isso é exclusivo do Linux (`taskset` e a fixação de CPUs por cgroup não têm equivalente no macOS aqui).

O painel mostra a afinidade; configurá-la é uma linha, e os processos filhos herdam (para *priorizar* em vez de fixar, veja acima):

```bash
cd ~/dev/wt-a && taskset -c 0,1 claude
cd ~/dev/wt-b && taskset -c 2,3 claude
# ou com cgroup:  systemd-run --user --scope -p AllowedCPUs=2-3 bash -c 'cd ~/dev/wt-b && claude'
```

Ferramentas de build dimensionam seus workers pelo total de CPUs da máquina, não pela afinidade — limite-as também (`make -j2`, `jest --maxWorkers=2`).

## Segurança e privacidade

- Os terminais e o controle de prioridade, quando habilitados, são protegidos por um token que a API nunca expõe, verificações de `Origin`/`Host` e um conjunto fechado de comandos — detalhes e modelo de ameaças no [SECURITY.md](SECURITY.md).
- Escuta **somente em 127.0.0.1** e rejeita qualquer cabeçalho `Host` diferente de `127.0.0.1:<porta>` / `localhost:<porta>` (proteção contra DNS rebinding).
- `POST /event` exige o cabeçalho `X-WT: 1`, que força um preflight de CORS; outras páginas abertas no navegador não conseguem injetar eventos falsos.
- O preview e as telas de agentes leem as transcrições do Claude Code (e as dos subagentes) em `~/.claude*/projects/` **apenas de worktrees dentro da raiz monitorada**; o caminho pedido é validado e nunca vira leitura de arquivo arbitrário. Transcrições podem ter conteúdo sensível — o preview é tão privado quanto a sua interface de loopback.
- Fixados e XP ficam no `localStorage` do navegador; nada é enviado para fora.
- Os detalhes vêm de `/proc/<pid>/{cwd,stat,status,cmdline}` no Linux e de `libproc`, Mach e `sysctl` no macOS. No macOS só entram processos do seu usuário; nos dois casos você só vê processos que tem permissão para inspecionar.

## Como funciona

Veja [docs/architecture.md](docs/architecture.md).

## Limitações

Linux e macOS. Controle de prioridade, fila de CPU, PSI, afinidade e fixação de CPUs são exclusivos do Linux. No macOS a memória disponível é estimada a partir das páginas livres e inativas, então o percentual não é diretamente comparável ao `MemAvailable` do Linux. O controle de prioridade exige cgroup v2 com `cpu` e `memory` delegados ao seu usuário e não consegue limitar a memória que um processo já alocou. Os terminais executam o seu shell de login e são limitados a 16; não se conectam a sessões que você iniciou em outro lugar. A memória é a soma do RSS, então páginas compartilhadas entre processos são contadas mais de uma vez. A detecção de tarefas usa o hook `Stop` do Claude Code, que dispara após *toda* resposta concluída, não só em tarefas longas. A detecção de agentes, skills e *aguardando você* é **inferida dos arquivos de transcrição** (o formato não é uma API estável) e é uma heurística de melhor esforço. A interface usa Inter / JetBrains Mono quando instaladas e cai para as fontes do sistema; não faz nenhuma requisição de rede. As notificações do macOS podem ser silenciadas nos Ajustes do Sistema; o painel não exige permissão de notificação para funcionar. O Escritório ainda não é suportado no macOS.

## Contribuir e licença

PRs são bem-vindos — veja o [CONTRIBUTING.md](CONTRIBUTING.md). Licença [MIT](LICENSE). As mudanças estão no [CHANGELOG](CHANGELOG.md); o código de terceiros que embutimos (xterm.js) está em [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
