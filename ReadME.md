Markdown
# 🧠 Projeto Mentoria de Estudos - Gestão e Acompanhamento

## 📘 Visão Geral
	Este projeto é uma **plataforma web robusta de mentoria de estudos** desenvolvida em **Python (Flask)**. O sistema
	foi projetado para centralizar o acompanhamento de alunos, gerenciar catálogos de treinamentos, auditar histórico
	de ações, calcular riscos de abandono e fornecer painéis executivos de resultados. 

	O foco é oferecer governança total para os mentores e uma experiência organizada, inteligente e motivadora para os
	alunos, contando com integrações modernas de Inteligência Artificial e produtividade.

---

## 🚀 Tecnologias Utilizadas
	- **Python 3.14.6**
	- **Flask** – Framework web principal.
	- **Flask-Login** – Controle de sessões e autenticação.
	- **Flask-Bcrypt** – Criptografia avançada de senhas.
	- **Flask-SQLAlchemy** – ORM: o mesmo código roda em SQLite, MySQL/MariaDB ou PostgreSQL (DATABASE_URL).
	- **Flask-Migrate (Alembic)** – versões da estrutura do banco (pasta migrations/).
	- **Bootstrap 5 & CSS3** – Interface visual moderna, responsiva e com alertas dinâmicos.
	- **Chart.js** – Renderização de gráficos para dashboards de indicadores.
	- **Werkzeug** – Gerenciamento e segurança no upload de arquivos físicos (Certificados e Materiais).
	- **Google Generative AI (Gemini)** – Motor de Inteligência Artificial para o assistente virtual de estudos.
	- **Google Calendar API** – Integração via OAuth2 para agendamento automatizado.

---

## 🧩 Estrutura do Projeto
```text
mentoria/
	│
	├── app.py							# Cérebro da aplicação, rotas, integrações (IA/Agenda) e controle do sino de notificações                     		
	├── models.py						# Estrutura do Banco de Dados (Usuário, Curso, Acompanhamento, Sessão, QADuvida, Projeto, Tarefa, Grupo)   	              		
	├── traducoes.py					# Dicionário de internacionalização (i18n) para PT, EN e ES               		
	├── client_secret.json				# Credenciais OAuth2 para integração com APIs do Google		         		
	├── templates/						# Páginas e interfaces HTML (Jinja2)               		
	│   ├── index.html					# Página inicial (login, recuperação e motivação)             		
	│   ├── base.html					# Template base estrutural contendo o Sino de Notificações Inteligente              		
	│   ├── dashboard.html				# Painel Executivo e Matriz de Riscos         		
	│   ├── acompanhamento.html			# Gestão de progresso, Assistente Gemini, Q&A, uploads e modais expandidos    		
	│   ├── sessoes.html				# Controle de encontros de mentoria   
	│   ├── projetos.html				# Gestão de Projetos/TCC com Subtarefas em cascata e equipes de apoio        		
	│   ├── admin_usuarios.html			# Governança de acessos, com suporte a múltiplos mentores e reset de segurança    		
	│   ├── admin_cursos.html			# Catálogo de portfólio e auditoria      		
	│   ├── cadastrar_perguntas.html	# Configuração de segurança  	
	│   ├── perguntas_seguranca.html 	# Recuperação de senha baseada em perguntas 	
    │   └── trocar_senha.html			# Interface de troca de senha obrigatória 			
	├── static/							# Arquivos estáticos globais (CSS, JS, Imagens)               			
	├── uploads/						# Diretório de armazenamento seguro de arquivos anexados              			
	├── atualizar_*.py					# Scripts de migração e atualização de tabelas do BD        			
	└── README.md						# Documentação oficial do projeto             			

🔐 Controle de Acesso e Perfis

	O sistema opera sob rigorosa governança, segmentado em quatro grupos de permissão:

	Aluno: Visualiza seu próprio painel, atualiza % de progresso, anexa arquivos e altera status básicos (Iniciado, Parado, Finalizado). Interage via Q&A, utiliza a IA de estudos e visualiza (apenas leitura) o Parecer do Mentor.

	Mentor: Acompanha seus alunos, gerencia sessões e possui poder de alterar status avançados (Pendente, Desistência) e gerenciar Prioridades. Possui acesso de edição ao Parecer Oficial, respondendo ativamente aos alunos via Q&A.

	Mentor Administrador: Governança total do catálogo de cursos e visão executiva de todos os usuários.

	Administrador: Controle absoluto do sistema e da tabela core de usuários. Visualização restrita da página de Solicitações (não tem acesso).

🛡️ Política de Senhas e Segurança

	Exigência de complexidade: Mínimo de 10 caracteres contendo letra maiúscula, minúscula, número e caractere especial.

	Validade e Expiração: Troca obrigatória a cada 90 dias (com avisos visuais integrados ao dashboard).

	Recuperação de Conta: Fluxo baseado em 3 perguntas de segurança customizáveis, exigindo no mínimo 2 acertos.

	Reset de Segurança: Administradores e Mentores Administradores podem forçar o recadastro das perguntas de segurança de um usuário, garantindo a recuperação de contas.

	Criptografia: Irreversível no banco de dados.

🧮 Módulos e Funcionalidades Principais

	📊 1. Dashboard Executivo e Indicadores

			Painel de 4 Cards + Resumo de Projetos: Exibe total de alunos, treinamentos finalizados, saúde dos cursos e indicadores rápidos de projetos em andamento/concluídos.

			Matriz de Risco (Saúde do Aluno): Tabela visual dinâmica que classifica o andamento dos estudos em Saudável (Verde), Em Atenção (Amarelo) ou Risco Crítico (Vermelho).

			Filtros de visualização: Visão individual (Aluno) vs. Visão Macro (Mentor/Admin).


	🤖 2. Inovações e Integrações Inteligentes

			Assistente Gemini Notebook: Chat de Inteligência Artificial integrado capaz de gerar simulados, revisar conceitos e analisar dúvidas.

			Agenda Automática: Integração com o Google Calendar via OAuth2.

			Multilíngue Dinâmico (i18n): Sistema totalmente traduzido e adaptável em tempo real para Português (PT), Inglês (EN) e Espanhol (ES).

			Tematização Avançada: Arquitetura CSS responsiva com opções de temas visuais (Claro, Escuro, Futurista e Vintage).

			Tour Interativo (Onboarding): Fluxo guiado para novos usuários utilizando Intro.js.


	📚 3. Catálogo e Ciclo de Vida de Cursos

			Cadastro detalhado: Nome, Plataforma, URL, Carga Horária e exigência de certificado.

			Categorização: Segmentação estratégica em Hard Skills e Soft Skills.

			Auditoria de Criação e Desativação: Rastreabilidade com "carimbo" de Data e Login do autor.


	🎯 4. Acompanhamento de Estudos (Core do Negócio)

			Gestão de Datas e Upload Duplo de arquivos (Certificados e Materiais).

			Sistema de Q&A (Dúvidas e Respostas) com linha do tempo.

			Modais Expandidos Inteligentes com rastreio automático de última atualização.

			Notificações Inteligentes (Sino).


	🗓️ 5. Gestão de Sessões e Administração

			Módulo dedicado para agendamento, registro de pautas e acompanhamento de reuniões de mentoria.

			Histórico de Feedback das sessões.

			Interface administrativa robusta (CRUD) e Módulo de Manutenção de Banco de Dados.


	📋 6. Gestão de Projetos e TCC (Work Breakdown Structure)

			Hierarquia de Tarefas (Cascata): Criação de Tarefas Principais e Subtarefas, com recálculo matemático inteligente e automático (a média de progresso das filhas atualiza a pai, que em cascata atualiza a conclusão do projeto).

			Múltiplos Responsáveis: Definição estruturada de um Líder de tarefa e seleção múltipla para Equipe de Apoio via modal responsivo.

			Governança de Exclusão: Botão de exclusão total de projeto restrito por perfil (apenas Mentores e Admins), executando rotina de limpeza completa (Drop constraint) para todas as tarefas vinculadas.

			Interface Estilo Excel: Tabela visual dinâmica com diferenciação visual entre tarefas (indentação em formato de árvore) e ações em bloco.


	⚖️ Regras de Negócio e Travas Sistêmicas

		Trava de Certificação: A barra de progresso não salva em 100% até que o arquivo físico do certificado seja anexado.

		Bloqueio de Matrícula Obsoleta: Impede alocação em cursos com status "Desativado".

		Cascata de Desativação (Trigger): Mudança em massa de status com notas de auditoria automáticas.

		Governança Multi-Mentor: Checkboxes de seleção múltipla para mentores.

		Backups: no serviço privado mentoria-backup (servidor separado, sem acesso público); veja "Backup e restauração" abaixo.

⚙️ Instruções de Instalação e Execução

	1️⃣ Preparação do Ambiente
		Certifique-se de ter o Python instalado. Abra o terminal na raiz do projeto e crie o ambiente virtual:
		python -m venv venv
		Ative o ambiente:
		Windows: venv\Scripts\activate
		Linux/Mac: source venv/bin/activate

	2️⃣ Instalação de Dependências
		pip install flask flask-login flask-bcrypt flask-sqlalchemy werkzeug google-generativeai google-auth-oauthlib google-api-python-client

	3️⃣ Configuração de APIs Externas

		Google Generative AI: Adicione sua API_KEY ou defina a variável de ambiente GEMINI_API_KEY.

		Google Calendar: Insira o arquivo client_secret.json na raiz do projeto.

	4️⃣ Sincronização do Banco de Dados (Migrações)
		Execute os scripts de atualização das tabelas na ordem abaixo:
		python atualizar_tipo_curso.py
		python atualizar_status_curso.py
		python atualizar_data_curso.py
		python atualizar_criador_curso.py
		python atualizar_auditoria.py
		python atualizar.py
		python atualizar_banco.py

	🤖 Assistente da Plataforma (chat, só para o Administrador)
		Menu Administração › Sistema › Assistente da Plataforma, ou o botão de chat no canto de qualquer página.
		Responde com base na Base de conhecimento e cita as fontes como [1], [2]:
		- Agentes gerentes (atualizada sozinha): aprendizados aplicados dos gerentes Técnico, de Segurança, de Banco de
		  Dados e de Funcionalidades, os parâmetros de regras e os módulos de cada perfil.
		- Guia das telas (atualizado sozinho, guia_telas.py): onde cada tela fica no menu, quem acessa e o passo a passo
		  do Tour guiado. É o que permite ao Assistente responder perguntas de "como faço" em passos numerados.
		- Documentos do projeto: na aba Base de conhecimento, envie o PRD, o PTD e o DTD (.md, .txt, .html, .docx ou .pdf).
		  Reenviar com o mesmo tipo e título cria a versão seguinte e desativa a anterior.
		O chat abre pelo ícone ao lado de Administração. Para ler PDF, instale o pacote pypdf (pip install pypdf).
		Tom de colega de suporte: resposta acolhedora, passos numerados com o caminho no menu e os botões em negrito.
		Contas de teste (@local.com) e servidores sem IA respondem com o passo a passo do Guia das telas, sem mostrar
		o erro técnico (que fica em Provedores de IA e custos).
		Código: base_conhecimento.py (fontes, trechos e busca), chat_assistente.py (conversa e IA).

	💲 Provedores de IA e custos (Administração › Sistema › Provedores de IA e custos)
		Para cada uso (Assistente, Assistente do Acompanhamento e Agente Orquestrador): liga/desliga, modelo principal e
		até duas reservas (Claude ou Gemini). Padrão do Assistente: Claude Haiku 5.5, com o Gemini Flash e o Gemini Flash
		Lite (mais estável quando o Google está sobrecarregado) de reserva.
		Teto de gasto mensal e aviso em Parâmetros de regras (grupo Inteligência artificial); ao atingir o teto as IAs
		param até o mês seguinte. A mesma primeira pergunta reaproveita a resposta (sem custo).
		Chaves em Provedores de IA e custos › Credenciais: ANTHROPIC_API_KEY, GEMINI_API_KEY e OPENAI_API_KEY (ChatGPT). Código: provedores_ia.py.
		Preços padrão conferidos nas páginas oficiais (Claude, Google e OpenAI) em PRECOS_CONFERIDOS_EM; reajustes já
		anunciados (REAJUSTES) passam a valer sozinhos na data; modelos descontinuados viram o substituto (SUBSTITUIDOS).

	🧭 Tour guiado
		Motor único em templates/_tour_motor.html: segue o menu de cada perfil, abre as abas ({aba: '#painel'}) e explica
		sozinho os botões e abas que nenhum passo cobre. Os agentes OmniTest cobram balões no lugar, seções, abas e botões;
		o Agente Gerente Técnico aprende o mapa de cada perfil e os erros do tour (conhecimento_tour.py) e ensina os agentes,
		que conferem primeiro os erros já vistos e avisam quando foram corrigidos.

	🎨 Tema da plataforma (v2)
		Os 4 temas (Claro, Escuro, Futurista, Vintage) usam paletas com contraste conferido (WCAG 2.2: 4,5:1 no texto).
		Fonte das cores: tema_plataforma.py → python tema_plataforma.py confere os 144 pares e grava static/css/tokens.css;
		as peças ficam em static/css/tema.css (incluídos pelo templates/_tema_plataforma.html). Régua de UX/UI:
		prototipo_ux/SKILL_UX_UI.md; o Agente UX mede o contraste de cada texto nos 4 temas, no navegador.

	📏 Regras nomeadas (o que os agentes aprendem sozinhos)
		O Gerente de Funcionalidades só aprende o que está numa REGRA NOMEADA: constante em MAIÚSCULAS no app.py (ou em
		conteudo_curso, tarefas_agendadas, seguranca_web, base_conhecimento e notificacoes), como PERFIS_GESTAO_CURSOS,
		NOTA_MAXIMA ou MINIMO_CARACTERES_DESCRICAO, além dos valores da tela Parâmetros de regras. Regra nova ou alterada
		vira aprendizado na próxima detecção, sem lista fixa para manter.
		- Todo PODER dado a um perfil usa uma regra PERFIS_* (as PERFIS_* chegam também às telas pelo mesmo nome):
		  current_user.tipo_usuario in PERFIS_EXPORTAM_ESG, nunca in ['Administrador', ...] direto no código.
		- Aluno, Gestor B2B (Admin B2B) e Avaliador da banca são perfis de escopo (veem só o que é deles) e podem ser
		  comparados direto (tipo_usuario == 'Aluno').
		- Exceção consciente (formato técnico, heurística): comentário "# regra-nomeada: ok (motivo)" na linha.
		O Agente Dev (primeiro da cadeia dos Agentes de Funcionalidades) varre 100% do código e das telas e aponta cada
		regra escrita direto, confere se o Gerente aprendeu todas as regras nomeadas e se há regra de perfis sem uso.
		Lista na hora: python agentes_funcionalidades/varredura_regras.py

	🏢 Identidade da instituição (Administração › Sistema › Identidade da instituição)
		Cada cliente tem a sua própria instalação. Nenhum nome de instituição ou de programa fica no código: as telas,
		os e-mails, os convites, os certificados e o Assistente leem os dados cadastrados nesta tela:
		- Nome da instituição (ex.: "Instituto Exemplo") – termo de adesão, certificados, verificação pública;
		- Apelido (sigla) – forma curta dos botões e rótulos, ex.: "Reuniões IEX × B2B", "Gestão IEX";
		- Nome da plataforma ou do programa – menu, título das páginas, assinatura dos e-mails e convites;
		- Logo, site, e-mail de contato e o cargo de quem assina o certificado pela instituição.
		Enquanto a identidade não for salva, as telas mostram nomes genéricos e o Administrador vê um aviso.
		Nos textos traduzidos use os marcadores {apelido}, {instituicao} e {plataforma}: t() e tt() trocam pelo
		cadastrado. Nos templates: {{ marca.apelido }}, {{ marca.nome }}, {{ marca.plataforma }}. Código: identidade.py.

	🔐 Acesso: MFA, login pelo Google, primeiro acesso e emergência
		MFA: senha + código de 6 dígitos de um app autenticador (Google/Microsoft Authenticator…), com 10 códigos de recuperação.
		Obrigatório por padrão (Parâmetros de regras › Senhas e acesso › mfa_obrigatorio); contas de teste @local.com não usam.
		Celular perdido: o Administrador marca "Redefinir a verificação em duas etapas" na edição do usuário. Código: autenticacao.py.
		Login pelo Google: botão na tela de login quando há client_secret.json; entra só quem já tem cadastro com o mesmo e-mail
		verificado. Usa o mesmo endereço de retorno da Agenda (/oauth2callback). MFA no Google: parâmetro mfa_no_login_google.
		Primeiro acesso (banco sem Administrador, ex.: depois de mudar de servidor): a tela de login mostra "Configurar o primeiro
		acesso", que pede o código de uso único do log do servidor (linha PRIMEIRO ACESSO) ou de: flask --app app primeiro-acesso
		Emergência (perdeu o acesso de um Administrador): flask --app app admin-emergencia --email voce@instituicao.org
		(no Docker: docker compose exec web flask --app app admin-emergencia --email ...). Senha provisória, desbloqueio e MFA refeito.

	🐙 GitHub: commits automáticos do Agente Orquestrador (github_integracao.py)
		Provedores de IA e custos › Credenciais › GitHub: token de desenvolvedor (PAT), repositório (owner/repo, padrão
		luiskenji-ido/plataforma-mentoria), branch padrão e modo. Token clássico com escopo "repo" ou de permissões detalhadas
		com "Contents: write" e "Pull requests: write", só deste repositório. Fica cifrado no banco e a tela mostra só ••••1234.
		Testar conexão: token válido e não expirado, acesso ao repositório e à branch e escrita (cria e apaga uma branch temporária).
		Modo padrão Pull Request: o Orquestrador publica numa branch orquestrador/<data> e abre PR para a branch configurada; o
		site usa a correção quando o PR for aceito e o deploy rodar. Commit direto é opção (branch protegida recusa).
		Sem .git no servidor (contêiner da EC2), a cópia do código é feita por pasta e o commit sai pela API. Antes de publicar,
		confere o token e se os arquivos mudaram no GitHub desde a cópia (conflito). Auditoria na tela do Orquestrador.

	🔄 Agente de Preços e Modelos de IA (agente_catalogo_ia.py)
		Uma vez por dia (tarefa de hora em hora) confere o preço de cada modelo na tabela pública de preços (PRECOS_IA_FONTE_URL
		para outra fonte) e, com a chave do provedor, a lista de modelos do próprio provedor (não gasta tokens). Preço que mudou é
		atualizado sozinho; mudança maior que 3x fica para revisar; modelo novo da mesma geração entra na lista; modelo que sumiu é
		marcado "fora do ar". Log e botão "Conferir agora" em Provedores de IA › Atualizações automáticas.

	🗄️ Banco de dados (SQLite, MySQL, PostgreSQL)
		O endereço vem de DATABASE_URL (arquivo .env). Sem ela, usa o SQLite de desenvolvimento (instance/mentoria.db).
		- MySQL / MariaDB: mysql+pymysql://usuario:senha@localhost:3306/mentoria?charset=utf8mb4
		- PostgreSQL:      postgresql+psycopg://usuario:senha@localhost:5432/mentoria (pip install "psycopg[binary]")
		Estrutura: migrations/ (Flask-Migrate). O app aplica as migrações pendentes ao iniciar; banco novo é criado e
		marcado na versão atual. Depois de mudar models.py, gere a migração:
		    PULAR_ATUALIZACAO_BANCO=1 flask --app app db migrate -m "o que mudou"
		Trocar de motor numa instalação com dados: copiar_banco.py copia todas as tabelas e confere as quantidades.
		    python copiar_banco.py --de sqlite:///mentoria.db --para "mysql+pymysql://..."   (--substituir apaga o destino)
		Backup e restauração: no serviço privado mentoria-backup (veja "Backup e restauração" abaixo), não nesta aplicação.
		Drivers opcionais: requirements-postgresql.txt (psycopg) e requirements-sqlserver.txt (pyodbc + ODBC Driver 18).
		Textos longos usam LONGTEXT no MySQL (o TEXT de lá guarda só 64 KB). Código: banco_config.py.

	🧭 Instalador e hospedagens (cada cliente escolhe a nuvem e o banco)
		python3 instalar.py pergunta a hospedagem, o banco e a conexão, grava o .env, cria o banco e a estrutura e copia
		os dados de um SQLite antigo (opcional). Pode rodar de novo. Os backups são do serviço privado mentoria-backup.
		Hospedagens (HOSPEDAGEM no .env) e o que funciona em cada uma:
		- Servidor próprio ou máquina virtual na AWS (EC2/Lightsail), GCP (Compute Engine) ou Azure: tudo funciona.
		- Contêiner (AWS App Runner/ECS, GCP Cloud Run, Azure App Service/Container Apps): banco gerenciado; arquivos no
		  bucket (ARMAZENAMENTO=s3); agentes e Orquestrador desligados; tarefas por agendador da nuvem.
		- PythonAnywhere: MySQL incluso (PostgreSQL pago, sem SQL Server); agentes OmniTest desligados (sem Chromium).
		Bancos por hospedagem: máquina virtual = MySQL, PostgreSQL, SQL Server ou SQLite; contêiner = MySQL, PostgreSQL ou
		SQL Server gerenciados; PythonAnywhere = MySQL, PostgreSQL ou SQLite.
		Guias: deploy/ubuntu, deploy/aws, deploy/gcp, deploy/azure, deploy/pythonanywhere; imagem no Dockerfile da raiz (docker-compose.yml para rodar localmente).
		Docker Desktop: docker-compose.yml simula um CONTÊINER (agentes desligados de propósito). Para simular uma EC2 (agentes,
		Chromium): docker compose -f docker-compose.yml -f docker-compose.ec2.yml up -d --build. O ecossistema completo, com o
		serviço de backup, sobe pelo docker compose do repositório LK-Plataforma-Mentoria/mentoria-ecossistema.
		Tela: Administração › Sistema › Ambiente e compatibilidade mostra a hospedagem, o banco, a situação dos backups
		(indicadores do serviço privado) e cada recurso ligado, com atenção ou desligado (com o motivo e como ligar).
		Código: ambiente.py e instalar.py.

	🐧 Instalação em servidor Ubuntu 24.04 (uma instalação por cliente)
		Arquivos prontos em deploy/ubuntu/ (systemd, nginx, tarefas de hora em hora e o modelo do .env).
		1. Pacotes (MySQL; para PostgreSQL troque por postgresql postgresql-client):
		    sudo apt update && sudo apt install -y python3-venv python3-dev build-essential git nginx mysql-server mysql-client
		2. Usuário do sistema e código:
		    sudo adduser --system --group --home /srv/mentoria mentoria
		    sudo -u mentoria git clone <repositório> /srv/mentoria   (ou copie os arquivos)
		    cd /srv/mentoria && sudo -u mentoria python3 -m venv .venv
		    sudo -u mentoria .venv/bin/pip install -r requirements.txt
		3. Instalador: sudo -u mentoria .venv/bin/python instalar.py
		   Escolha "Servidor próprio" (ou a máquina virtual da sua nuvem), o banco e "o banco fica neste mesmo servidor".
		   Ele grava o .env (só o dono lê) e o SQL que cria o banco e o usuário; rode o comando que ele mostrar
		   (ex.: sudo mysql -e "source /srv/mentoria/instance/criar_banco_mysql.sql"), apague o arquivo e rode o instalador de novo para criar a
		   estrutura. Vindo de uma instalação SQLite (ex.: PythonAnywhere), informe o arquivo
		   mentoria.db quando ele perguntar e copie também a pasta uploads/.
		6. Serviços:
		    sudo cp deploy/ubuntu/mentoria.service deploy/ubuntu/mentoria-tarefas.* /etc/systemd/system/
		    sudo systemctl daemon-reload && sudo systemctl enable --now mentoria mentoria-tarefas.timer
		7. nginx e HTTPS: copie deploy/ubuntu/nginx-mentoria.conf para /etc/nginx/sites-available/mentoria, ajuste o
		   domínio, ative o site, sudo nginx -t && sudo systemctl reload nginx e depois sudo certbot --nginx -d <domínio>.
		8. Primeiro acesso: entre como Administrador e preencha Administração › Sistema › Identidade da instituição.
		Atualizar a versão: git pull, pip install -r requirements.txt, flask --app app db upgrade e
		sudo systemctl restart mentoria. Backups: no serviço privado mentoria-backup (BACKUP_SERVICO_URL e BACKUP_SERVICO_TOKEN).

	5️⃣ Start da Aplicação
		Inicie o servidor Flask principal:
		python app.py
		Acesse a aplicação via navegador no endereço: http://127.0.0.1:5000

---

## 🛠️ Operação (dependências, configuração, execução, portas, sondas e testes)

### Dependências
- Python 3.12 e `requirements.txt` (desenvolvimento: `requirements-dev.txt`, com pytest, ruff e Testcontainers).
- Banco: MySQL 8.4 (produção), PostgreSQL ou SQLite (desenvolvimento). Redis e um bucket S3/MinIO quando roda em contêiner.
- **Serviço privado de backup** [LK-Plataforma-Mentoria/mentoria-backup](https://github.com/LK-Plataforma-Mentoria/mentoria-backup):
  sem ele a plataforma funciona, mas não há backup e as ações do DBA que pedem backup prévio são recusadas.

### Configuração
Todas as variáveis estão em `.env.example`, com o que cada uma faz. As do backup:

| Variável | Para quê |
|---|---|
| `BACKUP_SERVICO_URL` | endereço do serviço de backup pelo enlace privado (ex.: `https://backup.mentoria.interno:8443`) |
| `BACKUP_SERVICO_TOKEN` | token de serviço gerado lá (`flask --app servico tokens gerar --nome mentoria-web`) |
| `BACKUP_SERVICO_CA` | certificado da CA interna que assinou o TLS do serviço |
| `BACKUP_SERVICO_PRAZO` | segundos para esperar um backup prévio (1800) |
| `BACKUP_PAINEL_URL` | atalho no menu dos administradores para a tela do serviço (abre só pela VPN) |

### Rodar direto pelo framework

```bash
python3.12 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
```

```bash
cp .env.example .env    # defina ao menos SECRET_KEY e DATABASE_URL
```

```bash
flask --app app db upgrade
```

```bash
python app.py           # http://127.0.0.1:5000 (aplica as migrações ao iniciar)
```

```bash
python tarefas_agendadas.py --continuo   # lembretes e requisições de mudança
```

### Rodar com Docker
- Só a plataforma, com MySQL, Redis e MinIO: `docker compose up -d --build` (http://localhost:8080).
- O ecossistema completo, com o serviço de backup e as redes que simulam os hosts: `docker compose up -d --build` no repositório
  [LK-Plataforma-Mentoria/mentoria-ecossistema](https://github.com/LK-Plataforma-Mentoria/mentoria-ecossistema).

### Portas e sondas

| Porta | Rota | O que responde |
|---|---|---|
| 5000 (`python app.py`) / 8080 (contêiner) | `GET /healthz` | `200` se o processo responde (sem dependências) |
| idem | `GET /readyz` | `200` com banco, Redis e armazenamento ok; senão `503` (o balanceador tira a réplica) |

### Ordem de subida
`db`, `redis` e `minio` saudáveis → `migrar` (`flask --app app db upgrade`) termina → `web` e `worker`. A plataforma **não**
depende do serviço de backup para subir: sem ele, só as ações do DBA com backup prévio ficam recusadas, e as telas mostram os
indicadores como indisponíveis.

### Backup e restauração
Ficam no serviço privado mentoria-backup, num servidor separado e sem acesso público (só pela VPN). Esta aplicação:
- não tem tela, rota, tarefa agendada nem permissão de backup ou restauração. Os endereços antigos `/admin/banco`,
  `/admin/banco/arquivo`, `/admin/banco/relatorio/<tipo>.csv` e `/admin/ambiente/backups-padrao` respondem `404`;
- pede o backup prévio ao serviço antes das ações do DBA (`POST /api/v1/backups`) e mostra os indicadores dele
  (`GET /api/v1/saude`) em *Ambiente e compatibilidade* e no Gerente de Banco de Dados;
- não leva `mysqldump`/`pg_dump` na imagem, nem credenciais com poder de copiar ou restaurar o banco.

As tabelas antigas (`registro_backup`, `agendamento_backup`, `alteracao_agendamento_backup`) continuam no banco até a remoção
aprovada (passo M8). O histórico delas é importado pelo serviço: `flask --app servico importar`.

### Testes

| Camada | Comando | Precisa de |
|---|---|---|
| Lint | `ruff check .` | — |
| Unidade | `pytest tests/unit -q` | nada |
| Integração | `pytest tests/integration -q` | Docker (MySQL 8.4 via Testcontainers) |
| Ponta a ponta | `pytest tests/e2e -q` | Docker (imagem + MySQL, Redis e MinIO) |
| Ecossistema (com o backup) | `pytest tests/e2e -q` no mentoria-ecossistema | Docker |

Fluxo de branches: gitflow (`develop` é a integração; cada mudança vem de uma `feature/*` por PR).

✨ Autores

Luis Kenji Ido | Dihogo Teixeira | Claude Code – Mentor de Estudos e Arquiteto deste Software [03.09.2026]

	Versão do Python: 3.14.6
	Versão do Editor: Visual Studio Code 1.130.0

🛡️ Licença
	Este projeto é de uso educacional e profissional para gestão.