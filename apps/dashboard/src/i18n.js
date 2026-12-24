// Language of the dashboard: the visitor's choice, else their browser's (Portuguese for pt-*, English
// for everyone else), so FBNEX speaks to people anywhere.
// The code is written in English; this layer translates what reaches the screen. A MutationObserver
// translates every text node and the placeholder, aria-label and title attributes as they appear,
// so pages, dialogs, toasts and menus need no changes. Words are chosen for people who do not
// work in technology: "Publicar" rather than "Deploy", "Registos" rather than "Logs".

const KEY = 'fbnex-lang';
const SUPPORTED = ['pt', 'en'];

function initialLanguage() {
  const fromUrl = new URLSearchParams(location.search).get('lang');
  try {
    if (SUPPORTED.includes(fromUrl)) localStorage.setItem(KEY, fromUrl);
    const saved = localStorage.getItem(KEY);
    if (SUPPORTED.includes(saved)) return saved;
  } catch { /* storage blocked: fall through */ }
  const browser = (navigator.languages?.length ? navigator.languages : [navigator.language ?? '']).map((l) => String(l).toLowerCase());
  return browser.some((l) => l.startsWith('pt')) ? 'pt' : 'en';
}

export const lang = initialLanguage();

export function setLanguage(next) {
  try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
  location.reload();
}

/* ------------------------------------------------------------ Portuguese, exact strings */

const PT = {
  // navigation and shell
  'Overview': 'Início', 'Projects': 'Projetos', 'Deployments': 'Publicações', 'Databases': 'Bases de dados',
  'Domains': 'Domínios', 'Logs': 'Registos', 'Settings': 'Definições', 'Documentation': 'Guia',
  'Publish a site': 'Publicar um site', 'Platform': 'Plataforma', 'Skip to content': 'Saltar para o conteúdo',
  'Search…': 'Procurar…', 'Search': 'Procurar', 'Search pages and actions': 'Procurar páginas e ações',
  'Search pages and actions…': 'Procurar páginas e ações…', 'Results': 'Resultados',
  'No pages or actions match your search.': 'Nada corresponde à tua procura.',
  'Notifications': 'Notificações', 'No notifications': 'Sem notificações',
  'Deployment results and account alerts will show up here.': 'Os resultados das publicações e os avisos da conta aparecem aqui.',
  'Profile menu': 'Menu da conta', 'Open navigation': 'Abrir menu', 'Close navigation': 'Fechar menu', 'Sidebar': 'Menu lateral',
  'Breadcrumb': 'Localização', 'Free plan': 'Plano gratuito', 'Beta': 'Beta', 'Preview': 'Pré-visualização',
  'My workspace': 'O meu espaço', 'Guest': 'Visitante', 'Preview mode, not signed in': 'Modo de pré-visualização, sem sessão',
  'Preview: no backend connected': 'Pré-visualização: sem servidor ligado', 'Connected to Supabase': 'Ligado',
  'Sign out': 'Terminar sessão', 'Sign in': 'Entrar', 'Loading…': 'A carregar…',
  'This page could not load': 'Não foi possível abrir esta página', 'Try again': 'Tentar outra vez',
  'Page not found': 'Página não encontrada', 'Go to Overview': 'Ir para o início', 'Project': 'Projeto', 'Page': 'Página',
  'This address does not match any page in the dashboard.': 'Este endereço não corresponde a nenhuma página.',
  'This project does not exist or belongs to another account.': 'Este projeto não existe ou pertence a outra conta.',
  'Got it': 'Percebi', 'Cancel': 'Cancelar', 'Save': 'Guardar', 'Edit': 'Editar', 'Delete': 'Apagar', 'Remove': 'Remover',
  'View roadmap': 'Ver plano', 'When it is ready you will:': 'Quando estiver pronto vais poder:',

  // overview
  'Deploy. Scale. Grow.': 'Publica. Cresce. Sem complicações.',
  'Your route to a first deploy': 'O caminho até ao teu primeiro site no ar',
  'Create a project': 'Criar um projeto', 'One per application': 'Um por cada site ou aplicação',
  'Create project': 'Criar projeto', 'Create New Project': 'Novo projeto',
  'Add its services': 'Juntar as partes', 'Web, worker, cron or database': 'Site, tarefas ou base de dados',
  'Open project': 'Abrir projeto', 'Connect GitHub': 'Ligar o GitHub', 'Install the app, pick a repository': 'Instala a app e escolhe o repositório',
  'Open Settings': 'Abrir definições', 'Deploy': 'Publicar', 'Push, or press Deploy on a service': 'Envia código ou carrega em Publicar',
  'Create your first project': 'Publica o teu primeiro site',
  'A project holds the services of one application: its web app, workers and databases, with their deployments and domains.':
    'Cola o link do teu repositório no GitHub e o FBNEX trata do resto: percebe que tipo de site é, prepara-o e põe-no na internet.',
  'Read the docs': 'Ler a ajuda', 'Services': 'Partes', 'Running now': 'A funcionar agora',
  'none yet': 'nenhum ainda', 'configured': 'configurados', 'Recent Activity': 'Atividade recente', 'Filter activity': 'Filtrar atividade',
  'All': 'Tudo', 'System': 'Sistema', 'No activity yet': 'Ainda sem atividade',
  'Deployments, project changes and system events will be listed here as they happen.': 'Publicações, alterações e avisos aparecem aqui à medida que acontecem.',
  'Each build and release of your services will appear here once deployments are available.': 'Cada publicação dos teus sites aparece aqui.',
  'Projects you create, rename or delete will appear here.': 'Os projetos que crias, mudas ou apagas aparecem aqui.',
  'Platform notices, such as maintenance windows, will appear here.': 'Avisos da plataforma, como manutenções, aparecem aqui.',
  'Your applications, databases and services, grouped by project.': 'Os teus sites e bases de dados, organizados por projeto.',
  'View all': 'Ver tudo', 'Subscription': 'Plano', 'See paid plans': 'Ver planos pagos',
  'You are on the Free plan while FBNEX is in preview.': 'Estás no plano gratuito enquanto o FBNEX está em pré-lançamento.',
  'No payment details needed': 'Não precisas de dados de pagamento', 'Plan limits are published before launch': 'Os limites dos planos são publicados antes do lançamento',
  'Paid plans will add more resources and team seats': 'Os planos pagos vão trazer mais recursos e equipas',

  // projects and services
  'Group the services of one application: web apps, workers and databases.': 'Cada projeto junta as partes de um site: o site, as tarefas e a base de dados.',
  'No projects yet': 'Ainda não tens projetos',
  'Projects you create will be listed here with their services, environments and latest deployment.': 'Os teus projetos aparecem aqui com o estado de cada site.',
  'Create a project, then add the services and databases of your application to it.': 'Publica um site com o assistente, ou cria um projeto e junta-lhe as partes.',
  'No services yet': 'Ainda sem partes', 'Add the parts of this application: a web service, a worker, a cron job or a database.': 'Junta as partes deste site: o site, uma tarefa ou uma base de dados.',
  'Add service': 'Juntar parte', 'Add a service': 'Juntar uma parte', 'Service': 'Parte', 'Type': 'Tipo', 'Repository': 'Repositório',
  'Status': 'Estado', 'Actions': 'Ações', 'None': 'Nenhum', 'Variables': 'Variáveis', 'No description': 'Sem descrição',
  'Web service': 'Site ou API', 'Background worker': 'Tarefa em segundo plano', 'Cron job': 'Tarefa agendada',
  'PostgreSQL database': 'Base de dados PostgreSQL',
  'Not deployed': 'Por publicar', 'Queued': 'Na fila', 'Building': 'A preparar', 'Deploying': 'A arrancar', 'Running': 'A funcionar',
  'Failed': 'Falhou', 'Stopped': 'Parado', 'Live': 'No ar', 'Cancelled': 'Cancelado', 'Replaced': 'Substituído',
  'Provision': 'Criar', 'Restart': 'Reiniciar', 'Connection': 'Ligação', 'Managed': 'Automática',
  'Project name': 'Nome do projeto', 'Description': 'Descrição', '(optional)': '(opcional)', 'Service name': 'Nome',
  'Lowercase letters, numbers and dashes, starting with a letter.': 'Letras minúsculas, números e traços, a começar por uma letra.',
  'GitHub repository': 'Repositório no GitHub',
  'For example acme/shop. Pushes to it queue deployments once the repository is selected in Settings.': 'Por exemplo acme/loja. Cada envio publica uma versão nova, depois de escolheres o repositório nas Definições.',
  'A project groups the services of one application.': 'Um projeto junta as partes de um site.',
  'Edit project': 'Editar projeto', 'Rename the project or change its description.': 'Muda o nome ou a descrição.',
  'The project and all of its services are deleted. This cannot be undone.': 'O projeto e todas as suas partes são apagados. Não dá para desfazer.',
  'Delete project': 'Apagar projeto', 'The service configuration is removed from this project.': 'Esta parte é retirada do projeto e deixa de funcionar.',
  'Remove service': 'Retirar', 'Use the format shown above.': 'Usa o formato indicado acima.', 'This field is required.': 'Este campo é obrigatório.',

  // deployments and logs
  'Every build and release of your services, newest first.': 'Cada vez que um site foi publicado, do mais recente para o mais antigo.',
  'Each site once, with its newest deployment. Earlier versions are folded under it.': 'Cada site aparece uma vez, com a publicação mais recente. As versões anteriores ficam por baixo.',
  'Latest version': 'Versão mais recente', '1 earlier version': '1 versão anterior',
  // Warnings on the project page and explained logs (health.js)
  'Needs your attention': 'Precisa da tua atenção', 'Publish now': 'Publicar agora',
  'Turn on automatic updates': 'Ligar atualizações automáticas', 'Connect GitHub': 'Ligar o GitHub',
  'What these logs mean': 'O que estes registos querem dizer',
  'Variables changed after the last publish. The site still runs with the old ones until you publish.': 'As variáveis mudaram depois da última publicação. O site continua com as antigas até publicares.',
  'GitHub has newer code than the version online.': 'O GitHub tem código mais recente do que a versão que está no ar.',
  'Automatic updates are off: a push to GitHub does not publish this site.': 'As atualizações automáticas estão desligadas: enviar código para o GitHub não publica este site.',
  'Automatic updates are off: a push to GitHub does not publish this site. Connect GitHub in Settings to turn them on.': 'As atualizações automáticas estão desligadas: enviar código para o GitHub não publica este site. Liga o GitHub nas Definições para as ligar.',
  'Your app does not trust the FBNEX proxy': 'A tua app não confia no proxy da FBNEX',
  "Every visit reaches your app through the FBNEX proxy. In Express, add app.set('trust proxy', 1) before the rate limiter, then publish again.": "Todas as visitas chegam à tua app através do proxy da FBNEX. No Express, junta app.set('trust proxy', 1) antes do limitador de pedidos e publica outra vez.",
  'The app looks for a database on its own machine': 'A app procura uma base de dados dentro dela própria',
  'There is no database inside the site. Add the address of your database in Variables (DATABASE_URL, MONGODB_URI or REDIS_URL), or create one in the project, then publish again.': 'Não há nenhuma base de dados dentro do site. Junta o endereço da tua base de dados nas Variáveis (DATABASE_URL, MONGODB_URI ou REDIS_URL), ou cria uma no projeto, e publica outra vez.',
  'The database refuses the password': 'A base de dados recusa a palavra-passe',
  'Copy the connection address again from your database provider, save it in Variables and publish again.': 'Copia outra vez o endereço de ligação no teu fornecedor da base de dados, guarda-o nas Variáveis e publica outra vez.',
  'The database wants an encrypted connection': 'A base de dados exige uma ligação cifrada',
  'Add sslmode=require at the end of the PostgreSQL address (or turn on SSL in your app), then publish again.': 'Junta sslmode=require no fim do endereço PostgreSQL (ou liga o SSL na tua app) e publica outra vez.',
  'MongoDB Atlas does not let the site in': 'O MongoDB Atlas não deixa o site entrar',
  'In MongoDB Atlas, Network Access, allow 0.0.0.0/0 or your fixed IP, then publish again.': 'No MongoDB Atlas, em Network Access, permite 0.0.0.0/0 ou o teu IP fixo e publica outra vez.',
  'The database does not answer': 'A base de dados não responde',
  'Check the address in Variables, and that your database accepts connections from anywhere (0.0.0.0/0) or from your fixed IP.': 'Confirma o endereço nas Variáveis e que a tua base de dados aceita ligações de qualquer lado (0.0.0.0/0) ou do teu IP fixo.',
  'The Stripe webhook secret does not match': 'O segredo do webhook do Stripe não coincide',
  'In Stripe, open the webhook endpoint of this site and copy its Signing secret (it starts with whsec_). Save it in Variables under the exact name your code reads, then publish again.': 'No Stripe, abre o webhook deste site e copia o Signing secret (começa por whsec_). Guarda-o nas Variáveis com o nome exato que o teu código lê e publica outra vez.',
  'The API refuses requests from your site': 'A API recusa os pedidos do teu site',
  "Add your site's address, with https://, to the variable your API uses for allowed addresses (for example CLIENT_URL or CORS_ORIGIN), then publish again.": 'Junta o endereço do teu site, com https://, à variável que a tua API usa para os endereços permitidos (por exemplo CLIENT_URL ou CORS_ORIGIN) e publica outra vez.',
  'The app only listens inside its container': 'A app só escuta dentro do seu contentor',
  'Listen on 0.0.0.0 and on the port in the PORT variable, for example app.listen(process.env.PORT, "0.0.0.0").': 'Escuta em 0.0.0.0 e na porta da variável PORT, por exemplo app.listen(process.env.PORT, "0.0.0.0").',
  'The app starts its server twice': 'A app arranca o servidor duas vezes',
  'Start the server only once, on the port in the PORT variable.': 'Arranca o servidor só uma vez, na porta da variável PORT.',
  'The app ran out of memory': 'A app ficou sem memória',
  'The app used all the memory of the plan. Lower its memory use, or move to a plan with more memory in Plans.': 'A app usou toda a memória do plano. Reduz o uso de memória ou muda para um plano com mais memória em Planos.',
  'A package is missing': 'Falta um pacote',
  'Add the package to the dependencies of the project (package.json dependencies, not devDependencies, or requirements.txt), then publish again.': 'Junta o pacote às dependências do projeto (dependencies do package.json, não devDependencies, ou requirements.txt) e publica outra vez.',
  'package.json has no start command': 'O package.json não tem comando de arranque',
  'Add a start script to package.json, for example "start": "node server.js", then publish again.': 'Junta um script start ao package.json, por exemplo "start": "node server.js", e publica outra vez.',
  'A secret the app needs is empty': 'Um segredo de que a app precisa está vazio',
  'Add JWT_SECRET (or the name your code uses) in Variables with a long random value, then publish again.': 'Junta JWT_SECRET (ou o nome que o teu código usa) nas Variáveis com um valor longo e aleatório e publica outra vez.',
  'The app cannot find an address': 'A app não encontra um endereço',
  'An address in your variables does not exist. Check its spelling in Variables, then publish again.': 'Um endereço nas tuas variáveis não existe. Confirma como está escrito nas Variáveis e publica outra vez.',
  'No deployments yet': 'Ainda sem publicações',
  'A deployment starts when you push to a connected repository, or when you press Deploy on a web service or worker in a project.': 'Uma publicação começa quando envias código para o GitHub ou quando carregas em Publicar.',
  'Go to Projects': 'Ir para os projetos', 'Commit': 'Versão', 'Started': 'Quando', 'Roll back': 'Voltar a esta versão',
  'Manual deployment': 'Publicação manual', 'Provision database': 'Criar base de dados', 'latest commit': 'versão mais recente',
  'Build output and the output of your running services, per deployment.': 'O que aconteceu em cada publicação, passo a passo.',
  'No log lines yet.': 'Ainda sem registos.', 'No sources': 'Sem registos',
  'Waiting for the FBNEX Cloud Engine to pick up this deployment.': 'À espera de vez. Começa dentro de momentos.',
  'No deployments yet, so no logs. Deploy a service from its project.': 'Ainda não publicaste nada, por isso não há registos.',
  'This deployment does not exist or belongs to another account.': 'Esta publicação não existe ou pertence a outra conta.',
  'Log lines': 'Registos',

  // databases
  'Managed PostgreSQL and Redis, reachable from your services over the private network.': 'Bases de dados prontas a usar, ligadas sozinhas aos teus sites.',
  'No databases yet': 'Ainda sem bases de dados',
  'Databases are created inside a project. Create a project first, then add PostgreSQL or Redis to it.': 'As bases de dados vivem dentro de um projeto.',
  'Open a project and add a PostgreSQL or Redis service to it.': 'O assistente cria uma base de dados sozinho quando o teu site precisa.',
  'Name': 'Nome', 'Engine': 'Tipo', 'Last backup': 'Última cópia de segurança', 'Download': 'Descarregar',
  'First backup within a day': 'A primeira cópia é feita dentro de um dia',

  // domains
  'Point your own domain at a web service. HTTPS certificates are issued and renewed automatically.': 'Usa o teu próprio endereço (domínio). O cadeado de segurança (HTTPS) é tratado sozinho.',
  'Add domain': 'Juntar domínio', 'Add a domain': 'Juntar um domínio', 'No domains yet': 'Ainda sem domínios',
  'Domain': 'Domínio', 'Waiting for DNS': 'À espera do DNS', 'Active': 'Ativo', 'DNS changed': 'DNS alterado',
  'Prove it is yours: TXT record': 'Prova que é teu: registo TXT',
  'Use a domain or subdomain you own. After saving, add the DNS record shown on this page at your registrar.': 'Usa um domínio que seja teu. Depois de guardar, junta os registos DNS indicados no sítio onde compraste o domínio.',
  'The domain stops pointing at the service on FBNEX. Remember to remove its DNS record too.': 'O domínio deixa de abrir o teu site no FBNEX. Lembra-te de apagar também o registo DNS.',
  'Remove domain': 'Remover domínio', 'Create a web service first: domains point at web services.': 'Publica primeiro um site: os domínios apontam para sites.',

  // settings
  'Profile, account, GitHub and plan.': 'Perfil, conta, GitHub, língua e plano.', 'Workspace, account and plan.': 'Espaço, conta e plano.',
  'Profile': 'Perfil', 'How your name appears in the dashboard.': 'Como o teu nome aparece.', 'Display name': 'Nome',
  'Email': 'Email', 'Used to sign in. Changing it arrives later.': 'Usado para entrares. Em breve vais poder mudá-lo.',
  'Save changes': 'Guardar alterações', 'Account': 'Conta', 'Signed in': 'Com sessão iniciada', 'Not signed in': 'Sem sessão',
  'Send password reset email': 'Enviar email para mudar a palavra-passe', 'Plan and billing': 'Plano e pagamentos', 'Free': 'Grátis',
  'No payment method is needed during the preview.': 'Não precisas de meio de pagamento durante o pré-lançamento.',
  'Upgrade plan': 'Mudar de plano', 'Workspace': 'Espaço', 'Workspace name': 'Nome do espaço',
  'These settings can be saved once a backend is connected.': 'Estas definições ficam guardadas quando houver sessão.',
  'Shown in the sidebar and in invitations.': 'Aparece no menu e nos convites.',
  'The backend is not configured, so the dashboard runs in preview mode.': 'Sem servidor ligado: estás em modo de pré-visualização.',
  'Install the FBNEX GitHub App and choose repositories.': 'Instala a app do FBNEX no GitHub e escolhe os repositórios.',
  'Sync repositories': 'Atualizar repositórios', 'FBNEX project': 'Projeto no FBNEX', 'Not selected': 'Nenhum', 'Action': 'Ação',
  'No repositories synchronized yet.': 'Ainda sem repositórios.', 'Language': 'Língua',
  'Choose the language of the dashboard.': 'Escolhe a língua do painel.',

  // variables
  'Add variable': 'Juntar variável', 'Value': 'Valor', 'No variables yet.': 'Ainda sem variáveis.',
  'Capital letters, digits and underscores. Applied on the next deployment.': 'Letras maiúsculas, números e _. Aplica-se na próxima publicação.',
  'The connection URL appears here once the database is provisioned.': 'O endereço de ligação aparece aqui depois de a base de dados ser criada.',
  'Services in this project receive this address automatically. It works only inside the project network.': 'Os sites deste projeto recebem este endereço sozinhos. Só funciona dentro do projeto.',
  'Environment variables this service runs with, together with the database URLs of its project. Changes apply on the next deployment.': 'Definições secretas do teu site (por exemplo chaves de serviços). Aplicam-se na próxima publicação.',

  // placeholders and dialogs
  'Paid plans are not available yet': 'Ainda não há planos pagos',
  'FBNEX is free during the preview. Plans and prices will be published before launch, and nothing is charged until then.': 'O FBNEX é grátis no pré-lançamento. Os preços são publicados antes do lançamento e até lá não se cobra nada.',
  'GitHub connection is not available yet': 'Ainda não dá para ligar o GitHub',
  'Connecting repositories needs a signed-in account. In preview mode nothing is stored.': 'Para ligar o GitHub precisas de ter sessão iniciada.',
  'The backend is not configured': 'O servidor não está configurado',
  'A new deployment of that commit is built and replaces the current one once it is healthy.': 'Essa versão é publicada outra vez e substitui a atual quando estiver pronta.',

  // the publish assistant
  'Publish your site in three steps': 'Publica o teu site em três passos',
  'Where is your site?': 'Onde está o teu site?', 'Check the site': 'Verificar o site', 'Publish': 'Publicar',
  'Paste the link of your GitHub repository': 'Cola o link do teu repositório no GitHub',
  'Where you bought the domain (its DNS settings), create the two records shown under each domain: one that points it to FBNEX and a TXT that proves it is yours. Keep your email records (MX, SPF) as they are. FBNEX checks every minute and turns HTTPS on by itself.': 'No sítio onde compraste o domínio (definições de DNS), cria os dois registos que aparecem por baixo de cada domínio: um que o aponta para o FBNEX e um TXT que prova que é teu. Mantém os registos de email (MX, SPF) como estão. O FBNEX verifica a cada minuto e liga o HTTPS sozinho.',
  'the address of the site, once it is published': 'o endereço do site, depois de publicado',
  // AI assistants (the FBNEX MCP) and the page where an app asks to connect
  'AI assistants (MCP)': 'Assistentes de IA (MCP)',
  'Manage your sites by talking to Claude or ChatGPT: publish, read errors, save variables, connect domains. They never delete anything nor pay.': 'Gere os teus sites a conversar com o Claude ou o ChatGPT: publicar, ler erros, guardar variáveis, ligar domínios. Nunca apagam nada nem pagam.',
  'Address of the FBNEX connector': 'Endereço do conector FBNEX', 'Copy': 'Copiar', 'Copied.': 'Copiado.',
  '(claude.ai or the app): Settings, Connectors, Add custom connector, paste the address.': '(claude.ai ou a app): Definições, Conectores, Adicionar conector personalizado, cola o endereço.',
  ': run': ': corre',
  ': Settings, Apps and Connectors, Advanced settings, Developer mode, then Create and paste the address. On Plus and Pro, ChatGPT can only look; to publish and change things it needs Business, Enterprise or Edu.': ': Definições, Apps e Conectores, Definições avançadas, Modo de programador, depois Criar e cola o endereço. No Plus e no Pro o ChatGPT só consegue ver; para publicar e mudar coisas precisa do Business, Enterprise ou Edu.',
  'The first time, you sign in to FBNEX and press Allow.': 'Da primeira vez, entras no FBNEX e carregas em Permitir.',
  'Connected apps': 'Apps ligadas', 'No app connected yet.': 'Ainda não há apps ligadas.',
  'It stops managing your sites at once. You can connect it again later.': 'Deixa de gerir os teus sites de imediato. Podes voltar a ligá-la mais tarde.',
  'Connect an app': 'Ligar uma app', 'Checking the request…': 'A verificar o pedido…',
  'wants to manage your FBNEX sites for you.': 'quer gerir os teus sites FBNEX por ti.',
  'FBNEX does not know this app. Allow it only if you added it yourself.': 'O FBNEX não conhece esta app. Autoriza só se fores tu que a adicionaste.',
  'It will be able to:': 'Vai poder:', 'It will never:': 'Nunca vai:',
  'See your sites, their state and their logs': 'Ver os teus sites, o estado e os registos',
  'Publish a GitHub repository and publish your sites again': 'Publicar um repositório do GitHub e voltar a publicar os teus sites',
  'Save variables of your sites': 'Guardar variáveis dos teus sites', 'Connect your own domains': 'Ligar os teus domínios',
  'Delete a site, a variable or a domain': 'Apagar um site, uma variável ou um domínio',
  'Pay, change your plan or see your card': 'Pagar, mudar o teu plano ou ver o teu cartão',
  'After you answer, you go back to': 'Depois de responderes, voltas para',
  '. You can disconnect the app at any time in Settings.': '. Podes desligar a app quando quiseres em Definições.',
  'Deny': 'Recusar',
  'An app asks to connect to your account.': 'Uma app pede para se ligar à tua conta.',
  'Connected. Going back to the app…': 'Ligada. A voltar para a app…', 'Denied. Going back to the app…': 'Recusada. A voltar para a app…',
  'Connected. You can close this page and go back to the app.': 'Ligada. Podes fechar esta página e voltar para a app.',
  'Denied. You can close this page.': 'Recusada. Podes fechar esta página.',
  'This link is not complete.': 'Este link não está completo.',
  'Start again from the app (Claude, ChatGPT…) that sent you here.': 'Começa outra vez a partir da app (Claude, ChatGPT…) que te trouxe aqui.',
  'This request is no longer valid.': 'Este pedido já não é válido.',
  'This app returns to an address that is not secure (not https), so it cannot be allowed.': 'Esta app volta para um endereço que não é seguro (não é https), por isso não pode ser autorizada.',
  'Folder of the app': 'Pasta da app', 'Check this folder': 'Verificar esta pasta', 'The whole repository': 'O repositório inteiro',
  'If the repository holds a frontend and a backend, write the folder to publish here, for example backend. Leave it empty for the whole repository.': 'Se o repositório tem um frontend e um backend, escreve aqui a pasta a publicar, por exemplo backend. Deixa vazio para publicar o repositório inteiro.',
  'Write the folder like backend or apps/api: letters, numbers, dots and dashes, no "..".': 'Escreve a pasta assim: backend ou apps/api (letras, números, pontos e traços, sem "..").',
  'Or pick one of your connected repositories': 'Ou escolhe um dos teus repositórios ligados', 'Continue': 'Continuar', 'Back': 'Voltar',
  'Checking your code…': 'A ver o teu código…', 'What FBNEX found': 'O que o FBNEX encontrou',
  'Name of the site': 'Nome do site', 'Used in its address. Lowercase letters, numbers and dashes.': 'Aparece no endereço. Letras minúsculas, números e traços.',
  'Also create a PostgreSQL database': 'Criar também uma base de dados PostgreSQL',
  'Also create a Redis database': 'Criar também uma base de dados Redis',
  'Your code seems to use one. It is connected to your site on its own.': 'O teu código parece usar uma. Fica ligada ao site sozinha.',
  'Publishing your site': 'A publicar o teu site', 'In the queue': 'Na fila', 'Preparing your code': 'A preparar o código',
  'Starting your site': 'A arrancar o site', 'Online': 'No ar', 'Your site is online': 'O teu site está no ar',
  'Open my site': 'Abrir o meu site', 'See what happened': 'Ver o que aconteceu', 'Something went wrong': 'Algo correu mal',
  'This usually takes one to three minutes. You can leave this page; publishing continues.': 'Costuma demorar entre um e três minutos. Podes sair desta página; a publicação continua.',
  'Every time you send new code to GitHub, FBNEX publishes it again on its own.': 'Sempre que envias código novo para o GitHub, o FBNEX volta a publicar sozinho.',
  'A static site (HTML)': 'Um site simples (HTML)', 'A Node.js app': 'Uma aplicação Node.js',
  'A Node.js site that is built first (React, Vue, Vite…)': 'Um site Node.js que é preparado antes (React, Vue, Vite…)',
  'A Python app': 'Uma aplicação Python', 'A Go app': 'Uma aplicação Go', 'An app with its own Dockerfile': 'Uma aplicação com Dockerfile próprio',
  'FBNEX could not recognise this repository.': 'O FBNEX não reconheceu este repositório.',
  'It needs one of these files at the top of the repository: index.html, package.json, requirements.txt, go.mod or Dockerfile.': 'Precisa de um destes ficheiros na pasta principal do repositório: index.html, package.json, requirements.txt, go.mod ou Dockerfile.',
  'That does not look like a GitHub repository link.': 'Isso não parece um link de um repositório do GitHub.',
  'FBNEX could not open this repository. Check the link; if it is private, connect GitHub in Settings first.': 'O FBNEX não conseguiu abrir este repositório. Confirma o link; se for privado, liga primeiro o GitHub nas Definições.',
  'Ready to publish.': 'Pronto a publicar.',
  'The app must start on the port given in the PORT variable. Most frameworks do this already.': 'A aplicação tem de arrancar na porta indicada pela variável PORT. A maioria já faz isso sozinha.',
  'Add a "start" script to package.json, or FBNEX will not know how to start the app.': 'Junta um script "start" ao package.json, senão o FBNEX não sabe como arrancar a aplicação.',
  'Add a Procfile with a "web:" line, or a main.py or app.py file.': 'Junta um Procfile com uma linha "web:", ou um ficheiro main.py ou app.py.',

  // overview
  'Drop the folder of your site here, or paste the link of its GitHub repository. FBNEX does the rest.': 'Arrasta para aqui a pasta do teu site, ou cola o link do repositório no GitHub. O FBNEX trata do resto.',
  "Drop your site's folder here": 'Arrasta para aqui a pasta do teu site', 'Or paste a GitHub link': 'Ou cola um link do GitHub',
  'Your sites': 'Os teus sites', 'All projects': 'Todos os projetos', 'Publishing': 'A publicar',
  'Needs attention': 'Precisa de atenção', 'Not published': 'Por publicar', 'No address yet': 'Ainda sem endereço',
  'Follow': 'Acompanhar', 'Manage': 'Gerir',
  'No sites yet. Publish your first one above: it takes about a minute.': 'Ainda não tens sites. Publica o primeiro aqui em cima: demora cerca de um minuto.',

  // help and administration
  'No plan': 'Sem plano', 'Fixed outbound IP': 'IP de saída fixo', '€5 / month': '5 € / mês', 'Add the fixed IP': 'Juntar o IP fixo',
  'Your fixed IP:': 'O teu IP fixo:', 'Available with any paid plan.': 'Disponível com qualquer plano pago.', 'Fixed IP': 'IP fixo',
  'Your sites always reach the internet from the same address, so you can allow it in the firewall of a bank, a payment provider or a database. It is shared by the sites on FBNEX and never changes without notice.': 'Os teus sites saem sempre para a internet pelo mesmo endereço, para o autorizares na firewall de um banco, de um serviço de pagamentos ou de uma base de dados. É partilhado pelos sites do FBNEX e nunca muda sem aviso.',
  'Your free trial has ended. Choose a plan to publish your sites again; their files and data are kept.': 'O teu teste grátis acabou. Escolhe um plano para voltares a publicar os teus sites; os ficheiros e os dados ficam guardados.',
  'Your free trial has ended. Choose a plan on the Plans page to publish.': 'O teu teste grátis acabou. Escolhe um plano na página Planos para publicares.',
  'The fixed IP is not on sale yet. Write to us on the Help page.': 'O IP fixo ainda não está à venda. Escreve-nos na página Ajuda.',
  'The fixed IP is added to a paid plan. Choose Starter, Pro or Business first.': 'O IP fixo junta-se a um plano pago. Escolhe primeiro Starter, Pro ou Business.',
  'Your fixed IP is already active.': 'O teu IP fixo já está ativo.',
  'Your payments': 'Os teus pagamentos', 'Subscriptions': 'Subscrições', 'Card': 'Cartão', 'Invoices': 'Faturas', 'Number': 'Número', 'Total': 'Total', 'State': 'Estado',
  'No active subscription.': 'Sem subscrições ativas.', 'No card on file.': 'Sem cartão guardado.', 'Change card or cancel': 'Mudar cartão ou cancelar',
  'Download PDF': 'Descarregar PDF', 'Pay now': 'Pagar agora', 'Paid': 'Paga', 'To pay': 'Por pagar', 'Cancelled': 'Cancelada', 'Not paid': 'Não paga', 'Draft': 'Rascunho',
  'Payment failed': 'Pagamento falhou', 'Update your card to keep the plan.': 'Atualiza o cartão para manteres o plano.',
  'View as customer': 'Ver como cliente', 'Off: my administrator account': 'Desligado: a minha conta de administrador', 'Free trial': 'Teste grátis', 'Trial ended (no plan)': 'Teste acabado (sem plano)',
  'Preview only: nothing is paid or saved.': 'Só pré-visualização: nada é pago nem guardado.', 'Your account never pays. Pick a customer to see what they see.': 'A tua conta nunca paga. Escolhe um cliente para veres o que ele vê.',
  'Preview: a customer would now go to the Stripe payment page. Nothing was charged.': 'Pré-visualização: um cliente iria agora para a página de pagamento do Stripe. Nada foi cobrado.',
  'Preview: a customer would now open Stripe to change the card or cancel.': 'Pré-visualização: um cliente abriria agora o Stripe para mudar o cartão ou cancelar.',
  'Administrator accounts do not pay. Use "View as customer" on the Plans page to see what customers see.': 'As contas de administrador não pagam. Usa "Ver como cliente" na página Planos para veres o que os clientes veem.',
  'Server capacity': 'Capacidade do servidor',
  'FBNEX is full right now, so new sites wait a little. Your running sites are not affected; try again later.': 'O FBNEX está cheio neste momento, por isso os sites novos esperam um pouco. Os teus sites que já estão no ar não são afetados; tenta mais tarde.',
  'Start 7 free days': 'Começar 7 dias grátis', 'Create your account, then start Site or Starter with 7 free days.': 'Cria a tua conta e começa o Site ou o Starter com 7 dias grátis.',
  'Choose a plan to publish your sites. Site and Starter start with 7 free days: we ask for a card and charge only from day 8.': 'Escolhe um plano para publicares os teus sites. O Site e o Starter começam com 7 dias grátis: pedimos o cartão e só cobramos a partir do 8.º dia.',
  'Choose a plan on the Plans page to publish. Site and Starter start with 7 free days.': 'Escolhe um plano na página Planos para publicares. O Site e o Starter começam com 7 dias grátis.',
  'Thank you! We are confirming your payment with Stripe; this page updates on its own in a few seconds.': 'Obrigado! Estamos a confirmar o pagamento com o Stripe; esta página atualiza-se sozinha em poucos segundos.',
  'https://github.com/your-name/your-site': 'https://github.com/o-teu-nome/o-teu-site',
  'Main': 'Principal', 'Resources': 'Recursos', 'Account': 'Conta', 'Main menu': 'Menu principal', 'Language': 'Língua',
  'No plan yet': 'Ainda sem plano', 'No sites yet.': 'Ainda não tens sites.', 'Recommended': 'Recomendado',
  'Start your plan to publish': 'Ativa o teu plano para publicares', 'Start 7 free days': 'Começar 7 dias grátis', 'See plans': 'Ver planos',
  'Your free trial has ended': 'O teu teste grátis terminou', 'Your sites are offline, but their files and databases are kept. Choose a plan to publish them again.': 'Os teus sites estão desligados, mas os ficheiros e as bases de dados ficam guardados. Escolhe um plano para os voltares a publicar.',
  'Choose a plan before then to keep your sites online.': 'Escolhe um plano antes disso para manteres os sites no ar.',
  'Publishing is paused for your account': 'A publicação está suspensa na tua conta',
  'Your sites and data are kept. Write to us on the Help page to know why and how to publish again.': 'Os teus sites e dados estão guardados. Escreve-nos na página Ajuda para saberes porquê e como voltar a publicar.', 'Open Help': 'Abrir a Ajuda',
  'Your first steps': 'Os teus primeiros passos', 'Start your plan': 'Ativa o teu plano', 'Starter has 7 free days.': 'O Starter tem 7 dias grátis.',
  'Publish your first site': 'Publica o teu primeiro site', 'Drop a folder or paste a GitHub link.': 'Arrasta uma pasta ou cola um link do GitHub.',
  'Connect your domain': 'Liga o teu domínio', 'Use your own address, such as mysite.pt.': 'Usa o teu próprio endereço, como meusite.pt.', '(optional)': '(opcional)', 'Done': 'Feito', 'To do': 'Por fazer',
  '7 free days on Starter. We ask for a card and charge only from day 8.': '7 dias grátis no Starter. Pedimos cartão; só cobramos ao 8.º dia.',
  '7 free days on Site and Starter. We ask for a card and charge only from day 8.': '7 dias grátis no Site e no Starter. Pedimos cartão; só cobramos ao 8.º dia.',
  'For one simple site': 'Para um site simples', 'Choose Site': 'Escolher Site', 'Or pay 36 € a year (3 € / month)': 'Ou paga 36 € por ano (3 € / mês)',
  '1 simple site (HTML, CSS and images)': '1 site simples (HTML, CSS e imagens)', '100 MB of uploaded files': '100 MB de ficheiros enviados',
  'No apps and no database (Starter has them)': 'Sem apps nem base de dados (o Starter tem)', 'Available with Starter, Pro and Business.': 'Disponível no Starter, Pro e Business.',
  'The Site plan publishes simple sites (HTML, CSS and images). This one is an app, so it needs the Starter plan or above: change it on the Plans page.': 'O plano Site publica sites simples (HTML, CSS e imagens). Este é uma app, por isso precisa do plano Starter ou superior: muda na página Planos.',
  'The Site plan is not on sale yet. Choose Starter, or write to us on the Help page.': 'O plano Site ainda não está à venda. Escolhe o Starter, ou escreve-nos na página Ajuda.',
  'The fixed IP is added to Starter, Pro or Business. Choose one of them first.': 'O IP fixo junta-se ao Starter, Pro ou Business. Escolhe um deles primeiro.',
  'Limits': 'Limites',
  'Charged today': 'Cobrado hoje', 'Every plan includes HTTPS, automatic updates from GitHub and help in Portuguese.': 'Todos os planos incluem HTTPS, atualizações automáticas pelo GitHub e ajuda em português.',
  'Put your site online': 'Põe o teu site no ar', 'Link of your GitHub repository': 'Link do teu repositório no GitHub', 'Paste the link of your GitHub repository': 'Cola o link do teu repositório no GitHub', 'Publish': 'Publicar',
  'Drop files to publish': 'Arrasta os ficheiros para publicar', 'Drop a folder or a .zip here, or': 'Arrasta para aqui uma pasta ou um .zip, ou', 'choose a folder': 'escolhe uma pasta', 'or': 'ou', 'a ZIP file': 'um ficheiro ZIP',
  'Import from GitHub': 'Importar do GitHub', 'Connect your repository and publish on every push.': 'Liga o teu repositório e publica a cada push.', 'Read the guide': 'Ler o guia', 'What runs on FBNEX, domains, databases and limits.': 'O que corre no FBNEX, domínios, bases de dados e limites.',
  'Add it to your plan for 5 € a month.': 'Juntas ao teu plano por 5 € por mês.', 'Your fixed address appears right here.': 'O teu endereço fixo aparece logo aqui.', 'Copy it into the allow list of your bank, payment provider or database.': 'Copias para a lista de endereços autorizados do teu banco, serviço de pagamentos ou base de dados.',
  'Plans': 'Planos', 'Plan': 'Plano', 'See plans': 'Ver planos', 'Trial': 'Teste', 'Your plan': 'O teu plano', 'Most chosen': 'O mais escolhido',
  'Choose Starter': 'Escolher Starter', 'Choose Pro': 'Escolher Pro', 'Choose Business': 'Escolher Business',
  'To try one simple site': 'Para experimentar um site simples', 'For freelancers': 'Para freelancers', 'For developers': 'Para programadores', 'For agencies and companies': 'Para agências e empresas',
  '/ month': '/ mês', '1 site running': '1 site a funcionar', '1 database with daily backups': '1 base de dados com cópias diárias', 'No database': 'Sem base de dados',
  'Your own domain with HTTPS': 'O teu próprio domínio com HTTPS', 'Address on fbnex.com with HTTPS': 'Endereço em fbnex.com com HTTPS',
  'Automatic updates from GitHub': 'Atualizações automáticas pelo GitHub', 'Help in Portuguese, with the FBNEX assistant': 'Ajuda em português, com o assistente FBNEX',
  'Included after the trial': 'Fica incluído depois do teste',
  'Prices in euros with VAT included. Change plan or cancel at any time.': 'Preços em euros com IVA incluído. Muda de plano ou cancela quando quiseres.',
  'Thank you! Your payment went through; the new plan appears here within a minute.': 'Obrigado! O pagamento foi feito; o novo plano aparece aqui dentro de um minuto.',
  'Manage payment and invoices': 'Gerir pagamento e faturas',
  "Secure card payment through Stripe. Need an invoice with your company's VAT number, or to pay by bank transfer? Write to us in": 'Pagamento seguro com cartão através do Stripe. Precisas de fatura com o NIF da tua empresa, ou de pagar por transferência? Escreve-nos na',
  'Start with a 7-day free trial. No card needed.': 'Começa com 7 dias de teste grátis. Sem cartão.',
  'Free plan: 1 site, no database and no own domain.': 'Plano grátis: 1 site, sem base de dados e sem domínio próprio.',
  '1 day left': 'falta 1 dia', 'Trial ended': 'o teste acabou',
  'Payments are not switched on yet. Write to us on the Help page to choose a plan.': 'Os pagamentos ainda não estão ligados. Escreve-nos na página Ajuda para escolheres um plano.',
  'Payments are not switched on yet.': 'Os pagamentos ainda não estão ligados.',
  'You have no payments yet. Choose a plan first.': 'Ainda não tens pagamentos. Escolhe primeiro um plano.',
  'Could not open the payment page. Try again in a moment.': 'Não foi possível abrir a página de pagamento. Tenta daqui a pouco.',
  'Could not open the billing page. Try again in a moment.': 'Não foi possível abrir a página de pagamentos. Tenta daqui a pouco.',
  'The payment page did not open. Try again in a moment.': 'A página de pagamento não abriu. Tenta daqui a pouco.',
  'Your own domain is included from the Starter plan. Choose a plan on the Plans page.': 'O domínio próprio está incluído a partir do plano Starter. Escolhe um plano na página Planos.',
  'Help': 'Ajuda', 'Ask us anything about your sites. The FBNEX assistant answers in a few minutes, and the team the same day if needed.': 'Pergunta-nos o que quiseres sobre os teus sites. O assistente FBNEX responde em poucos minutos, e a equipa no próprio dia se for preciso.',
  'FBNEX assistant:': 'Assistente FBNEX:', 'FBNEX team:': 'Equipa FBNEX:', 'Assistant (automatic):': 'Assistente (automático):',
  'Automatic answer. The FBNEX team also reads your request and answers here if needed.': 'Resposta automática. A equipa FBNEX também lê o teu pedido e responde aqui se for preciso.',
  'Automatic answer.': 'Resposta automática.', 'The FBNEX assistant is writing an answer…': 'O assistente FBNEX está a escrever uma resposta…',
  'Ask for help': 'Pedir ajuda', 'What is it about?': 'Sobre o que é?', 'For example: my site does not open': 'Por exemplo: o meu site não abre',
  'Tell us what happened': 'Conta-nos o que aconteceu', 'Send': 'Enviar',
  'The name of the site and what you expected help us most. Never write passwords here.': 'O nome do site e o que esperavas que acontecesse ajudam-nos muito. Nunca escrevas palavras-passe aqui.',
  'Your requests': 'Os teus pedidos', 'You have not asked anything yet.': 'Ainda não pediste ajuda.', 'We have not answered yet.': 'Ainda não respondemos.',
  'Sent. We will answer here.': 'Enviado. Respondemos aqui.', 'Open': 'Aberto', 'Answered': 'Respondido', 'Closed': 'Fechado',
  'Help requests, accounts and every site on FBNEX.': 'Pedidos de ajuda, contas e todos os sites do FBNEX.',
  'Help requests': 'Pedidos de ajuda', 'Nothing open': 'Nada em aberto', 'Nobody has asked for help yet.': 'Ainda ninguém pediu ajuda.',
  'Your answer:': 'A tua resposta:', 'Write an answer': 'Escreve uma resposta', 'Send answer': 'Enviar resposta', 'Close': 'Fechar',
  'Answer sent.': 'Resposta enviada.', 'Request closed.': 'Pedido fechado.', 'Admin': 'Admin',
  'Limits (parts, storage)': 'Limites (partes, espaço)', 'Parts that may run': 'Partes que podem funcionar', 'Storage in MB': 'Espaço em MB',
  'Use 0 to 100 parts and 0 to 10000 MB.': 'Usa de 0 a 100 partes e de 0 a 10000 MB.',
  'Every site': 'Todos os sites', 'Owner': 'Dono', 'Address': 'Endereço', 'State': 'Estado', 'Site': 'Site', 'Remove site': 'Remover site',
  'No sites yet.': 'Ainda não há sites.',

  // database errors shown to people (api.js fail())
  'Some of the values are not allowed. Check the fields and try again.': 'Alguns valores não são permitidos. Verifica os campos e tenta outra vez.',
  'You do not have permission to do that.': 'Não tens permissão para fazer isso.',
  'That name is already used. Choose another one.': 'Esse nome já está a ser usado. Escolhe outro.',

  // sign in with GitHub or Google
  'Welcome back to your FBNEX workspace.': 'Bem-vindo de volta ao FBNEX.',
  'Start on the Free plan. No payment details needed.': 'Começa no plano grátis. Não pedimos dados de pagamento.',
  'We will email you a link to choose a new password.': 'Enviamos-te um email com um link para escolheres uma palavra-passe nova.',
  'Enter the new password for your account.': 'Escreve a palavra-passe nova da tua conta.',
  'Or continue with': 'Ou continua com',
  'Sign-in was cancelled. Try again, or use your email and password.': 'O início de sessão foi cancelado. Tenta outra vez, ou usa o teu email e palavra-passe.',
  'Sign-in with that account did not work. Try again.': 'Não foi possível entrar com essa conta. Tenta outra vez.',

  // administration and quotas
  'The last 90 days are kept. Nobody can edit or delete them, so you can always see who changed what.': 'Guardamos os últimos 90 dias. Ninguém os pode alterar nem apagar, por isso vês sempre quem mudou o quê.',
  'Your own database': 'A tua própria base de dados', 'Neon, Supabase or any PostgreSQL. It does not count towards the databases of your plan.': 'Neon, Supabase ou qualquer PostgreSQL. Não conta para as bases de dados do teu plano.',
  'In the Neon dashboard, press Connect and copy the connection string.': 'No painel da Neon, carrega em Connect e copia a connection string.',
  'In Connect, copy the Session pooler address, not the direct one.': 'Em Connect, copia o endereço Session pooler, não o direto.',
  'Other PostgreSQL': 'Outro PostgreSQL', 'Any address that starts with postgres:// or postgresql://.': 'Qualquer endereço que comece por postgres:// ou postgresql://.',
  'Publish again': 'Publicar de novo', 'Disconnect': 'Desligar', 'Connection address': 'Endereço de ligação', 'Connect and publish': 'Ligar e publicar',
  'Saved privately and never shown in full. Your site is published again to use it.': 'Guardado em privado e nunca mostrado por inteiro. O teu site é publicado de novo para o usar.',
  'Publish a site first; then connect its database here.': 'Publica primeiro um site; depois liga aqui a base de dados dele.', 'Databases by FBNEX': 'Bases de dados do FBNEX', 'Address not readable': 'Endereço ilegível',
  'Managed PostgreSQL and Redis, reachable from your services over the private network, or your own database from Neon, Supabase or elsewhere.': 'PostgreSQL e Redis geridos pelo FBNEX, na rede privada dos teus sites, ou a tua própria base de dados da Neon, do Supabase ou de outro sítio.',
  'Paste an address that starts with postgres:// or postgresql://.': 'Cola um endereço que comece por postgres:// ou postgresql://.',
  'This address is not complete. Copy it again from Neon or Supabase.': 'Este endereço não está completo. Copia-o outra vez da Neon ou do Supabase.',
  'The address needs the user, the password and the server. Copy it again.': 'O endereço precisa do utilizador, da palavra-passe e do servidor. Copia-o outra vez.',
  'Database connected. Your site is being published again to use it.': 'Base de dados ligada. O teu site está a ser publicado de novo para a usar.',
  'The site is published again without it. The database and its data stay where they are (Neon, Supabase…).': 'O site é publicado de novo sem ela. A base de dados e os dados ficam onde estão (Neon, Supabase…).',
  'Provider': 'Fornecedor', 'Other MySQL': 'Outro MySQL', 'Auth token': 'Token de acesso', 'Service account (JSON)': 'Conta de serviço (JSON)',
  'An address that starts with postgres:// or postgresql://.': 'Um endereço que comece por postgres:// ou postgresql://.',
  'In Connect, create a password and copy the mysql:// address.': 'Em Connect, cria uma palavra-passe e copia o endereço mysql://.',
  'An address that starts with mysql://.': 'Um endereço que comece por mysql://.',
  'In Connect, choose Drivers and copy the mongodb+srv:// address. In Network Access, allow 0.0.0.0/0 or your fixed IP.': 'Em Connect, escolhe Drivers e copia o endereço mongodb+srv://. Em Network Access, permite 0.0.0.0/0 ou o teu IP fixo.',
  'Copy the address that starts with rediss:// or redis://.': 'Copia o endereço que começa por rediss:// ou redis://.',
  'Copy the libsql:// address of the database and create a token for it.': 'Copia o endereço libsql:// da base de dados e cria um token para ela.',
  'In Project settings, Service accounts, generate a private key and paste the whole JSON file.': 'Em Definições do projeto, Contas de serviço, gera uma chave privada e cola o ficheiro JSON inteiro.',
  'Saved privately and never shown in full. Your code reads it as': 'Guardado em privado e nunca mostrado por inteiro. O teu código lê-o como',
  '; your site is published again to use it.': '; o teu site é publicado de novo para o usar.',
  'Neon, Supabase, PlanetScale, MongoDB, Redis, Turso, Firebase and more. It does not count towards the databases of your plan.': 'Neon, Supabase, PlanetScale, MongoDB, Redis, Turso, Firebase e outras. Não conta para as bases de dados do teu plano.',
  'Managed PostgreSQL and Redis on the private network of your sites, or your own database from Neon, PlanetScale, MongoDB, Turso, Firebase or elsewhere.': 'PostgreSQL e Redis geridos pelo FBNEX, na rede privada dos teus sites, ou a tua própria base de dados da Neon, PlanetScale, MongoDB, Turso, Firebase ou de outro sítio.',
  'Paste the whole JSON file you downloaded from Firebase.': 'Cola o ficheiro JSON inteiro que descarregaste do Firebase.',
  'This is not a Firebase service account file. Generate a private key in Service accounts.': 'Este não é um ficheiro de conta de serviço do Firebase. Gera uma chave privada em Contas de serviço.',
  'This file is too long. Paste only the service account JSON.': 'Este ficheiro é demasiado grande. Cola só o JSON da conta de serviço.',
  'Paste the token of the database (turso db tokens create).': 'Cola o token da base de dados (turso db tokens create).',
  'Use your own database?': 'Usar a tua própria base de dados?', 'No': 'Não',
  'Publish a site first; then connect its database here, or choose it while you publish.': 'Publica primeiro um site e liga aqui a base de dados dele, ou escolhe-a enquanto publicas.',
  'A PHP app': 'Uma app PHP', 'A Ruby app': 'Uma app Ruby', 'A Java app': 'Uma app Java', 'A Rust app': 'Uma app Rust', 'A Deno app': 'Uma app Deno', 'A .NET app': 'Uma app .NET',
  'Add a Procfile with a "web:" line, a config.ru or an app.rb file.': 'Junta um Procfile com uma linha "web:", um config.ru ou um ficheiro app.rb.',
  'Add a Dockerfile, or the usual file of your language: package.json (Node.js), requirements.txt (Python), go.mod (Go), composer.json (PHP), Gemfile (Ruby), pom.xml (Java), Cargo.toml (Rust), deno.json (Deno), a .csproj (.NET) or index.html.': 'Junta um Dockerfile, ou o ficheiro habitual da tua linguagem: package.json (Node.js), requirements.txt (Python), go.mod (Go), composer.json (PHP), Gemfile (Ruby), pom.xml (Java), Cargo.toml (Rust), deno.json (Deno), um .csproj (.NET) ou index.html.',
  'GitHub is limiting how often FBNEX can read repositories right now. Try again in a few minutes, or connect GitHub in Settings.': 'O GitHub está a limitar quantas vezes o FBNEX pode ler repositórios. Tenta outra vez daqui a alguns minutos, ou liga o GitHub nas Definições.',
  'Site and Starter start with 7 free days.': 'O Site e o Starter começam com 7 dias grátis.', 'Active.': 'Ativo.',
  'Web services and workers are built and run in containers by the FBNEX Cloud Engine: push to the repository, or press Deploy. PostgreSQL and Redis are created with Provision and reachable only from the services of this project, through DATABASE_URL and REDIS_URL.': 'Os sites e os workers são compilados e corridos em contentores pelo motor da FBNEX: envia código para o repositório ou carrega em Publicar. O PostgreSQL e o Redis são criados com Criar e só são acessíveis às partes deste projeto, através de DATABASE_URL e REDIS_URL.',
  'Sign in, deploy a web service, then add a domain such as shop.example.com and point its DNS at the service.': 'Entra, publica um site e depois junta um domínio, como loja.exemplo.pt, e aponta o DNS dele para o site.',
  'Add a domain you own, such as shop.example.com, and connect it to a web service.': 'Junta um domínio teu, como loja.exemplo.pt, e liga-o a um site.',
  'Create a web service in a project first; domains are connected to web services.': 'Cria primeiro um site num projeto: os domínios ligam-se a sites.',
  'No log lines yet. Logs appear here once a service is deployed by the FBNEX Cloud Engine.': 'Ainda não há registos. Aparecem aqui quando o site for publicado.',
  'How to deploy on FBNEX: from an account to a running service with its database and domain.': 'Como publicar na FBNEX: da conta até um site a funcionar, com base de dados e domínio.',
  'Getting started': 'Primeiros passos', 'Create an account to publish a site.': 'Cria uma conta para publicares um site.',
  'Connect the backend to create projects': 'Liga o backend para criares projetos', 'Install the FBNEX app on your GitHub account': 'Instala a app da FBNEX na tua conta do GitHub',
  'Pick the repositories to deploy': 'Escolhe os repositórios a publicar', 'Every push to the main branch starts a deployment': 'Cada envio para o ramo principal publica uma versão nova',
  'Send reset link': 'Enviar link', 'Save password': 'Guardar palavra-passe', 'Enter an email address like name@example.com.': 'Escreve um email como nome@exemplo.pt.',
  'Wrong email or password.': 'Email ou palavra-passe errados.', 'Resend confirmation email': 'Reenviar o email de confirmação',
  'Too many emails were sent in a short time. Wait about an hour, then try again.': 'Foram enviados demasiados emails em pouco tempo. Espera cerca de uma hora e tenta outra vez.',
  'Open the preview': 'Abrir a pré-visualização',
  'Business overview': 'Resumo do negócio', 'Revenue, customers and what needs your attention': 'Receita, clientes e o que precisa da tua atenção',
  'Monthly revenue': 'Receita mensal', 'Estimate from the plans held': 'Estimativa pelos planos ativos', 'Yearly revenue': 'Receita anual',
  'If every customer stays': 'Se todos os clientes ficarem', 'Paying customers': 'Clientes a pagar', 'Sites online': 'Sites no ar', 'Help waiting': 'Ajuda por responder',
  'Exact payments, refunds and fees are in Stripe.': 'Os pagamentos exatos, os reembolsos e as comissões estão no Stripe.',
  'Trials ending in the next 3 days': 'Testes que acabam nos próximos 3 dias', 'Sites that are down': 'Sites fora do ar',
  'Every site is online.': 'Todos os sites estão no ar.',
  'Paste a .env file': 'Colar um ficheiro .env', 'Contents of the .env file': 'Conteúdo do ficheiro .env',
  'One NAME=value per line. Lines starting with # are ignored. Existing variables with the same name are replaced.': 'Uma linha NOME=valor por variável. As linhas começadas por # são ignoradas. As variáveis com o mesmo nome são substituídas.',
  'No NAME=value lines found. Check the format: one NAME=value per line.': 'Não encontrámos linhas NOME=valor. Confirma o formato: uma linha NOME=valor por variável.',
  'Write a name and a value, or paste a .env file.': 'Escreve um nome e um valor, ou cola um ficheiro .env.',
  'created': 'criado', 'updated': 'alterado', 'deleted': 'apagado', 'added': 'adicionada', 'changed': 'alterada', 'removed': 'removida',
  'Administration': 'Administração', 'Accounts': 'Contas', 'Created': 'Criada',
  'Projects / running': 'Projetos / a funcionar', 'Can publish': 'Pode publicar', 
  'Allow': 'Permitir', 'Block': 'Bloquear', 'Nobody is blocked': 'Nenhuma conta bloqueada', 'Blocked': 'Bloqueada',
  'Accounts and who may publish. Every account can publish with a plan; block one here if it breaks the rules.': 'As contas e quem pode publicar. Todas as contas publicam com um plano; bloqueia aqui uma que não cumpra as regras.',
  'Administrators only': 'Só para administradores',

  // publishing without GitHub
  "Or upload your site's files": 'Ou envia os ficheiros do teu site',
  'No GitHub needed: drop the folder of your site here, or choose it. A ZIP file works too. Up to 50 MB.': 'Não precisas de GitHub: arrasta para aqui a pasta do teu site, ou escolhe-a. Também serve um ficheiro ZIP. Até 50 MB.',
  'Choose a folder': 'Escolher pasta', 'Choose a ZIP file': 'Escolher ficheiro ZIP', 'Upload a new version': 'Enviar nova versão',
  'Uploaded files': 'Ficheiros enviados',
  'To change the site, open the project and use Upload a new version.': 'Para mudares o site, abre o projeto e usa Enviar nova versão.',
  'The files are larger than 50 MB. Leave out videos or large images, or publish from GitHub.': 'Os ficheiros têm mais de 50 MB. Deixa de fora vídeos ou imagens grandes, ou publica a partir do GitHub.',
  'This file is not a ZIP FBNEX can open.': 'Este ficheiro não é um ZIP que o FBNEX consiga abrir.',
  'The ZIP is empty.': 'O ZIP está vazio.', 'Nothing to upload: drop a folder or a ZIP file.': 'Nada para enviar: arrasta uma pasta ou um ficheiro ZIP.',
  'The uploaded ZIP is empty or damaged.': 'O ZIP enviado está vazio ou estragado.',
  'The uploaded files are larger than 500 MB once unzipped.': 'Os ficheiros enviados têm mais de 500 MB depois de descompactados.',

  // friendly errors
  'Your site started but did not answer. It must listen on 0.0.0.0 and on the port in the PORT variable.': 'O teu site arrancou mas não respondeu. Tem de usar a porta da variável PORT (e o endereço 0.0.0.0).',
  'Preparing the code failed. Open what happened to see which step went wrong; often a missing file or dependency.': 'A preparação do código falhou. Abre "Ver o que aconteceu" para veres o passo que correu mal; muitas vezes falta um ficheiro ou uma dependência.',
  'The server is low on disk space, so new builds are paused. The running services keep working.': 'O servidor tem pouco espaço; as novas publicações estão em pausa. Os sites no ar continuam a funcionar.',
  'Publishing is paused for your account. Write to us on the Help page to know why.': 'A publicação está suspensa na tua conta. Escreve-nos na página Ajuda para saberes porquê.',
  'Replaced by a newer deployment': 'Substituída por uma publicação mais recente',
  'The engine stopped during this deployment.': 'O sistema reiniciou durante esta publicação. Publica outra vez.',

  // auth page
  'Push to GitHub, FBNEX builds and runs it.': 'Envia o teu código para o GitHub e o FBNEX põe-no na internet.',
  'Create your account': 'Criar conta', 'Create account': 'Criar conta', 'Reset your password': 'Recuperar a palavra-passe', 'Choose a new password': 'Escolhe uma palavra-passe nova',
  'Password': 'Palavra-passe', 'At least 8 characters.': 'Pelo menos 8 caracteres.', 'At least 8 characters, with letters and numbers.': 'Pelo menos 8 caracteres, com letras e números.', 'Forgot your password?': 'Esqueceste-te da palavra-passe?',
  'Hello!': 'Olá!', 'Welcome back': 'Bem-vindo de volta',
  'New to FBNEX? Create your account and start Site or Starter with 7 free days.': 'Ainda não tens conta? Cria a tua conta e começa o Site ou o Starter com 7 dias grátis.',
  'Already have an account? Sign in to see your sites.': 'Já tens conta? Entra para veres os teus sites.',
  'Switch between sign in and create account': 'Trocar entre entrar e criar conta',
  'New to FBNEX?': 'Ainda não tens conta?', 'Create an account': 'Criar conta', 'Already have an account?': 'Já tens conta?',
  'Use at least 8 characters.': 'Usa pelo menos 8 caracteres.', 'Use at least 8 characters, with letters and numbers.': 'Usa pelo menos 8 caracteres, com letras e números.',
  'Profile saved.': 'Perfil guardado.', 'Project updated.': 'Projeto atualizado.', 'Repository selected.': 'Repositório escolhido.',
  'GitHub repositories synchronized.': 'Repositórios atualizados.', 'Repository removed from the FBNEX project.': 'Repositório retirado do projeto.',
};

/* ------------------------------------------------------------ Portuguese, patterns */

const PT_PATTERNS = [
  [/^\+(\d+) in 7 days · \+(\d+) in 30 days$/, '+$1 em 7 dias · +$2 em 30 dias'],
  [/^(\d+) down$/, '$1 fora do ar'],
  [/^1 variable saved\. Deploy (.+) to apply them\. Skipped: (.+)\.$/, '1 variável guardada. Publica $1 para a aplicar. Ignoradas: $2.'],
  [/^1 variable saved\. Deploy (.+) to apply them\.$/, '1 variável guardada. Publica $1 para a aplicar.'],
  [/^(\d+) variables saved\. Deploy (.+) to apply them\. Skipped: (.+)\.$/, '$1 variáveis guardadas. Publica $2 para as aplicar. Ignoradas: $3.'],
  [/^(\d+) variables saved\. Deploy (.+) to apply them\.$/, '$1 variáveis guardadas. Publica $2 para as aplicar.'],
  [/^Active\. Renews on (.+)\.$/, 'Ativo. Renova a $1.'],
  [/^The app is in the folder (.+)\/\. FBNEX builds it from there\.$/, 'A app está na pasta $1/. O FBNEX publica-a a partir daí.'],
  [/^Disconnect (.+)\?$/, 'Desligar $1?'],
  [/^(.+) disconnected\.$/, '$1 desligada.'],
  [/^(.+) Start again from the app\.$/, '$1 Começa outra vez a partir da app.'],
  [/^The folder (.+)\/ is not in this repository, or it is empty\. Check its name on GitHub\.$/, 'A pasta $1/ não existe neste repositório, ou está vazia. Confirma o nome no GitHub.'],
  [/^The folder (.+)\/ is not in the repository\. Check the app folder of the site\.$/, 'A pasta $1/ não existe no repositório. Confirma a pasta da app do site.'],
  [/^Paste an address that starts with (\S+) or (\S+)\.$/, 'Cola um endereço que comece por $1 ou $2.'],
  [/^Paste an address that starts with (\S+)\.$/, 'Cola um endereço que comece por $1.'],
  [/^This address is not complete\. Copy it again from (.+)\.$/, 'Este endereço não está completo. Copia-o outra vez de $1.'],
  [/^Disconnect the database of (.+)\?$/, 'Desligar a base de dados de $1?'],
  [/^Database disconnected\. (.+) is being published again\.$/, 'Base de dados desligada. $1 está a ser publicado de novo.'],
  [/^Database disconnected\. (.+)$/, 'Base de dados desligada. $1'],
  [/^Database saved\. (.+)$/, 'Base de dados guardada. $1'],
  [/^Welcome back, (.+)$/, 'Olá, $1'], [/^Welcome to FBNEX$/, 'Bem-vindo ao FBNEX'],
  [/^just now$/, 'agora mesmo'], [/^(\d+) min ago$/, 'há $1 min'], [/^(\d+) h ago$/, 'há $1 h'], [/^(\d+) d ago$/, 'há $1 d'],
  [/^Automatic updates are on for (.+)\.$/, 'Atualizações automáticas ligadas para $1.'],
  [/^(\d+) earlier versions$/, '$1 versões anteriores'],
  [/^(\d+) services?$/, (m, n) => `${n} ${n === '1' ? 'parte' : 'partes'}`],
  [/^(.+)'s workspace$/, 'Espaço de $1'],
  [/^Project (.+) created\.$/, 'Projeto $1 criado.'], [/^Project (.+) deleted\.$/, 'Projeto $1 apagado.'],
  [/^Service (.+) added\.$/, '$1 juntado ao projeto.'], [/^Service (.+) removed\.$/, '$1 retirado.'],
  [/^Deployment of (.+) queued\.$/, 'Publicação de $1 na fila.'], [/^Rollback to (.+) queued\.$/, 'Voltar à versão $1: na fila.'],
  [/^Roll back to (.+)\?$/, 'Voltar à versão $1?'], [/^Delete (.+)\?$/, 'Apagar $1?'], [/^Remove (.+)\?$/, 'Remover $1?'],
  [/^(.+) added\. Deploy (.+) to apply it\.$/, '$1 juntada. Publica $2 para a aplicar.'],
  [/^(.+) removed\. Deploy the service to apply it\.$/, '$1 removida. Publica outra vez para a aplicar.'],
  [/^(.+) added\. Waiting for its DNS record\.$/, '$1 juntado. À espera do registo DNS.'], [/^(.+) removed\.$/, '$1 removido.'],
  [/^A password reset link was sent to (.+)\.$/, 'Enviámos um link para mudar a palavra-passe para $1.'],
  [/^(.+): variables$/, '$1: variáveis'], [/^(.+): connection$/, '$1: ligação'],
  [/^Publishing: on, up to (\d+) parts running at once\.$/, 'Publicação: ativa, até $1 partes a funcionar ao mesmo tempo.'],
  [/^Publishing is paused for this account\. Write to us on the Help page to know why\.$/, 'A publicação está suspensa nesta conta. Escreve-nos na página Ajuda para saberes porquê.'],
  [/^Signed in as (.+)\.$/, 'Sessão iniciada como $1.'], [/^Connected account: (.+)$/, 'Conta ligada: $1'],
  [/^Your account can run (\d+) services at once\. Remove one before deploying another\.$/, 'A tua conta pode ter $1 partes a funcionar ao mesmo tempo. Retira uma antes de publicar outra.'],
  [/^Step (\d) of 3$/, 'Passo $1 de 3'],
  [/^(\d+) files$/, '$1 ficheiros'],
  [/^(\d+) blocked$/, '$1 bloqueada(s)'],
  [/^(\d+) open$/, '$1 em aberto'], [/^(\d+) in total$/, '$1 no total'],
  [/^Limits saved for (.+)\.$/, 'Limites guardados para $1.'], [/^(.+) removed\.$/, '$1 removido.'],
  [/^Remove (.+)\?$/, 'Remover $1?'], [/^Write at least (\d+) characters\.$/, 'Escreve pelo menos $1 caracteres.'],
  [/^The site of (.+) goes offline and is removed\. This cannot be undone\.$/, 'O site de $1 sai do ar e é removido. Não dá para desfazer.'],
  [/^(.+) can publish now\.$/, '$1 já pode publicar.'], [/^(.+) can no longer publish\.$/, '$1 deixou de poder publicar.'],
  [/^Uploaded files: (.+) of (.+)\.$/, 'Ficheiros enviados: $1 de $2.'],
  [/^Your uploaded files use (\d+) MB of your (\d+) MB\. .*$/, 'Os teus ficheiros enviados ocupam $1 MB dos teus $2 MB. Apaga sites de que já não precisas, ou publica a partir do GitHub.'],
  [/^(\d+) days left$/, 'faltam $1 dias'],
  [/^Put your first site online, (.+)$/, 'Põe o teu primeiro site no ar, $1'],
  [/^Free for 7 days, then (.+) \/ month$/, 'Grátis 7 dias, depois $1 / mês'],
  [/^You can look around and prepare projects now\. To publish, choose Site \(4 €\) or Starter \(9 €\) with 7 free days: we ask for your card now and the first charge is on (.+)\.$/, 'Já podes explorar e preparar projetos. Para publicares, escolhe o Site (4 €) ou o Starter (9 €) com 7 dias grátis: pedimos o cartão agora e a primeira cobrança é a $1.'],
  [/^Free trial active, ends on (.+)$/, 'Teste grátis ativo, termina a $1'],
  [/^Free trial · ends on (.+)$/, 'Teste grátis · termina a $1'],
  [/^Daily database backups can be downloaded on the Databases page; to restore one, ask on the Help page\. Secure card payment through Stripe\. (.*)$/, (m, rest) => `As cópias diárias das bases de dados descarregam-se na página Bases de dados; para restaurar uma, pede na página Ajuda. Pagamento seguro com cartão através do Stripe. ${translateText(rest)}`],
  [/^Payments are not fully set up yet: the Stripe key is missing (.+)\. Write to us on the Help page\.$/, 'Os pagamentos ainda não estão bem configurados: falta à chave do Stripe a permissão $1. Escreve-nos na página Ajuda.'],
  [/^Payments are not fully set up yet: Stripe did not accept the key\. Write to us on the Help page\.$/, 'Os pagamentos ainda não estão bem configurados: o Stripe não aceitou a chave. Escreve-nos na página Ajuda.'],
  [/^Thank you! Your (.+) plan is active\. You can publish your sites now\.$/, 'Obrigado! O teu plano $1 está ativo. Já podes publicar os teus sites.'],
  [/^Free until (.+), then (.+) \/ month$/, 'Grátis até $1, depois $2 / mês'],
  [/^(\d+) parts running$/, '$1 partes a funcionar'],
  [/^([\d.]+) GB reserved of ([\d.]+) GB \((\d+)%\)\. New sites wait when it is full; running sites are never stopped\.$/, '$1 GB reservados de $2 GB ($3%). Quando enche, os sites novos esperam; os que estão no ar nunca param.'],
  [/^Next payment on (.+)$/, 'Próximo pagamento a $1'], [/^Ends on (.+)$/, 'Termina a $1'], [/^expires (.+)$/, 'validade $1'],
  [/^Fixed IP (added|removed) for (.+)\.$/, (m, what, name) => `IP fixo ${what === 'added' ? 'juntado' : 'retirado'} a ${name}.`],
  [/^(.+) Fixed outbound IP included\.$/, (m, rest) => `${translateText(rest)} IP de saída fixo incluído.`],
  [/^Your plan runs (\d+) at once and (\d+) are running\. Remove (\d+) by (.+), or the newest will be stopped \(their data is kept\)\.$/, 'O teu plano permite $1 ao mesmo tempo e tens $2 a funcionar. Retira $3 até $4, ou os mais recentes param (os dados ficam guardados).'],
  [/^Free trial of the Starter plan: (.+)\. Choose a plan to keep your sites online\.$/, (m, left) => `Teste grátis do plano Starter: ${translateText(left)}. Escolhe um plano para manteres os sites no ar.`],
  [/^(\w+) plan\.(?: Renews on (.+)\.)?$/, (m, plan, date) => `Plano ${plan}.${date ? ` Renova a ${date}.` : ''}`],
  [/^(\w+) plan$/, 'Plano $1'],
  [/^(.+) is now on the (.+) plan\.$/, '$1 passou para o plano $2.'],
  [/^(\d+) sites or databases running$/, '$1 sites ou bases de dados a funcionar'],
  [/^([\d.]+) (GB|MB) of memory per site$/, '$1 $2 de memória por site'],
  [/^(\d+) databases with daily backups$/, '$1 bases de dados com cópias diárias'],
  [/^([\d.]+) (GB|MB) of uploaded files$/, '$1 $2 de ficheiros enviados'],
  [/^Your plan runs (\d+) sites or databases at once\. .*$/, 'O teu plano permite $1 sites ou bases de dados ao mesmo tempo. Retira um, ou escolhe um plano maior na página Planos.'],
  [/^Your plan includes (\d+) databases\. .*$/, 'O teu plano inclui $1 bases de dados. Escolhe um plano maior na página Planos para juntares outra.'],
  [/^(.+) · FBNEX$/, (m, page) => `${translateText(page)} · FBNEX`],
];

function translateText(text) {
  if (lang !== 'pt') return text;
  const trimmed = text.trim();
  if (!trimmed) return text;
  let out = PT[trimmed];
  if (out === undefined) {
    for (const [pattern, replacement] of PT_PATTERNS) {
      if (pattern.test(trimmed)) { out = trimmed.replace(pattern, replacement); break; }
    }
  }
  if (out === undefined || out === trimmed) return text;
  return text.replace(trimmed, out);
}

/** Translates a string in code (for example a confirm text built from parts). */
export const t = (text) => translateText(String(text));

const ATTRIBUTES = ['placeholder', 'aria-label', 'title'];
const SKIP = 'script, style, .mono, .log-view, code, [data-no-translate]';

function translateAttributes(el) {
  for (const name of ATTRIBUTES) {
    const value = el.getAttribute(name);
    if (value) { const next = translateText(value); if (next !== value) el.setAttribute(name, next); }
  }
}

function translateNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (!node.parentElement || node.parentElement.closest(SKIP)) return;
    const next = translateText(node.nodeValue);
    if (next !== node.nodeValue) node.nodeValue = next;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  translateAttributes(node);
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateNode(n);
    else translateAttributes(n);
  }
}

/** Starts translating the page as it changes. Call once per page. */
export function startTranslation() {
  document.documentElement.lang = lang === 'pt' ? 'pt-PT' : 'en';
  if (lang !== 'pt') return;
  translateNode(document.body);
  document.title = translateText(document.title);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(translateNode);
      else translateNode(r.target);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  const title = document.querySelector('title');
  if (title) {
    new MutationObserver(() => {
      const next = translateText(document.title);
      if (next !== document.title) document.title = next;
    }).observe(title, { childList: true, characterData: true, subtree: true });
  }
}
