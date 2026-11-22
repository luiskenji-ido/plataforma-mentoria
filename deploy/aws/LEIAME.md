# Publicar na AWS

> **Primeira vez na AWS?** Siga o roteiro completo, com imagens: [`Roteiro_deploy_AWS.docx`](Roteiro_deploy_AWS.docx)
> (da criação da conta gratuita ao site no ar com HTTPS e backups, em 12 etapas; ilustrações em `imagens/`).

Há três caminhos. Na **máquina virtual** e no **contêiner Docker numa EC2** tudo funciona (agentes, Orquestrador, backups); no contêiner gerenciado (App Runner/ECS Fargate), os agentes ficam desligados.

## 1. Máquina virtual (EC2 ou Lightsail) — tudo funciona
1. Crie uma instância **Ubuntu 24.04** (2 GB de RAM ou mais) e libere as portas 80 e 443 no grupo de segurança.
2. Siga o guia do servidor Ubuntu: [`deploy/ubuntu`](../ubuntu) e a seção "Instalação em servidor Ubuntu 24.04" do ReadME.
3. Rode `python3 instalar.py` e escolha **AWS · máquina virtual**. Banco no mesmo servidor ou no **Amazon RDS**
   (MySQL ou PostgreSQL): no RDS, responda "não" a "o banco fica neste mesmo servidor?" e informe o endereço do RDS.
4. Pasta de backups padrão: `/var/backups/mentoria`. Para a cópia fora do servidor, monte um bucket S3 com o
   rclone (ou um volume EFS) e informe a pasta em "cópia dos backups FORA do servidor".

## 2. Contêiner Docker numa EC2 — tudo funciona
A mesma imagem do item 3, mas rodando com Docker Compose numa EC2: a máquina é sua, então nada encerra processos em
segundo plano e os volumes ficam no EBS. É o que o painel de infraestrutura (`infrastructure/`) publica.

| Recurso | Como funciona aqui |
|---|---|
| Arquivos enviados, logos e documentos | volume no EBS em `/app/uploads` e `/app/instance` (ou bucket S3 com `ARMAZENAMENTO=s3`) |
| Backups agendados | o worker grava com o `mysqldump` da imagem em `/dados/backups` (volume no EBS) |
| Lembretes e avisos | serviço `worker` do compose: `python tarefas_agendadas.py --continuo` (sem EventBridge) |
| Agentes de Segurança, Banco e Funcionalidades | rodam no contêiner `web`; estado e relatórios em volumes (`/app/instance`, `/app/Agent Reports`) |
| Agentes OmniTest (navegador) | imagem com o Chromium: `--build-arg AGENTES=1`, e `shm_size: 1gb` |
| Agente Orquestrador | código num clone Git do EBS montado em `/app` (`docker-compose.orquestrador.yml`); recarrega o gunicorn com SIGHUP |

Passos:
1. EC2 Ubuntu 24.04 com **4 GB** de RAM se for usar os agentes (t3.medium; sem agentes, 2 GB), Docker Engine e o
   plugin Compose, e um volume EBS de dados.
2. `HOSPEDAGEM=aws_ec2_conteiner` (o compose já define) e, no `.env`, `SECRET_KEY` e o banco.
3. `docker compose -f docker-compose.yml -f docker-compose.ec2.yml up -d --build`
4. Orquestrador (opcional): clone o repositório no EBS, `sudo chown -R 10001:10001 /data/codigo`, dê ao clone uma
   credencial só dele para o push (chave de deploy) e suba também o `docker-compose.orquestrador.yml` com
   `CODIGO_ORQUESTRADOR=/data/codigo`.
5. Os agentes chamam o site pelo endereço com que você abriu a tela: se o Security Group só libera o seu IP, libere
   também o IP público da própria EC2 na porta do site.

## 3. Contêiner gerenciado (App Runner ou ECS Fargate) — com limitações
| Recurso | Situação |
|---|---|
| Telas, cadastros, e-mail, Google, Microsoft 365, Assistente | funcionam |
| Arquivos enviados e backups | só com volume **EFS** montado em `/app/uploads` e `/app/instance` (ECS) |
| Agentes (Segurança, Banco, Funcionalidades, OmniTest) e Orquestrador | desligados (o contêiner encerra processos em segundo plano) |
| Lembretes e backups agendados | tarefa agendada do **EventBridge Scheduler** rodando `python tarefas_agendadas.py` na mesma imagem |

Passos:
1. Banco gerenciado: crie um **RDS** MySQL 8 (charset utf8mb4) ou PostgreSQL e o banco `mentoria`.
2. Imagem: `docker build -t mentoria .` (PostgreSQL: `--build-arg BANCO=postgresql`)
   e envie ao **ECR**.
3. Variáveis do serviço (use o **Secrets Manager** para senhas):
   `HOSPEDAGEM=aws_conteiner`, `DATABASE_URL`, `SECRET_KEY`, `APP_BASE_URL`, `MENTORIA_PRODUCAO=1`, `ATRAS_DE_PROXY=1`;
   com EFS: `DISCO_PERSISTENTE=1` e `BACKUP_DIR=/app/instance/backups`.
4. Primeira vez: rode uma tarefa única com a mesma imagem e o comando `python instalar.py --respostas respostas.json`
   (ou `flask db upgrade`) para criar a estrutura.
5. Porta do contêiner: 8080.

Depois de publicar, confira **Administração › Sistema › Ambiente e compatibilidade**.
