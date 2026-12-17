export function createAppTemplate(prefixEntryCount: string, prefixCompanyCount: number): string {
  return `
  <canvas id="visual-pro-canvas" class="visual-pro-canvas" aria-hidden="true"></canvas>
  <section class="auth-screen" id="auth-screen">
    <div class="auth-card">
      <a class="brand auth-brand" href="#" aria-label="Expresso Horizonte">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" fill="none"><path d="M4 23.5h24M7 20l5-8h8l5 8M14 12V8h5l4 4M10 24a2.5 2.5 0 1 0 0 .1M22 24a2.5 2.5 0 1 0 0 .1" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="brand-name">Expresso <strong>Horizonte</strong><small>GESTÃO DE ESCALAS</small></span>
      </a>
      <div id="auth-loading" class="auth-loading" role="status">Conectando com segurança...</div>
      <div id="auth-content" class="is-hidden">
        <div id="auth-form-view">
          <div class="auth-heading"><span class="section-kicker">BEM-VINDO À EQUIPE</span><h1>Acesse sua conta</h1>          <p>Entre para acompanhar escalas e conversar com a equipe.</p></div>
          <div class="auth-tabs" role="tablist" aria-label="Acesso à conta">
            <button type="button" class="auth-tab active" id="auth-login-tab" role="tab" aria-selected="true">Entrar</button>
            <button type="button" class="auth-tab" id="auth-signup-tab" role="tab" aria-selected="false">Criar conta</button>
          </div>
          <form id="auth-form" class="auth-form">
            <div id="signup-fields" class="is-hidden">
              <label class="form-field"><span class="form-field-label">Seu nome completo <span class="required-mark" aria-hidden="true">*</span></span><input name="displayName" autocomplete="name" maxlength="50" placeholder="Digite seu nome" required></label>
            </div>
            <label class="form-field"><span class="form-field-label">E-mail <span class="required-mark" aria-hidden="true">*</span></span><input name="email" type="email" autocomplete="email" placeholder="voce@exemplo.com" required></label>
            <label class="form-field"><span class="form-field-label">Senha <span class="required-mark" aria-hidden="true">*</span></span><input name="password" type="password" autocomplete="current-password" minlength="6" placeholder="Mínimo de 6 caracteres" required></label>
            <button type="submit" class="primary-button auth-submit" id="auth-submit">Entrar</button>
          </form>
          <button type="button" class="text-button auth-forgot" id="forgot-password">Esqueci minha senha</button>
          <div class="auth-divider"><span>ou continue com</span></div>
          <div class="auth-provider-buttons">
            <button type="button" class="secondary-button" id="google-signin"><span aria-hidden="true">G</span> Google</button>
            <button type="button" class="secondary-button" id="anonymous-signin">Entrar como visitante</button>
          </div>
          <button type="button" class="text-button is-hidden" id="auth-error-signout">Sair da conta atual</button>
        </div>
        <div id="profile-setup" class="is-hidden">
          <div class="auth-heading"><span class="section-kicker">SÓ MAIS UM PASSO</span><h1>Complete seu perfil</h1><p>Informe seu nome para participar das escalas e do chat.</p></div>
          <form id="profile-form" class="auth-form">
            <label class="form-field"><span class="form-field-label">Seu nome completo <span class="required-mark" aria-hidden="true">*</span></span><input name="displayName" id="setup-name" autocomplete="name" maxlength="50" placeholder="Digite seu nome" required></label>
            <button type="submit" class="primary-button auth-submit" id="profile-submit">Salvar perfil</button>
          </form>
          <button type="button" class="text-button auth-forgot" id="setup-signout">Sair</button>
        </div>
        <p id="auth-error" class="auth-error" role="alert"></p>
      </div>
    </div>
  </section>
  <div id="app-shell" class="is-hidden">
  <aside class="sidebar">
    <a class="brand" href="#" aria-label="Expresso Horizonte, início">
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none"><path d="M4 23.5h24M7 20l5-8h8l5 8M14 12V8h5l4 4M10 24a2.5 2.5 0 1 0 0 .1M22 24a2.5 2.5 0 1 0 0 .1" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </span>
      <span class="brand-name">Expresso <strong>Horizonte</strong><small>GESTÃO DE ESCALAS</small></span>
    </a>
    <div class="nav-label">MENU PRINCIPAL</div>
    <nav class="main-nav" id="main-navigation" aria-label="Navegação principal">
      <button class="nav-link active" data-view="available" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="16" rx="3"/><path d="M8 2.8v3.4m8-3.4v3.4M3.5 9.5h17M8 13h3m-3 3h7"/></svg>
        Escalas livres <span class="nav-count" id="available-nav-count">0</span>
      </button>
      <button class="nav-link" data-view="mine" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14a2 2 0 0 1 2 2v13H3v-13a2 2 0 0 1 2-2Z"/><path d="M8 2.8v3.4m8-3.4v3.4M3 9.5h18m-13 4 2.5 2.5L16 11"/></svg>
        Minhas escalas <span class="nav-count" id="mine-nav-count">0</span>
      </button>
      <button class="nav-link" data-view="completed" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 12.5 11.2 14.7 15.5 9.8"/><circle cx="12" cy="12" r="9"/></svg>
        Escalas concluídas <span class="nav-count" id="completed-nav-count">0</span>
      </button>
      <button class="nav-link" data-view="transit" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5M8 8.5h5.5M8 11h5.5M8 13.5h3"/></svg>
        Horários Transcol <span class="nav-count" id="transit-nav-count">—</span>
      </button>
      <button class="nav-link" data-view="announcements" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 14.5 9.5 21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/></svg>
        Atualizações
      </button>
      <button class="nav-link" data-view="chat" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.2-3.1A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8.5 11.5h.01m4 0h.01m4 0h.01"/></svg>
        Conversas e Grupos
      </button>
      <button class="nav-link" data-view="visual-pro" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 17.5h17L19 7.5l-4.5 4-2.5-5-2.5 5-4.5-4-1.5 10Z"/><path d="M4.5 20h15"/></svg>
        Visual Pro <span class="nav-count visual-pro-badge" id="visual-pro-nav-badge">PRO</span>
      </button>
      <button class="nav-link" data-view="privacy" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v6c0 4.6 3 8.4 7 9.5 4-1.1 7-4.9 7-9.5V6l-7-3Z"/><path d="M9.5 12.2 11.2 14l3.5-3.8"/></svg>
        Privacidade e Contato
      </button>

      <button class="nav-link is-hidden" id="schedule-editor-nav" data-view="schedule-editor" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>
        Nova escala
      </button>
      <button class="nav-link is-hidden" id="admin-nav" data-view="admin" type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5h16M6 17V9m6 8V5m6 12v-5M4 9l8-4 8 7"/></svg>
        Painel administrativo
      </button>
    </nav>
    <div class="sidebar-bottom">
      <button class="theme-toggle" id="theme-toggle" type="button" aria-label="Ativar modo escuro" aria-pressed="false">
        <svg class="theme-icon-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.4A8.8 8.8 0 0 1 8.6 3.8 8.8 8.8 0 1 0 20.2 15.4Z"/></svg>
        <svg class="theme-icon-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
        <span id="theme-toggle-label">Modo escuro</span>
      </button>
      <div class="sidebar-footer"><span class="status-dot"></span> Painel da equipe <span class="footer-year">2026</span></div>
    </div>
  </aside>
  <button class="sidebar-backdrop" id="sidebar-backdrop" type="button" aria-label="Fechar menu lateral" tabindex="-1"></button>

  <main class="main">
    <header class="topbar">
      <button class="menu-toggle" id="menu-toggle" type="button" aria-label="Abrir menu" aria-controls="main-navigation" aria-expanded="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
      </button>
      <div class="breadcrumb"><span>Equipe</span><span class="crumb-separator">/</span><strong id="breadcrumb-current">Escalas livres</strong></div>
      <div class="account-controls">
        <button class="notification-pill-button" id="topbar-notification-btn" type="button" title="Ativar ou gerenciar notificações do sistema">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 17H5l1.4-1.4A2 2 0 0 0 7 14.2V10a5 5 0 0 1 10 0v4.2a2 2 0 0 0 .6 1.4L19 17h-4Z"/><path d="M10 17a2 2 0 0 0 4 0"/></svg>
          <span id="topbar-notification-label">Notificações</span>
        </button>
        <div class="user-badge">
          <span class="driver-avatar" id="driver-avatar"></span>
          <span class="user-badge-label"><small id="user-role">MOTORISTA</small><strong id="user-name"></strong></span>
        </div>
        <button class="signout-button" id="sign-out" type="button">Sair</button>
      </div>
    </header>

    <div class="page-content" id="schedule-page">
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> CENTRAL DE OPERAÇÕES</div>
          <h1 id="page-title">Escalas livres<span class="heading-period">.</span></h1>
          <p class="page-description" id="page-description">Confira as viagens disponíveis e escolha a escala que combina com você.</p>
        </div>
        <button class="primary-button" id="add-schedule" type="button">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>
          Adicionar escala
        </button>
      </section>

      <section class="stats-row" aria-label="Resumo das escalas">
        <article class="stat-card">
          <span class="stat-icon icon-amber"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4m8-4v4M4 10h16m-11 4h3m-3 3h6"/></svg></span>
          <div><span class="stat-label">ESCALAS DISPONÍVEIS</span><strong id="available-stat">0</strong></div>
          <span class="stat-footnote">aguardando motorista</span>
        </article>
        <article class="stat-card">
          <span class="stat-icon icon-green"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v13H3V6a2 2 0 0 1 2-2Z"/><path d="M8 2v4m8-4v4M3 9h18m-13 5 2.5 2.5L16 12"/></svg></span>
          <div><span class="stat-label">ESCALAS COM VOCÊ</span><strong id="mine-stat">0</strong></div>
          <span class="stat-footnote">sua agenda de viagens</span>
        </article>
        <article class="stat-card stat-message">
          <span class="stat-icon icon-blue"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 3.8 7.5 12 12l8.2-4.5L12 3Z"/><path d="m4 12 8 4.5 8-4.5M4 16.5l8 4.5 8-4.5"/></svg></span>
          <div><span class="stat-label">NOSSO COMPROMISSO</span><strong class="stat-message-text">Segurança em primeiro lugar</strong></div>
          <span class="stat-footnote">pontualidade em cada trajeto</span>
        </article>
      </section>

      <section class="schedule-section">
        <div class="section-heading">
          <div>
            <div class="section-kicker" id="section-kicker">OPORTUNIDADES DA EQUIPE</div>
            <h2 id="section-title">Escolha sua próxima viagem</h2>
          </div>
          <div class="list-tools">
            <label class="search-box">
              <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.7" cy="8.7" r="5.7"/><path d="m13 13 4 4"/></svg>
              <input id="schedule-search" type="search" placeholder="Linha, destino ou empresa" aria-label="Buscar linha, destino ou observação">
            </label>
            <span class="result-count" id="result-count">0 escalas</span>
          </div>
        </div>
        <div class="filter-toolbar" aria-label="Filtros de escalas">
          <label class="filter-control"><span>DATA</span><input id="filter-date" type="date" aria-label="Filtrar por data"></label>
          <label class="filter-control"><span>SAÍDA A PARTIR DE</span><input id="filter-from" type="time" aria-label="Horário inicial"></label>
          <label class="filter-control"><span>ATÉ</span><input id="filter-to" type="time" aria-label="Horário final"></label>
          <label class="filter-control"><span>EMPRESA</span><select id="filter-company" aria-label="Filtrar por empresa"><option value="">Todas</option></select></label>
          <label class="filter-control"><span>PREFIXO</span><input id="filter-prefix" type="search" placeholder="Ex.: 12001" aria-label="Filtrar por prefixo"></label>
          <button class="clear-filters" id="clear-filters" type="button">Limpar filtros</button>
        </div>
        <div id="schedule-list" class="schedule-list"></div>
      </section>

      <footer class="page-footer"><span>EXPRESSO HORIZONTE</span><span>Conectando destinos com responsabilidade.</span></footer>
    </div>

    <div class="page-content transit-page is-hidden" id="transit-page">
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> MAPA TRANSCOL</div>
          <h1>Consulta de horários<span class="heading-period">.</span></h1>
          <p class="page-description">Pesquise viagens por nome da tabela, linha, destino, data e horário de saída.</p>
        </div>
        <div class="transit-source-badge"><span class="source-dot"></span> ARQUIVO LOCAL · 627 TABELAS</div>
      </section>

      <section class="transit-search-panel" aria-label="Filtros de horários Transcol">
        <div class="transit-filter-grid">
          <label class="transit-field transit-query-field"><span>NOME, LINHA OU DESTINO</span>
            <input id="transit-search" type="search" placeholder="Ex.: Praia Sol 19, 501 ou Terminal Itaparica" aria-label="Buscar nome da tabela, número da linha ou destino">
          </label>
          <label class="transit-field"><span>DATA DA VIAGEM</span>
            <input id="transit-date" type="date" aria-label="Data da viagem">
          </label>
          <label class="transit-field"><span>TIPO DE DIA</span>
            <select id="transit-day" aria-label="Tipo de dia">
              <option value="auto">Automático pela data</option>
              <option value="weekdays">Dias úteis</option>
              <option value="saturday">Sábados</option>
              <option value="sunday">Domingos e feriados</option>
            </select>
          </label>
          <label class="transit-field"><span>SAÍDA A PARTIR DE</span>
            <input id="transit-from" type="text" inputmode="numeric" placeholder="04:30 ou 24:30" aria-label="Horário inicial de saída">
          </label>
          <label class="transit-field"><span>ATÉ</span>
            <input id="transit-to" type="text" inputmode="numeric" placeholder="08:00 ou 25:00" aria-label="Horário final de saída">
          </label>
          <button class="clear-transit-filters" id="clear-transit-filters" type="button">Limpar filtros</button>
        </div>
        <p class="transit-calendar-note"><strong>Como funciona a data:</strong> o arquivo organiza horários por dias úteis, sábados e domingos/feriados, não por datas específicas. A data selecionada escolhe o dia da semana correspondente; feriados em dias úteis podem ser selecionados manualmente em “Tipo de dia”. Horários como 24:30 são aceitos.</p>
        <p class="transit-filter-error is-hidden" id="transit-filter-error" role="alert"></p>
      </section>

      <div class="transit-results-heading">
        <div><span class="section-kicker">VIAGENS CADASTRADAS NO MAPA</span><h2>Resultados da pesquisa</h2></div>
        <span class="transit-result-count" id="transit-result-count"></span>
      </div>
      <p class="transit-status" id="transit-status" role="status" aria-live="polite">Os horários serão carregados quando você abrir esta consulta.</p>
      <div id="transit-results" class="transit-results"></div>
      <nav id="transit-pagination" class="transit-pagination" aria-label="Paginação dos horários"></nav>
      <footer class="page-footer"><span>MAPA TRANSCOL</span><span>Os resultados refletem o arquivo de horários fornecido.</span></footer>
    </div>

    <div class="page-content is-hidden" id="announcements-page">
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> NOVIDADES DO PRODUTO</div>
          <h1>Atualizações<span class="heading-period">.</span></h1>
          <p class="page-description">Avisos, melhorias e novidades publicados pelo desenvolvedor.</p>
        </div>
        <button class="primary-button is-hidden" id="create-announcement" type="button">+ Nova atualização</button>
      </section>
      <p class="announcement-status" id="announcements-status" role="status" aria-live="polite">Carregando atualizações...</p>
      <div class="announcements-list" id="announcements-list"></div>
      <footer class="page-footer"><span>NOTAS DE ATUALIZAÇÃO</span><span>Informações publicadas pela equipe de desenvolvimento.</span></footer>
    </div>

    <div class="page-content is-hidden" id="chat-page">
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> COMUNICAÇÃO DA EQUIPE</div>
          <h1>Conversas e Grupos<span class="heading-period">.</span></h1>
          <p class="page-description">Converse em particular ou em grupos, mencione colegas com @, responda mensagens e envie fotos de comprovante pelo Google Drive.</p>
        </div>
        <div class="chat-header-actions">
          <button type="button" class="secondary-button" id="chat-notification-toggle">Ativar notificações</button>
          <button type="button" class="primary-button" id="open-create-group">+ Novo grupo</button>
        </div>
      </section>
      <section class="direct-chat-layout">
        <aside class="direct-contact-list">
          <div class="chat-panel-heading">
            <div><span class="section-kicker">EXPRESSO HORIZONTE</span><h2>Grupos e Equipe</h2></div>
          </div>
          <div class="chat-filter-tabs" role="tablist" aria-label="Filtrar conversas">
            <button type="button" class="chat-filter-tab active" id="chat-filter-all" data-chat-filter="all" role="tab" aria-selected="true">Todos</button>
            <button type="button" class="chat-filter-tab" id="chat-filter-groups" data-chat-filter="groups" role="tab" aria-selected="false">Grupos</button>
            <button type="button" class="chat-filter-tab" id="chat-filter-private" data-chat-filter="private" role="tab" aria-selected="false">Privadas</button>
          </div>
          <div id="direct-contacts" class="admin-contacts"></div>
        </aside>
        <div class="chat-panel direct-chat-panel">
          <div class="chat-panel-heading">
            <div>
              <span class="section-kicker" id="driver-chat-kicker">CONVERSA</span>
              <h2 id="driver-chat-title">Escolha um grupo ou pessoa</h2>
              <p id="driver-chat-subtitle">Mensagens privadas, grupos e comprovantes em foto sincronizados em tempo real.</p>
            </div>
            <div class="chat-panel-head-tools">
              <button type="button" class="secondary-button is-hidden" id="manage-group-button">Membros</button>
              <span class="chat-private-badge" id="driver-chat-badge">Equipe</span>
            </div>
          </div>
          <div class="chat-messages" id="driver-messages" aria-live="polite"></div>

          <div class="chat-composer-wrapper">
            <div class="chat-mention-popover is-hidden" id="chat-mention-popover" role="listbox" aria-label="Mencionar pessoa da equipe"></div>
            <div class="chat-reply-preview is-hidden" id="chat-reply-preview">
              <div class="chat-reply-preview-body">
                <strong id="chat-reply-preview-sender"></strong>
                <span id="chat-reply-preview-text"></span>
              </div>
              <button type="button" class="icon-button" id="chat-reply-cancel" aria-label="Cancelar resposta">×</button>
            </div>
            <div class="chat-photo-drawer is-hidden" id="chat-photo-drawer">
              <div class="chat-photo-drawer-head">
                <div>
                  <strong>Enviar foto de comprovante da viagem</strong>
                  <small id="chat-photo-storage-hint">Usa seu Google Drive ou, sem espaço/conexão, o Drive compartilhado.</small>
                </div>
                <div class="chat-photo-head-actions">
                  <button type="button" class="secondary-button" id="chat-connect-drive-btn">Conectar meu Drive</button>
                  <button type="button" class="icon-button" id="chat-photo-close" aria-label="Fechar anexo de foto">×</button>
                </div>
              </div>
              <div class="chat-photo-grid">
                <label class="form-field">
                  <span class="form-field-label">Imagem da viagem / ônibus</span>
                  <input id="chat-photo-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
                </label>
                <label class="form-field">
                  <span class="form-field-label">Linha</span>
                  <input id="chat-proof-route" type="text" maxlength="100" placeholder="Ex.: 756 ou 506">
                </label>
                <label class="form-field">
                  <span class="form-field-label">Prefixo</span>
                  <input id="chat-proof-prefix" type="text" maxlength="20" placeholder="Ex.: 22357">
                </label>
                <label class="form-field">
                  <span class="form-field-label">Onde hospedar</span>
                  <select id="chat-proof-hosting">
                    <option value="auto">Automático (meu Drive ou Drive compartilhado)</option>
                    <option value="own-drive">Meu Google Drive</option>
                    <option value="shared-drive">Drive compartilhado da administração</option>
                  </select>
                </label>
              </div>
              <div class="chat-photo-preview-row is-hidden" id="chat-photo-preview-row">
                <img id="chat-photo-preview-img" alt="Prévia do comprovante">
                <div class="chat-photo-preview-meta">
                  <strong id="chat-photo-preview-name"></strong>
                  <small id="chat-photo-preview-size"></small>
                </div>
                <button type="button" class="text-button" id="chat-photo-clear">Remover foto</button>
              </div>
            </div>
            <form class="chat-compose" id="driver-chat-form">
              <div class="chat-compose-tools">
                <button type="button" class="chat-tool-button" id="toggle-photo-proof" title="Anexar foto de comprovante no Google Drive" disabled>Foto</button>
                <button type="button" class="chat-tool-button" id="insert-mention-btn" title="Mencionar colega com @" disabled>@</button>
              </div>
              <label class="sr-only" for="driver-chat-input">Escreva sua mensagem</label>
              <textarea id="driver-chat-input" name="message" rows="1" maxlength="1000" placeholder="Selecione um grupo ou conversa... Use @ para mencionar" disabled></textarea>
              <button type="submit" class="primary-button" disabled>Enviar</button>
            </form>
          </div>
        </div>
      </section>
    </div>

    <div class="page-content is-hidden" id="completed-page">
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> HISTÓRICO DE VIAGENS</div>
          <h1>Escalas concluídas<span class="heading-period">.</span></h1>
          <p class="page-description" id="completed-page-description">Viagens finalizadas com relatório completo e avaliação operacional.</p>
        </div>
        <span class="transit-result-count" id="completed-page-count">0 viagens</span>
      </section>
      <div id="completed-list" class="completed-list"></div>
      <footer class="page-footer"><span>EXPRESSO HORIZONTE</span><span>Registro operacional das viagens finalizadas.</span></footer>
    </div>

    <div class="page-content is-hidden" id="admin-page">
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> ADMINISTRAÇÃO</div>
          <h1>Painel administrativo<span class="heading-period">.</span></h1>
          <p class="page-description">Gerencie todas as escalas, veja quem as escolheu e converse com a equipe.</p>
        </div>
      </section>
      <div class="admin-tabs" role="tablist" aria-label="Seções administrativas">
        <button type="button" class="admin-tab active" id="admin-schedules-tab" role="tab" aria-selected="true">Gerenciar escalas</button>
        <button type="button" class="admin-tab" id="admin-conversations-tab" role="tab" aria-selected="false">Conversas</button>
        <button type="button" class="admin-tab is-hidden" id="admin-dev-drive-tab" role="tab" aria-selected="false">Drive (Dev)</button>
      </div>
      <section id="admin-schedules-panel" class="admin-schedules-panel" role="tabpanel" aria-labelledby="admin-schedules-tab">
        <div class="admin-schedule-subtabs" role="tablist" aria-label="Separar escalas por status">
          <button type="button" class="admin-subtab active" id="admin-filter-in-use" role="tab" aria-selected="true">Em uso <span id="admin-in-use-count">0</span></button>
          <button type="button" class="admin-subtab" id="admin-filter-free" role="tab" aria-selected="false">Escalas livres <span id="admin-free-count">0</span></button>
          <button type="button" class="admin-subtab" id="admin-filter-completed" role="tab" aria-selected="false">Escalas concluídas <span id="admin-completed-count">0</span></button>
          <button type="button" class="admin-subtab" id="admin-filter-proofs" role="tab" aria-selected="false">Comprovantes <span id="admin-proofs-count">0</span></button>
        </div>
        <div class="admin-schedules-heading"><div><span class="section-kicker" id="admin-schedules-kicker">ESCALAS EM ANDAMENTO</span><h2 id="admin-schedules-title">Escalas em uso pela equipe</h2></div><span id="admin-schedule-count" class="transit-result-count"></span></div>
        <div id="admin-schedule-list" class="admin-schedule-list"></div>
      </section>
      <section class="admin-chat-layout is-hidden" id="admin-conversations-panel" role="tabpanel" aria-labelledby="admin-conversations-tab">
        <aside class="admin-driver-list">
          <div class="chat-panel-heading"><div><span class="section-kicker">EQUIPE</span><h2>Conversas</h2></div></div>
          <div id="admin-contacts" class="admin-contacts"></div>
        </aside>
        <div class="admin-chat-panel">
          <div class="chat-panel-heading admin-chat-heading"><div><span class="section-kicker">CONVERSA PRIVADA</span><h2 id="admin-chat-title">Selecione uma pessoa</h2><p id="admin-chat-subtitle">A conversa será exibida aqui.</p></div></div>
          <div class="chat-messages" id="admin-messages" aria-live="polite"></div>
          <form class="chat-compose" id="admin-chat-form">
            <label class="sr-only" for="admin-chat-input">Escreva sua mensagem</label>
            <textarea id="admin-chat-input" name="message" rows="1" maxlength="1000" placeholder="Selecione uma conversa..." required disabled></textarea>
            <button type="submit" class="primary-button" disabled>Enviar</button>
          </form>
        </div>
      </section>
      <section class="is-hidden" id="admin-dev-drive-panel" role="tabpanel" aria-labelledby="admin-dev-drive-tab">
        <div id="dev-drive-root"></div>
      </section>
    </div>

    <div class="page-content is-hidden" id="visual-pro-page">
      <div id="visual-pro-root"></div>
    </div>

    <div class="page-content is-hidden" id="privacy-page">
      <div id="privacy-root"></div>
    </div>

    <div class="page-content is-hidden" id="schedule-editor-page">
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> <span id="schedule-editor-kicker">NOVA OPORTUNIDADE</span></div>
          <h1 id="schedule-editor-title">Adicionar escala livre<span class="heading-period">.</span></h1>
          <p class="page-description" id="schedule-editor-description">Preencha os dados da viagem para que outro motorista possa escolhê-la.</p>
        </div>
        <div class="schedule-editor-header-actions">
          <button type="button" class="secondary-button is-hidden" id="clear-schedule-draft">Limpar rascunho</button>
          <button type="button" class="secondary-button" id="cancel-schedule-editor">← Voltar para escalas</button>
        </div>
      </section>

      <form id="schedule-form" class="schedule-editor-form">
        <div class="schedule-editor-layout">
          <div class="schedule-editor-main">
            <section class="schedule-editor-card">
              <div class="schedule-editor-card-head">
                <span class="section-kicker">INFORMAÇÕES DA VIAGEM</span>
                <h2>Linha, data e veículo</h2>
              </div>
              <div class="form-grid">
                <label class="form-field field-wide"><span class="form-field-label">Linha ou destino <span class="required-mark" aria-hidden="true">*</span></span><input name="route" placeholder="Ex.: 506 — Terminal Itacibá" required maxlength="100"></label>
                <label class="form-field"><span class="form-field-label">Data da viagem <span class="required-mark" aria-hidden="true">*</span></span><input name="date" type="date" required></label>
                <label class="form-field"><span class="form-field-label">Empresa</span><input id="schedule-company" name="company" placeholder="Ex.: Serramar" maxlength="60"></label>
                <label class="form-field field-wide"><span class="form-field-label">Carro / prefixo</span>
                  <div class="prefix-picker">
                    <input id="prefix-input" name="prefix" role="combobox" aria-autocomplete="list" aria-controls="prefix-results" aria-expanded="false" aria-label="Pesquisar ou selecionar carro / prefixo" placeholder="Pesquise por empresa ou prefixo" maxlength="20" autocomplete="off">
                    <button type="button" class="prefix-toggle" id="prefix-toggle" aria-label="Mostrar prefixos" aria-expanded="false"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5.5 7.75L10 12.25l4.5-4.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
                    <div id="prefix-options" class="prefix-options" hidden></div>
                  </div>
                  <small class="form-hint">${prefixEntryCount} itens em ${prefixCompanyCount} categorias. Busque empresa ou número; selecionar preenche a empresa. Também pode digitar outro prefixo.</small>
                </label>
                <label class="form-field field-wide"><span class="form-field-label">Observações</span><textarea name="notes" rows="3" placeholder="Ponto de encontro, orientações ou detalhes adicionais (dica: você também pode selecionar uma conta ao lado)" maxlength="300"></textarea></label>
              </div>
            </section>

            <section class="schedule-editor-card">
              <div class="journey-editor">
                <div class="journey-editor-heading">
                  <div>
                    <span class="section-kicker">ITINERÁRIO E HORÁRIOS</span>
                    <h2 class="schedule-editor-subhead">Viagens e atividades <b aria-hidden="true">*</b></h2>
                    <p>Adicione todos os horários desta escala, incluindo intervalo e recolhe.</p>
                  </div>
                  <button type="button" class="add-journey-button" id="add-journey">+ Adicionar etapa</button>
                </div>
                <div id="journey-fields" class="journey-fields"></div>
              </div>
            </section>
          </div>

          <aside class="schedule-editor-side" aria-label="Menção de usuário e resumo">
            <section class="schedule-editor-card mention-editor-card">
              <div class="schedule-editor-card-head">
                <span class="section-kicker">MENÇÃO E DESTAQUE</span>
                <h2>Mencionar usuário</h2>
              </div>
              <p class="schedule-editor-card-desc">Escolha uma conta da equipe para mencionar nesta escala. Ela ficará <strong>fixada no topo de Escalas livres</strong> para essa pessoa.</p>

              <label class="form-field">
                <span class="form-field-label">Pesquisar conta</span>
                <input id="mention-user-search" type="search" placeholder="Digite @ ou o nome da conta..." autocomplete="off">
              </label>

              <div id="mention-selected-preview" class="mention-selected-preview is-hidden"></div>
              <div id="mention-user-list" class="mention-user-list" role="listbox" aria-label="Usuários da equipe disponíveis para menção"></div>

              <label class="mention-pin-toggle">
                <input type="checkbox" id="mention-pin-checkbox" checked>
                <span>
                  <strong>Fixar no topo para a conta mencionada</strong>
                  <small>Mantém esta escala no início de Escalas livres quando essa pessoa acessar.</small>
                </span>
              </label>
            </section>

            <section class="schedule-editor-card schedule-editor-summary-card">
              <div class="schedule-editor-card-head">
                <span class="section-kicker">RESUMO DA PUBLICAÇÃO</span>
                <h2>Conferência final</h2>
              </div>
              <div id="schedule-editor-summary" class="schedule-editor-summary"></div>
              <p id="schedule-draft-status" class="schedule-draft-status"></p>
              <div class="schedule-editor-actions">
                <button type="button" class="secondary-button" id="cancel-dialog">Cancelar</button>
                <button type="submit" class="primary-button" id="schedule-submit-button">Publicar escala <span aria-hidden="true">→</span></button>
              </div>
            </section>
          </aside>
        </div>
      </form>

      <footer class="page-footer"><span>EXPRESSO HORIZONTE</span><span>Editor completo de escalas · rascunho salvo automaticamente.</span></footer>
    </div>


    <footer class="app-global-footer" aria-label="Rodapé do Expresso Horizonte">
      <div class="app-global-footer-brand">
        <strong>Expresso Horizonte</strong>
        <span>Gestão de escalas e diário de bordo · Mapa Transcol OMSI 2 · Produção 2026</span>
      </div>
      <nav class="app-global-footer-links" aria-label="Links institucionais">
        <button type="button" class="footer-nav-link" data-footer-view="privacy" data-footer-anchor="privacy-policy-section">Política de Privacidade</button>
        <button type="button" class="footer-nav-link" data-footer-view="privacy" data-footer-anchor="support-contact-section">Contato ao cliente</button>
        <button type="button" class="footer-nav-link" data-footer-view="visual-pro">Visual Pro</button>
        <a class="footer-nav-link" href="mailto:gabr.dsv.gabriel@gmail.com?subject=Contato%20Expresso%20Horizonte">gabr.dsv.gabriel@gmail.com</a>
      </nav>
    </footer>
  </main>
  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <dialog id="announcement-dialog" class="announcement-dialog">
    <form id="announcement-form">
      <div class="dialog-heading">
        <div><span class="section-kicker">NOTAS DE ATUALIZAÇÃO</span><h2 id="announcement-dialog-title">Nova atualização</h2></div>
        <button type="button" class="icon-button" id="close-announcement-dialog" aria-label="Fechar editor">×</button>
      </div>
      <label class="form-field"><span class="form-field-label">Título <span class="required-mark" aria-hidden="true">*</span></span><input id="announcement-title" maxlength="120" required placeholder="Ex.: Novas melhorias no painel"></label>
      <label class="form-field announcement-markdown-field"><span class="form-field-label">Conteúdo em Markdown <span class="required-mark" aria-hidden="true">*</span></span><textarea id="announcement-markdown" rows="9" maxlength="20000" required placeholder="# O que mudou&#10;&#10;Descreva as novidades. Use **negrito**, listas e links."></textarea></label>
      <small class="form-hint">Suporta títulos (#), listas (-), **negrito**, *itálico*, código e links HTTPS. HTML não é aceito.</small>
      <div class="announcement-image-editor">
        <div class="announcement-image-controls">
          <label class="form-field"><span class="form-field-label">Imagem opcional (Google Drive)</span><input id="announcement-image" type="file" accept="image/jpeg,image/png,image/webp,image/gif"></label>
          <label class="form-field"><span class="form-field-label">Descrição da imagem</span><input id="announcement-image-alt" maxlength="200" placeholder="Descreva a imagem para acessibilidade"></label>
          <input id="announcement-image-url" type="hidden">
          <button type="button" class="secondary-button" id="remove-announcement-image">Remover imagem</button>
          <p class="form-hint" id="announcement-image-status">Imagem opcional. Até 6 MB; JPG, PNG, WebP ou GIF.</p>
        </div>
        <div class="announcement-image-preview">
          <img id="announcement-image-preview" alt="" hidden>
          <span id="announcement-image-empty">Prévia da imagem</span>
        </div>
      </div>
      <section class="announcement-preview-section">
        <span class="form-section-title">Prévia do conteúdo</span>
        <div class="announcement-preview announcement-markdown" id="announcement-preview"></div>
      </section>
      <div class="dialog-actions">
        <button type="button" class="secondary-button" id="cancel-announcement">Cancelar</button>
        <button type="submit" class="primary-button" id="announcement-submit">Publicar atualização</button>
      </div>
    </form>
  </dialog>


  <dialog id="checkin-dialog" class="schedule-dialog checkin-dialog">
    <form id="checkin-form">
      <div class="dialog-heading">
        <div><span class="section-kicker">PONTO DA VIAGEM · OPCIONAL</span><h2 id="checkin-dialog-title">Registrar saída</h2></div>
        <button type="button" class="icon-button" id="close-checkin-dialog" aria-label="Fechar ponto">×</button>
      </div>
      <p class="dialog-description" id="checkin-dialog-subtitle"></p>
      <div class="checkin-scheduled-banner">
        <span>HORÁRIO PREVISTO</span>
        <strong id="checkin-scheduled-time"></strong>
      </div>
      <label class="form-field">
        <span class="form-field-label">Horário que você saiu <span class="required-mark" aria-hidden="true">*</span></span>
        <input id="checkin-actual-time" name="actualTime" type="time" required>
      </label>
      <div id="checkin-status-preview" class="checkin-status-preview" role="status" aria-live="polite"></div>
      <label class="form-field" id="checkin-justification-field">
        <span class="form-field-label" id="checkin-justification-label">Justificativa do atraso <span class="required-mark" aria-hidden="true">*</span></span>
        <textarea id="checkin-justification" name="justification" rows="3" maxlength="300" placeholder="Informe o motivo do atraso (ex.: trânsito, aguardando passageiro, atraso na linha)..."></textarea>
      </label>
      <section class="dialog-photo-box" id="checkin-photo-box">
        <div class="dialog-photo-box-head">
          <div>
            <span class="section-kicker">COMPROVANTE DA SAÍDA · OPCIONAL</span>
            <p id="checkin-photo-hint" class="dialog-photo-hint">Anexe uma foto do painel/ônibus para comprovar a saída (salva no Google Drive).</p>
          </div>
          <button type="button" class="secondary-button" id="checkin-connect-drive-btn">Conectar meu Drive</button>
        </div>
        <div class="dialog-photo-inputs">
          <label class="form-field">
            <span class="form-field-label">Foto (JPG, PNG, WebP ou GIF até 6 MB)</span>
            <input id="checkin-photo-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
          </label>
          <label class="form-field">
            <span class="form-field-label">Onde salvar</span>
            <select id="checkin-photo-hosting">
              <option value="auto">Automático (meu Drive ou Drive reserva)</option>
              <option value="own-drive">Meu Google Drive</option>
              <option value="shared-drive">Drive compartilhado reserva</option>
            </select>
          </label>
        </div>
        <div class="chat-photo-preview-row is-hidden" id="checkin-photo-preview-row">
          <img id="checkin-photo-preview-img" alt="Prévia da foto da saída">
          <div class="chat-photo-preview-meta">
            <strong id="checkin-photo-preview-name"></strong>
            <small id="checkin-photo-preview-size"></small>
          </div>
          <button type="button" class="text-button" id="checkin-photo-clear">Remover foto</button>
        </div>
      </section>
      <div class="dialog-actions checkin-dialog-actions">
        <button type="button" class="admin-delete-button is-hidden" id="checkin-remove-button">Limpar registro</button>
        <div class="checkin-dialog-right-actions">
          <button type="button" class="secondary-button" id="cancel-checkin-dialog">Cancelar</button>
          <button type="submit" class="primary-button" id="checkin-submit-button">Salvar ponto <span aria-hidden="true">→</span></button>
        </div>
      </div>
    </form>
  </dialog>

  <dialog id="report-dialog" class="schedule-dialog report-dialog">
    <form id="report-form" class="report-dialog-body">
      <div class="dialog-heading">
        <div><span class="section-kicker">RELATÓRIO COMPLETO DA VIAGEM</span><h2 id="report-dialog-title">Resumo da escala</h2></div>
        <button type="button" class="icon-button" id="close-report-dialog" aria-label="Fechar relatório">×</button>
      </div>
      <p class="dialog-description" id="report-dialog-subtitle"></p>
      <div id="report-dialog-summary" class="report-summary-grid"></div>
      <div id="report-dialog-stages" class="report-stage-list"></div>

      <section class="report-questionnaire" id="report-questionnaire">
        <span class="section-kicker">AVALIAÇÃO DA VIAGEM E SEGURANÇA</span>

        <div class="report-question-card">
          <div class="report-question-head">
            <label>O carro apresenta problemas? <small>(Inclui todos os tipos)</small></label>
            <div class="yesno-toggle" role="radiogroup" aria-label="O carro apresenta problemas?">
              <label class="yesno-option"><input type="radio" name="vehicleProblems" value="nao" checked><span>Não</span></label>
              <label class="yesno-option"><input type="radio" name="vehicleProblems" value="sim"><span>Sim</span></label>
            </div>
          </div>
          <label class="form-field is-hidden" id="report-vehicle-details-field">
            <span class="form-field-label">Descreva os problemas do carro <span class="required-mark" aria-hidden="true">*</span></span>
            <textarea id="report-vehicle-details" name="vehicleProblemsDetails" rows="2" maxlength="300" placeholder="Ex.: freio, iluminação, ar-condicionado, portas, painel..."></textarea>
          </label>
        </div>

        <div class="report-question-card">
          <div class="report-question-head">
            <label>Problema na linha? <small>(Buracos e etc.)</small></label>
            <div class="yesno-toggle" role="radiogroup" aria-label="Problema na linha?">
              <label class="yesno-option"><input type="radio" name="routeProblems" value="nao" checked><span>Não</span></label>
              <label class="yesno-option"><input type="radio" name="routeProblems" value="sim"><span>Sim</span></label>
            </div>
          </div>
          <label class="form-field is-hidden" id="report-route-details-field">
            <span class="form-field-label">Descreva o problema na linha <span class="required-mark" aria-hidden="true">*</span></span>
            <textarea id="report-route-details" name="routeProblemsDetails" rows="2" maxlength="300" placeholder="Ex.: buracos na via, desvio, obra, falta de sinalização..."></textarea>
          </label>
        </div>

        <div class="report-question-card">
          <div class="report-question-head">
            <label>Houve atrasos? <small>(Justifique-se)</small></label>
            <div class="yesno-toggle" role="radiogroup" aria-label="Houve atrasos?">
              <label class="yesno-option"><input type="radio" name="hadDelays" value="nao" checked><span>Não</span></label>
              <label class="yesno-option"><input type="radio" name="hadDelays" value="sim"><span>Sim</span></label>
            </div>
          </div>
          <label class="form-field is-hidden" id="report-delays-details-field">
            <span class="form-field-label">Justificativa dos atrasos <span class="required-mark" aria-hidden="true">*</span></span>
            <textarea id="report-delays-details" name="delaysJustification" rows="2" maxlength="300" placeholder="Explique o motivo dos atrasos registrados na viagem..."></textarea>
          </label>
        </div>

        <div class="report-question-card report-safety-card">
          <div class="report-question-head">
            <label>Pergunta de segurança: há risco ou problema que impeça continuar? <small>(Se sim, não continuar com novo relatório)</small></label>
            <div class="yesno-toggle" role="radiogroup" aria-label="Pergunta de segurança">
              <label class="yesno-option"><input type="radio" name="safetyIssue" value="nao" checked><span>Não</span></label>
              <label class="yesno-option"><input type="radio" name="safetyIssue" value="sim"><span>Sim</span></label>
            </div>
          </div>
          <div class="report-safety-warning is-hidden" id="report-safety-warning">
            <strong>Atenção de segurança:</strong> ao marcar <strong>Sim</strong>, não será permitido continuar com novo relatório. Finalize a viagem para notificar a administração.
          </div>
          <label class="form-field is-hidden" id="report-safety-details-field">
            <span class="form-field-label">Se sim, por quê? Descreva o motivo de segurança <span class="required-mark" aria-hidden="true">*</span></span>
            <textarea id="report-safety-details" name="safetyReason" rows="2" maxlength="300" placeholder="Explique o motivo de segurança para não continuar..."></textarea>
          </label>
        </div>
      </section>

      <section class="dialog-photo-box report-photos-section" id="report-photos-section">
        <div class="dialog-photo-box-head">
          <div>
            <span class="section-kicker">COMPROVANTES EM FOTO DA VIAGEM · GOOGLE DRIVE</span>
            <p id="report-photo-hint" class="dialog-photo-hint">Fotos anexadas nas saídas e fotos extras enviadas aqui aparecem automaticamente em Escalas concluídas e no Painel administrativo.</p>
          </div>
          <button type="button" class="secondary-button" id="report-connect-drive-btn">Conectar meu Drive</button>
        </div>
        <div id="report-existing-photos" class="report-existing-photos"></div>
        <div class="dialog-photo-inputs report-photo-inputs">
          <label class="form-field">
            <span class="form-field-label">Adicionar foto de comprovante</span>
            <input id="report-photo-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
          </label>
          <label class="form-field">
            <span class="form-field-label">Legenda / etapa (opcional)</span>
            <input id="report-photo-caption" type="text" maxlength="160" placeholder="Ex.: Recolhe na garagem / Painel final">
          </label>
          <label class="form-field">
            <span class="form-field-label">Onde salvar</span>
            <select id="report-photo-hosting">
              <option value="auto">Automático (meu Drive ou Drive reserva)</option>
              <option value="own-drive">Meu Google Drive</option>
              <option value="shared-drive">Drive compartilhado reserva</option>
            </select>
          </label>
        </div>
        <div class="chat-photo-preview-row is-hidden" id="report-photo-preview-row">
          <img id="report-photo-preview-img" alt="Prévia do comprovante da viagem">
          <div class="chat-photo-preview-meta">
            <strong id="report-photo-preview-name"></strong>
            <small id="report-photo-preview-size"></small>
          </div>
          <button type="button" class="secondary-button" id="report-add-photo-btn">Enviar e anexar agora</button>
          <button type="button" class="text-button" id="report-photo-clear">Remover</button>
        </div>
      </section>

      <div id="report-dialog-history" class="report-history-section is-hidden"></div>
      <div class="dialog-actions report-dialog-actions">
        <button type="button" class="secondary-button" id="copy-report-button">Copiar relatório</button>
        <div class="checkin-dialog-right-actions">
          <button type="button" class="secondary-button" id="report-new-button">Novo relatório</button>
          <button type="button" class="secondary-button" id="done-report-dialog">Fechar</button>
          <button type="submit" class="primary-button" id="finalize-trip-button">Finalizar viagem <span aria-hidden="true">→</span></button>
        </div>
      </div>
    </form>
  </dialog>

  <dialog id="group-dialog" class="schedule-dialog">
    <form id="group-form">
      <div class="dialog-heading">
        <div>
          <span class="section-kicker">GRUPOS DA EQUIPE</span>
          <h2 id="group-dialog-title">Criar novo grupo</h2>
        </div>
        <button type="button" class="icon-button" id="close-group-dialog" aria-label="Fechar grupo">×</button>
      </div>
      <label class="form-field">
        <span class="form-field-label">Nome do grupo <span class="required-mark" aria-hidden="true">*</span></span>
        <input id="group-name-input" name="name" maxlength="80" required placeholder="Ex.: Linha 756 / Comprovantes da noite">
      </label>
      <label class="form-field">
        <span class="form-field-label">Descrição opcional</span>
        <input id="group-desc-input" name="description" maxlength="240" placeholder="Ex.: Grupo para confirmar saídas, fotos e recados">
      </label>
      <div class="form-field">
        <span class="form-field-label">Participantes do grupo</span>
        <div id="group-members-list" class="group-members-picker"></div>
      </div>
      <div class="dialog-actions">
        <button type="button" class="secondary-button" id="cancel-group-dialog">Cancelar</button>
        <button type="submit" class="primary-button" id="group-submit-button">Salvar grupo</button>
      </div>
    </form>
  </dialog>

  <dialog id="photo-lightbox-dialog" class="photo-lightbox-dialog">
    <div class="photo-lightbox-head">
      <div>
        <strong id="lightbox-title">Comprovante da viagem</strong>
        <small id="lightbox-meta"></small>
      </div>
      <div class="photo-lightbox-actions">
        <button type="button" class="secondary-button is-hidden" id="lightbox-toggle-drive-preview">Prévia do Drive</button>
        <a id="lightbox-external-link" class="secondary-button" href="#" target="_blank" rel="noopener noreferrer">Abrir no Drive</a>
        <button type="button" class="icon-button" id="close-lightbox-dialog" aria-label="Fechar visualização">×</button>
      </div>
    </div>
    <div class="photo-lightbox-stage">
      <div id="lightbox-status" class="photo-lightbox-status is-hidden">Carregando visualização...</div>
      <img id="lightbox-image" alt="Foto de comprovante ampliada" referrerpolicy="no-referrer">
      <iframe id="lightbox-iframe" class="photo-lightbox-iframe is-hidden" title="Pré-visualização do Google Drive" allow="autoplay"></iframe>
    </div>
  </dialog>

  <dialog id="workspace-confirm-dialog" class="schedule-dialog workspace-confirm-dialog">
    <div class="workspace-confirm-body">
      <div class="dialog-heading">
        <div>
          <span class="section-kicker">CONFIRMAÇÃO GOOGLE DRIVE</span>
          <h2 id="workspace-confirm-title">Confirmar ação</h2>
        </div>
      </div>
      <p class="dialog-description" id="workspace-confirm-description"></p>
      <ul id="workspace-confirm-details" class="workspace-confirm-details"></ul>
      <div class="dialog-actions">
        <button type="button" class="secondary-button" id="workspace-confirm-cancel">Cancelar</button>
        <button type="button" class="primary-button" id="workspace-confirm-accept">Confirmar</button>
      </div>
    </div>
  </dialog>

  </div>
`
}
