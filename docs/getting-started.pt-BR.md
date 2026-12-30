# Primeiros passos

> 🇬🇧 [Read in English](getting-started.md)

Da instalação até acompanhar a sua primeira tarefa.

São dois painéis, e você pode usar um ou os dois:

| Painel | Para que serve | Endereço |
|---|---|---|
| **wt-monitor** | CPU, memória e agentes por worktree, terminais e prioridade | <http://127.0.0.1:8765> |
| **Escritório** | Tarefas, conversas, código e board, de todas as contas e repositórios | <http://127.0.0.1:8770> |

O Escritório pode ser aberto sozinho para leitura. Para iniciar tarefas e usar terminais por ele, o wt-monitor também precisa estar ligado.

## 1. Veja antes de instalar

Nenhum dos dois comandos lê as suas conversas; os dados são fictícios.

```bash
git clone https://github.com/patrezelopes/wt-monitor && cd wt-monitor
make office-demo        # abra http://127.0.0.1:8770   (Ctrl+C para sair)
```

Para o wt-monitor, `make run` e depois <http://127.0.0.1:8765/?demo>.

## 2. Instale

A instalação completa abaixo (os dois painéis, como serviços) é para **Linux** com systemd. É preciso **git**, uma ferramenta Rust (`cargo`), **Python 3.9+** e o [Claude Code](https://claude.com/claude-code). Para as notificações na área de trabalho, `notify-send` (pacote `libnotify-bin`).

**macOS:** por enquanto só o wt-monitor principal é suportado. Instale como LaunchAgent com `make install ROOT=~/dev`, rode `make hooks` se usar o Claude Code e depois `make open-terminals`; as notificações usam o `osascript` do sistema. Use `make status`, `make logs`, `make restart` e `make uninstall` para gerenciar. O agente do launchd inicia no login, com os terminais habilitados a menos que você use `make install TERMINALS=`. O Escritório e o `make office-install` são exclusivos do Linux. Controle de prioridade e os sensores de fila/PSI não existem no macOS, e o painel explica isso.

```bash
make install ROOT=~/dev   # wt-monitor; ROOT é a pasta onde ficam os seus repositórios
make hooks                # avisa o painel quando um agente termina ou precisa de você
make office-install       # o Escritório
```

Os dois passam a ligar sozinhos quando você entra no sistema. O Escritório roda a partir desta pasta, então não a mova nem apague.

O `make install` liga os terminais e, no Linux, o controle de prioridade, que permitem à página executar comandos como você, protegidos por um token. Para instalar sem eles: `make install TERMINALS= CONTROL=` (no macOS só `TERMINALS=` se aplica). Leia o [SECURITY.md](../SECURITY.md) antes de usar numa máquina compartilhada.

## 3. Libere o navegador

Até você fazer isto, o Escritório só permite leitura. Uma vez por navegador:

```bash
make office-open        # Escritório
make open-terminals     # wt-monitor
```

O link leva o token, que funciona como uma senha. Não compartilhe.

## 4. Uma conta por repositório (opcional)

Se você usa mais de uma conta do Claude, diga qual delas cada pasta usa. São quatro passos: [Uma conta por repositório](accounts.pt-BR.md). Com uma conta só, pule esta parte.

![Contas por pasta](img/office-accounts.png)

## 5. Acompanhe a primeira tarefa

1. No Escritório, escolha um repositório à esquerda.
2. Escreva o que precisa em **Nova tarefa** e clique em **Iniciar tarefa**. O Claude abre num terminal, naquela pasta e com a conta dela. Sessões que você inicia no seu próprio terminal também aparecem.
3. Observe as salas. Quando o Claude chama subagentes, cada um vai para a sala do seu papel. Quem precisa de resposta vem até a sua mesa.

![Escritório](img/office.png)

4. Abra **Código** para ver o que mudou, arquivo por arquivo.

![Código](img/office-code.png)

5. Quando um agente perguntar algo, clique nele e responda. Se for uma escolha ou permissão, o botão leva ao terminal dele.

Todas as telas e opções estão no [guia do Escritório](office.pt-BR.md).

## 6. Quando a máquina ficar lenta

Em **Máquina**, abra um worktree para dar mais ou menos CPU a ele, ou limitar a memória. Nada é encerrado, e **Normal** desfaz.

![Máquina](img/office-machine.png)

## Atualizar

```bash
git pull && make hooks && make install
make office-install   # só Linux
```

A instalação reinicia o wt-monitor: **os terminais abertos pelo painel são fechados** e as prioridades voltam ao normal. As conversas ficam guardadas e podem ser retomadas em **Retomar aqui**.

Se você mudou `ROOT`, `PORT` ou desligou algo, repita as mesmas opções.

## Se algo der errado

| O que aparece | O que fazer |
|---|---|
| A página não abre | `make status` para o wt-monitor, `systemctl --user status wt-office` para o Escritório |
| "A porta já está em uso" | Use outra: `make office-install OFFICE_PORT=8771` |
| Nenhuma conversa no Escritório | Ele mostra os últimos 14 dias de `~/.claude` e `~/.claude-*`. Abra uma sessão e espere alguns segundos |
| Tarefas e terminais bloqueados | Rode `make office-open` de novo naquele navegador. Confira se o wt-monitor foi instalado com os terminais ligados |
| Nenhum aviso chega | Rode `make hook-test`. Se funcionar, reinicie as sessões do Claude que já estavam abertas |
| Tarefa aberta na conta errada | Veja **Contas por pasta** e o [guia de contas](accounts.pt-BR.md) |

Para remover tudo: `make office-uninstall && make hooks-uninstall && make uninstall`. As suas conversas e repositórios não são alterados.
