/*
 * Bolão Flamengo 2026 - Main Application Logic
 * Versão: 1.0.1
 * Última atualização: 2026-01-XX
 * 
 * Para forçar atualização do cache, altere a versão acima e no index.html.
 * Exemplo: Versão: 1.0.2
 */

// Função para exibir alertas usando Bootstrap Modal
function showAlert(message, type = 'info', title = null) {
    const modal = document.getElementById('alertModal');
    const modalTitle = document.getElementById('alertModalTitle');
    const modalBody = document.getElementById('alertModalBody');
    const modalHeader = document.getElementById('alertModalHeader');
    
    // Verificar se Bootstrap está disponível
    if (typeof bootstrap === 'undefined') {
        // Fallback para alert nativo se Bootstrap não estiver carregado
        alert(message);
        return;
    }
    
    // Definir título padrão baseado no tipo (sem ícones)
    if (!title) {
        switch(type) {
            case 'success':
                title = 'Sucesso';
                break;
            case 'error':
            case 'danger':
                title = 'Erro';
                break;
            case 'warning':
                title = 'Atenção';
                break;
            default:
                title = 'Informação';
        }
    }
    
    modalTitle.textContent = title;
    modalBody.innerHTML = `<p class="mb-0">${message}</p>`;
    
    // Remover classes de tipo anteriores
    modalHeader.className = 'modal-header';
    const closeBtn = modalHeader.querySelector('.btn-close');
    
    // Adicionar classe de tipo e ajustar botão de fechar
    if (type === 'success') {
        modalHeader.classList.add('bg-success', 'text-white');
        if (closeBtn) closeBtn.classList.add('btn-close-white');
    } else if (type === 'error' || type === 'danger') {
        modalHeader.classList.add('bg-danger', 'text-white');
        if (closeBtn) closeBtn.classList.add('btn-close-white');
    } else if (type === 'warning') {
        modalHeader.classList.add('bg-warning', 'text-dark');
        if (closeBtn) closeBtn.classList.remove('btn-close-white');
    } else {
        modalHeader.classList.add('bg-info', 'text-white');
        if (closeBtn) closeBtn.classList.add('btn-close-white');
    }
    
    // Mostrar modal usando Bootstrap
    // Verificar se já existe uma instância do modal
    let bsModal = bootstrap.Modal.getInstance(modal);
    if (!bsModal) {
        bsModal = new bootstrap.Modal(modal, {
            backdrop: true,
            keyboard: true,
            focus: true
        });
    }
    bsModal.show();
}

// Helper para obter bcryptjs
function getBcrypt() {
    // bcryptjs pode estar em diferentes lugares dependendo de como foi carregado
    // Quando carregado via CDN, geralmente está disponível como 'bcrypt' globalmente
    
    // Debug: verificar o que está disponível
    console.log('[getBcrypt] Verificando disponibilidade do bcryptjs...');
    console.log('[getBcrypt] typeof window:', typeof window);
    console.log('[getBcrypt] window.bcrypt:', typeof window !== 'undefined' ? typeof window.bcrypt : 'N/A');
    console.log('[getBcrypt] typeof bcrypt:', typeof bcrypt);
    console.log('[getBcrypt] window.dcodeIO:', typeof window !== 'undefined' && window.dcodeIO ? typeof window.dcodeIO.bcrypt : 'N/A');
    
    if (typeof window !== 'undefined' && window.bcrypt) {
        console.log('[getBcrypt] Usando window.bcrypt');
        return window.bcrypt;
    }
    // Tentar acessar diretamente (pode estar no escopo global)
    if (typeof bcrypt !== 'undefined') {
        console.log('[getBcrypt] Usando bcrypt global');
        return bcrypt;
    }
    // Se ainda não encontrou, tentar acessar via dcodeIO (algumas versões do bcryptjs)
    if (typeof window !== 'undefined' && window.dcodeIO && window.dcodeIO.bcrypt) {
        console.log('[getBcrypt] Usando window.dcodeIO.bcrypt');
        return window.dcodeIO.bcrypt;
    }
    
    console.error('[getBcrypt] bcryptjs não encontrado!');
    throw new Error('bcryptjs não está disponível. Verifique se o CDN foi carregado no index.html');
}

// Estado da aplicação
let currentUser = null;
let currentGameId = null;
let championships = [];
let games = [];
let bets = [];
let users = [];
let players = []; // Elenco do Flamengo
let config = {
    maxGoals: 20,
    weights: {
        exactScore: 10,       // Cravar placar exato
        resultPlusGoals: 20,  // Acertar resultado + gols de um time
        correctResult: 3,     // Acertar vitória/empate/derrota
        correctGoals: 2,      // Acertar número de gols de um time
        correctScorers: 5     // Acertar marcadores (por gol)
    },
    // Pesos por campeonato e fase (estrutura: championshipPhaseWeights[campeonato][fase])
    // O peso "regular" de cada campeonato é o que era o peso do campeonato anteriormente
    // Valores baseados na database atual:
    // - Brasileirão: regular = 1
    // - Carioca: regular = 0.5
    // - Recopa: regular = 1.5
    // - Supercopa do Rei: regular = 1.5
    championshipPhaseWeights: {
        brasileirao: {
            regular: 1,
            oitavas: 1.5,
            quartas: 1.75,
            semi: 2,
            final: 3
        },
        carioca: {
            regular: 0.5,
            oitavas: 0.75,
            quartas: 0.875,
            semi: 1,
            final: 1.5
        },
        recopa: {
            regular: 1.5,
            oitavas: 2.25,
            quartas: 2.625,
            semi: 3,
            final: 4.5
        },
        supercopa: {
            regular: 1.5,
            oitavas: 2.25,
            quartas: 2.625,
            semi: 3,
            final: 4.5
        }
    }
};
let db = null;
let unsubscribeFunctions = {}; // Armazenar funções de unsubscribe
let lastGameStatusSyncTime = 0; // Throttle: próximo → ao vivo (máx. 1x a cada 2 min)

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
    initializeApp();
    setupEventListeners();
    loadData();
    initBannerAnimation();
    
    // Inicializar indicadores de scroll após carregar
    setTimeout(() => {
        initScrollIndicators();
    }, 500);
});

let isInitialized = false;

function initializeApp() {
    if (isInitialized) {
        console.warn('[initializeApp] App já foi inicializado, pulando...');
        return;
    }
    
    console.log('[initializeApp] Inicializando app...');
    isInitialized = true;
    
    // Verificar se há usuário salvo
    const savedUser = localStorage.getItem('currentUser');
    if (savedUser) {
        currentUser = JSON.parse(savedUser);
        updateUserUI();
    }

    // Verificar se Firebase está disponível
    if (window.firebaseDb) {
        db = window.firebaseDb;
        setupRealtimeListeners();
    } else {
        // Tentar novamente após um pequeno delay se Firebase ainda não estiver pronto
        setTimeout(() => {
            if (window.firebaseDb && !db) {
                db = window.firebaseDb;
                setupRealtimeListeners();
            }
        }, 500);
    }
}

function setupRealtimeListeners() {
    if (!db) {
        console.log('[setupRealtimeListeners] DB não disponível, pulando...');
        return;
    }
    
    // Limpar listeners anteriores se existirem
    const existingListeners = Object.keys(unsubscribeFunctions).length;
    if (existingListeners > 0) {
        console.log(`[setupRealtimeListeners] Limpando ${existingListeners} listeners anteriores`);
        Object.values(unsubscribeFunctions).forEach(unsubscribe => {
            if (unsubscribe && typeof unsubscribe === 'function') {
                unsubscribe();
            }
        });
    }
    unsubscribeFunctions = {};
    
    console.log('[setupRealtimeListeners] Criando novos listeners...');
    
    const { collection, onSnapshot } = window.firebaseFunctions;

    // Escutar jogos
    const unsubscribeGames = onSnapshot(collection(db, 'games'), (snapshot) => {
        // Mapear documentos para jogos
        const newGames = snapshot.docs.map(doc => {
            const data = doc.data();
            return {
                id: doc.id,
                ...data,
                date: data.date?.toDate ? data.date.toDate() : new Date(data.date),
                homeAway: data.homeAway || 'mandante', // Fallback para mandante
                phase: data.phase || 'regular', // Fallback para regular
                location: data.location || null // Opcional
            };
        });
        
        // Remover duplicatas por ID (manter apenas o primeiro)
        const uniqueGames = [];
        const seenIds = new Set();
        newGames.forEach(game => {
            if (!seenIds.has(game.id)) {
                seenIds.add(game.id);
                uniqueGames.push(game);
            }
        });
        
        games = uniqueGames;
        
        console.log(`[Games Listener] Total de jogos: ${games.length} (únicos: ${uniqueGames.length}, duplicatas removidas: ${newGames.length - uniqueGames.length})`);
        
        // Atualizar flag de jogo ao vivo
        updateLiveGameFlag();
        // Sincronizar status: próximo → ao vivo quando o horário de início já passou (só para admin)
        syncGameStatusToLive();
        
        if (document.getElementById('games-view').classList.contains('active')) {
            renderGames();
        }
        if (document.getElementById('ranking-view').classList.contains('active')) {
            calculateRanking(); // Função async
        }
        // Atualizar palpites quando jogos são modificados (placar ou marcadores)
        if (document.getElementById('my-bets-view').classList.contains('active')) {
            renderBets();
        }
    });
    unsubscribeFunctions.games = unsubscribeGames;

    // Escutar campeonatos
    const unsubscribeChampionships = onSnapshot(collection(db, 'championships'), (snapshot) => {
        championships = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
        updateChampionshipFilters();
        if (document.getElementById('ranking-view').classList.contains('active')) {
            calculateRanking(); // Função async
        }
    });
    unsubscribeFunctions.championships = unsubscribeChampionships;

    // Escutar usuários
    const unsubscribeUsers = onSnapshot(collection(db, 'users'), (snapshot) => {
        users = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
        if (document.getElementById('ranking-view').classList.contains('active')) {
            calculateRanking(); // Função async
        }
    });
    unsubscribeFunctions.users = unsubscribeUsers;

    // Escutar palpites (será recriado quando o usuário fizer login)
    if (currentUser) {
        setupBetsListener();
    }

    // Escutar jogadores
    const unsubscribePlayers = onSnapshot(collection(db, 'players'), (snapshot) => {
        players = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        })).sort((a, b) => (a.number || 999) - (b.number || 999));
        if (document.getElementById('players-tab').classList.contains('active')) {
            renderPlayers();
        }
    });
    unsubscribeFunctions.players = unsubscribePlayers;

    // Escutar configurações
    const unsubscribeConfig = onSnapshot(collection(db, 'config'), (snapshot) => {
        if (!snapshot.empty) {
            const configDoc = snapshot.docs[0].data();
            
            // Migração: se tiver estrutura antiga (championshipWeights + phaseWeights), converter para nova estrutura
            if (configDoc.championshipWeights && configDoc.phaseWeights && !configDoc.championshipPhaseWeights) {
                console.log('[Config] Migrando estrutura antiga para nova...');
                console.log('[Config] championshipWeights encontrados:', configDoc.championshipWeights);
                console.log('[Config] phaseWeights encontrados:', configDoc.phaseWeights);
                
                const championshipPhaseWeights = {};
                
                // Para cada campeonato, criar pesos por fase
                // O peso "regular" é o peso base do campeonato (não multiplicado)
                // As outras fases são multiplicadas pelo peso base
                Object.keys(configDoc.championshipWeights).forEach(champId => {
                    const baseWeight = configDoc.championshipWeights[champId]; // Este é o peso "regular"
                    const phaseWeights = configDoc.phaseWeights;
                    
                    // O peso regular é o próprio peso base (não multiplica por phaseWeights.regular)
                    // As outras fases multiplicam o peso base pelo multiplicador da fase
                    championshipPhaseWeights[champId] = {
                        regular: baseWeight, // Peso base do campeonato (equivalente ao antigo championshipWeights)
                        oitavas: baseWeight * (phaseWeights.oitavas || 1.5),
                        quartas: baseWeight * (phaseWeights.quartas || 1.75),
                        semi: baseWeight * (phaseWeights.semi || 2),
                        final: baseWeight * (phaseWeights.final || 3)
                    };
                    
                    console.log(`[Config] ${champId}: regular=${championshipPhaseWeights[champId].regular}, oitavas=${championshipPhaseWeights[champId].oitavas}, quartas=${championshipPhaseWeights[champId].quartas}, semi=${championshipPhaseWeights[champId].semi}, final=${championshipPhaseWeights[champId].final}`);
                });
                
                configDoc.championshipPhaseWeights = championshipPhaseWeights;
                console.log('[Config] Migração concluída:', championshipPhaseWeights);
                
                // Salvar a nova estrutura no Firestore (opcional, mas recomendado)
                // Isso garante que na próxima vez não precise migrar novamente
                try {
                    const { setDoc, doc } = window.firebaseFunctions;
                    setDoc(doc(db, 'config', 'main'), {
                        ...configDoc,
                        championshipPhaseWeights: championshipPhaseWeights
                    }, { merge: true }).then(() => {
                        console.log('[Config] Nova estrutura salva no Firestore');
                    }).catch(err => {
                        console.error('[Config] Erro ao salvar nova estrutura:', err);
                    });
                } catch (error) {
                    console.error('[Config] Erro ao tentar salvar migração:', error);
                }
            }
            
            config = { ...config, ...configDoc };
            // Garantir peso resultPlusGoals para configs antigas do Firestore
            if (config.weights && config.weights.resultPlusGoals == null) {
                config.weights.resultPlusGoals = 20;
            }
            if (document.getElementById('config-tab').classList.contains('active')) {
                renderConfig();
            }
        }
    });
    unsubscribeFunctions.config = unsubscribeConfig;
}

function setupBetsListener() {
    if (!db || !currentUser) {
        console.log('[setupBetsListener] DB ou usuário não disponível, pulando...');
        return;
    }
    
    // Limpar listener anterior de bets se existir
    if (unsubscribeFunctions.bets) {
        console.log('[setupBetsListener] Limpando listener anterior de bets');
        unsubscribeFunctions.bets();
        unsubscribeFunctions.bets = null;
    }
    
    console.log('[setupBetsListener] Criando novo listener de bets para usuário:', currentUser.id);
    
    const { collection, query, where, onSnapshot } = window.firebaseFunctions;
    const unsubscribeBets = onSnapshot(query(collection(db, 'bets'), where('userId', '==', currentUser.id)), (snapshot) => {
        const newBets = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
        
        // Remover duplicatas
        const uniqueBets = [];
        const seenBetIds = new Set();
        newBets.forEach(bet => {
            if (!seenBetIds.has(bet.id)) {
                seenBetIds.add(bet.id);
                uniqueBets.push(bet);
            }
        });
        
        bets = uniqueBets;
        console.log(`[Bets Listener] Total de palpites: ${bets.length}`);
        
        if (document.getElementById('my-bets-view').classList.contains('active')) {
            renderBets();
        }
        // Atualizar jogos para mostrar palpites atualizados
        if (document.getElementById('games-view').classList.contains('active')) {
            renderGames();
        }
    });
    unsubscribeFunctions.bets = unsubscribeBets;
}

function setupEventListeners() {
    // Navegação
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const view = e.target.dataset.view;
            switchView(view);
        });
    });

    // Login
    document.getElementById('login-btn').addEventListener('click', () => {
        document.getElementById('login-modal').style.display = 'block';
    });

    document.getElementById('submit-login').addEventListener('click', handleLogin);
    document.getElementById('logout-btn').addEventListener('click', handleLogout);

    // Modals
    document.querySelectorAll('.close').forEach(closeBtn => {
        closeBtn.addEventListener('click', (e) => {
            const modal = e.target.closest('.modal');
            modal.style.display = 'none';
            
            // Destruir gráficos do participante se o modal for fechado
            if (modal.id === 'participant-charts-modal') {
                Object.values(participantChartsInstances).forEach(chart => {
                    if (chart && typeof chart.destroy === 'function') {
                        chart.destroy();
                    }
                });
                participantChartsInstances = {};
            }
        });
    });

    window.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal')) {
            e.target.style.display = 'none';
            
            // Destruir gráficos do participante se o modal for fechado
            if (e.target.id === 'participant-charts-modal') {
                Object.values(participantChartsInstances).forEach(chart => {
                    if (chart && typeof chart.destroy === 'function') {
                        chart.destroy();
                    }
                });
                participantChartsInstances = {};
            }
        }
    });

    // Filtros
    // O navegador pode restaurar o valor do <select> depois de um refresh (autofill de formulário),
    // deixando a tela diferente do estado real. Começamos sempre do padrão.
    const initialChampFilter = document.getElementById('championship-filter');
    const initialStatusFilter = document.getElementById('status-filter');
    if (initialChampFilter) initialChampFilter.value = '';
    if (initialStatusFilter) initialStatusFilter.value = '';
    document.getElementById('championship-filter')?.addEventListener('change', filterGames);
    document.getElementById('status-filter')?.addEventListener('change', filterGames);
    // Admin tabs
    document.querySelectorAll('.admin-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
            const tabName = e.target.dataset.tab;
            switchAdminTab(tabName);
        });
    });

    // Admin actions
    document.getElementById('add-game-btn')?.addEventListener('click', () => openGameModal());
    document.getElementById('submit-game')?.addEventListener('click', saveGame);
    document.getElementById('add-player-btn')?.addEventListener('click', addPlayer);
    document.getElementById('send-invite-btn')?.addEventListener('click', sendInvite);
    document.getElementById('save-config')?.addEventListener('click', showConfigSaveConfirmModal);
    document.getElementById('config-save-confirm-btn')?.addEventListener('click', onConfirmConfigSave);
    document.getElementById('import-games-btn')?.addEventListener('click', parseImportData);
    document.getElementById('confirm-import-btn')?.addEventListener('click', confirmImport);
    document.getElementById('cancel-import-btn')?.addEventListener('click', () => {
        document.getElementById('import-modal').style.display = 'none';
    });
    document.getElementById('import-players-btn')?.addEventListener('click', parseImportPlayersData);
    document.getElementById('confirm-import-players-btn')?.addEventListener('click', confirmImportPlayers);
    document.getElementById('cancel-import-players-btn')?.addEventListener('click', () => {
        document.getElementById('import-players-modal').style.display = 'none';
    });
    document.getElementById('add-game-scorer-btn')?.addEventListener('click', addGameScorerInput);
    document.getElementById('submit-player-edit')?.addEventListener('click', savePlayerEdit);

    // Bet
    document.getElementById('submit-bet')?.addEventListener('click', submitBet);
    document.getElementById('add-scorer-btn')?.addEventListener('click', addScorerInput);
    
    // Live game flag
    document.getElementById('live-game-flag')?.addEventListener('click', scrollToLiveGame);
    
    // Profile
    document.getElementById('change-password-btn')?.addEventListener('click', () => {
        document.getElementById('change-password-modal').style.display = 'block';
    });
    document.getElementById('submit-change-password')?.addEventListener('click', changePassword);
    document.getElementById('cancel-change-password')?.addEventListener('click', () => {
        document.getElementById('change-password-modal').style.display = 'none';
        document.getElementById('current-password').value = '';
        document.getElementById('new-password').value = '';
        document.getElementById('confirm-password').value = '';
        document.getElementById('change-password-error').style.display = 'none';
    });
    
    // Admin - Reset Password
    document.getElementById('submit-reset-password')?.addEventListener('click', resetUserPassword);
    document.getElementById('cancel-reset-password')?.addEventListener('click', () => {
        document.getElementById('reset-password-modal').style.display = 'none';
        document.getElementById('reset-password-new').value = '';
        document.getElementById('reset-password-confirm').value = '';
        document.getElementById('reset-password-error').style.display = 'none';
        window.resetPasswordUserId = null;
    });
    
    // Admin - Delete User
    document.getElementById('submit-delete-user')?.addEventListener('click', deleteUser);
    document.getElementById('cancel-delete-user')?.addEventListener('click', () => {
        document.getElementById('delete-user-modal').style.display = 'none';
        document.getElementById('delete-user-error').style.display = 'none';
        window.deleteUserId = null;
    });
    
    // Fechar modais ao clicar no X
    document.querySelectorAll('.modal .close').forEach(closeBtn => {
        closeBtn.addEventListener('click', function() {
            const modal = this.closest('.modal');
            if (modal) {
                modal.style.display = 'none';
                // Limpar campos e erros
                const errorEl = modal.querySelector('.error-message');
                if (errorEl) errorEl.style.display = 'none';
                if (modal.id === 'reset-password-modal') {
                    document.getElementById('reset-password-new').value = '';
                    document.getElementById('reset-password-confirm').value = '';
                    window.resetPasswordUserId = null;
                } else if (modal.id === 'delete-user-modal') {
                    window.deleteUserId = null;
                }
            }
        });
    });
}

function switchView(viewName) {
    // Esconder todas as views
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

    // Mostrar view selecionada
    document.getElementById(`${viewName}-view`).classList.add('active');
    document.querySelector(`[data-view="${viewName}"]`).classList.add('active');

    // Carregar dados específicos
    if (viewName === 'ranking') {
        calculateRanking(); // Função async, mas não precisa await aqui
    } else if (viewName === 'games') {
        renderGames();
        // Atualizar flag após renderizar jogos
        updateLiveGameFlag();
    } else if (viewName === 'my-bets' && currentUser) {
        loadUserBets();
        renderBets();
    } else if (viewName === 'profile' && currentUser) {
        renderProfile();
    } else if (viewName === 'admin' && currentUser?.isAdmin) {
        loadAdminData();
    }
}

function switchAdminTab(tabName) {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.remove('active'));

    document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');
    document.getElementById(`${tabName}-tab`).classList.add('active');

    if (tabName === 'config') {
        renderConfig();
    } else if (tabName === 'games') {
        renderAdminGames();
    } else if (tabName === 'players') {
        renderPlayers();
    } else if (tabName === 'invites') {
        loadInvites();
    } else if (tabName === 'users') {
        loadUsers();
    }
}

async function handleLogin() {
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    const errorEl = document.getElementById('login-error');

    if (!email || !password) {
        errorEl.textContent = 'Preencha todos os campos';
        errorEl.style.display = 'block';
        return;
    }

    if (db) {
        // Buscar usuário no Firestore
        const { collection, getDocs, query, where } = window.firebaseFunctions;
        const q = query(collection(db, 'users'), where('email', '==', email));
        const snapshot = await getDocs(q);

        if (snapshot.empty) {
            errorEl.textContent = 'Email não encontrado';
            errorEl.style.display = 'block';
            return;
        }

        const userDoc = snapshot.docs[0];
        const userData = userDoc.data();

        // Verificar senha usando bcrypt
        let passwordValid = false;
        if (userData.password) {
            try {
                const bcryptLib = getBcrypt();
                console.log('[Login] bcryptjs encontrado:', !!bcryptLib);
                console.log('[Login] Tipo de senha no DB:', userData.password.startsWith('$2a$') || userData.password.startsWith('$2b$') ? 'hash' : 'texto plano');
                console.log('[Login] Primeiros caracteres do hash:', userData.password.substring(0, 20));
                
                // Verificar se a senha está em hash (começa com $2a$ ou $2b$)
                if (userData.password.startsWith('$2a$') || userData.password.startsWith('$2b$')) {
                    // Senha está em hash, comparar usando bcrypt
                    console.log('[Login] Comparando senha com hash...');
                    passwordValid = bcryptLib.compareSync(password, userData.password);
                    console.log('[Login] Resultado da comparação:', passwordValid);
                    
                    if (!passwordValid) {
                        console.warn('[Login] Senha não corresponde ao hash. Verificando se bcrypt está funcionando...');
                        // Teste de diagnóstico
                        const testHash = bcryptLib.hashSync('test', 10);
                        const testCompare = bcryptLib.compareSync('test', testHash);
                        console.log('[Login] Teste de bcrypt:', testCompare ? 'OK' : 'FALHOU');
                    }
                } else {
                    // Senha antiga em texto plano (migração gradual)
                    // Comparar diretamente e, se válida, atualizar para hash
                    console.log('[Login] Senha em texto plano, comparando diretamente...');
                    if (userData.password === password) {
                        passwordValid = true;
                        console.log('[Login] Senha correta, migrando para hash...');
                        // Atualizar para hash (opcional, pode fazer em background)
                        try {
                            const hashedPassword = bcryptLib.hashSync(password, 10);
                            const { setDoc, doc } = window.firebaseFunctions;
                            await setDoc(doc(db, 'users', userDoc.id), {
                                password: hashedPassword
                            }, { merge: true });
                            console.log('[Login] Senha migrada para hash com sucesso');
                        } catch (error) {
                            console.error('Erro ao atualizar senha para hash:', error);
                        }
                    } else {
                        console.log('[Login] Senha em texto plano não corresponde');
                    }
                }
            } catch (error) {
                console.error('Erro ao verificar senha:', error);
                console.error('Stack trace:', error.stack);
                errorEl.textContent = 'Erro de configuração. Recarregue a página.';
                errorEl.style.display = 'block';
                return;
            }
        } else {
            console.warn('[Login] Usuário não tem senha definida');
        }
        
        if (!passwordValid) {
            errorEl.textContent = 'Senha incorreta';
            errorEl.style.display = 'block';
            return;
        }

        currentUser = {
            id: userDoc.id,
            ...userData
        };

        // Se o usuário foi convidado e ainda não aceitou, marcar como aceito agora
        if (userData.invited && !userData.acceptedAt && db) {
            try {
                const { setDoc, doc, Timestamp } = window.firebaseFunctions;
                await setDoc(doc(db, 'users', userDoc.id), {
                    acceptedAt: Timestamp.now()
                }, { merge: true });
                // Atualizar lista de convites se estiver na aba de convites
                if (document.getElementById('invites-tab')?.classList.contains('active')) {
                    setTimeout(() => loadInvites(), 500);
                }
            } catch (error) {
                console.error('Erro ao marcar convite como aceito:', error);
            }
        }
        
        // Configurar listener de palpites após login
        if (db) {
            setupBetsListener();
        }
    } else {
        // Modo offline
        currentUser = {
            id: email.replace(/[^a-zA-Z0-9]/g, '_'),
            email: email,
            name: email.split('@')[0],
            isAdmin: email === 'admin@flamengo.com'
        };
    }

    localStorage.setItem('currentUser', JSON.stringify(currentUser));
    updateUserUI();
    document.getElementById('login-modal').style.display = 'none';
    errorEl.style.display = 'none';
    document.getElementById('login-email').value = '';
    document.getElementById('login-password').value = '';

    if (currentUser && db) {
        await loadUserBets();
    }
}

function handleLogout() {
    currentUser = null;
    localStorage.removeItem('currentUser');
    
    // Limpar listener de bets ao fazer logout
    if (unsubscribeFunctions.bets) {
        unsubscribeFunctions.bets();
        unsubscribeFunctions.bets = null;
    }
    
    bets = []; // Limpar palpites locais
    
    updateUserUI();
    switchView('ranking');
    
    // Atualizar visualização de jogos para remover seção de palpite
    if (document.getElementById('games-view').classList.contains('active')) {
        renderGames();
    }
}

function updateUserUI() {
    const loginBtn = document.getElementById('login-btn');
    const userInfo = document.getElementById('user-info');
    const myBetsNav = document.getElementById('my-bets-nav');
    const profileNav = document.getElementById('profile-nav');
    const adminNav = document.getElementById('admin-nav');

    if (currentUser) {
        loginBtn.style.display = 'none';
        userInfo.style.display = 'flex';
        document.getElementById('user-name').textContent = currentUser.name;
        myBetsNav.style.display = 'block';
        profileNav.style.display = 'block';
        
        if (currentUser.isAdmin) {
            adminNav.style.display = 'block';
        }
        
        // Atualizar informações do perfil se estiver na view de perfil
        if (document.getElementById('profile-view')?.classList.contains('active')) {
            renderProfile();
        }
    } else {
        loginBtn.style.display = 'block';
        userInfo.style.display = 'none';
        myBetsNav.style.display = 'none';
        profileNav.style.display = 'none';
        adminNav.style.display = 'none';
    }
    
    // Atualizar flag de jogo ao vivo
    updateLiveGameFlag();
}

// Função para atualizar a flag de jogo ao vivo
function updateLiveGameFlag() {
    const liveGameFlag = document.getElementById('live-game-flag');
    if (!liveGameFlag) return;
    
    // Verificar se há algum jogo com status 'live'
    const liveGames = games.filter(game => game.status === 'live');
    
    if (liveGames.length > 0) {
        // Mostrar flag
        liveGameFlag.style.display = 'flex';
    } else {
        // Ocultar flag
        liveGameFlag.style.display = 'none';
    }
}

/** Intervalo mínimo entre execuções da sincronização próximo → ao vivo (ms). */
const GAME_STATUS_SYNC_INTERVAL_MS = 2 * 60 * 1000;

/**
 * Sincroniza status dos jogos: atualiza de "próximo" para "ao vivo" quando o horário
 * de início já passou. Qualquer usuário logado dispara a checagem (throttle 2 min).
 * A escrita no Firestore só é permitida para admin pelas regras atuais; se quiser
 * que qualquer usuário atualize, use uma Cloud Function callable (AUTOMACAO_STATUS_JOGO.md).
 * Horário: o app cadastra o início do jogo em Brasília (America/Sao_Paulo); a comparação
 * usa instantes UTC (start <= now), então está alinhada ao horário de Brasília.
 */
async function syncGameStatusToLive() {
    if (!db || !currentUser) return;
    const now = Date.now();
    if (lastGameStatusSyncTime > 0 && now - lastGameStatusSyncTime < GAME_STATUS_SYNC_INTERVAL_MS) return;
    lastGameStatusSyncTime = now;

    const upcoming = games.filter(g => g.status === 'upcoming');
    if (upcoming.length === 0) return;

    // "Agora" em instante UTC (equivale ao mesmo momento em Brasília)
    const nowInstant = new Date();
    const toLive = [];
    for (const game of upcoming) {
        const start = game.date?.toDate ? game.date.toDate() : new Date(game.date);
        if (start <= nowInstant) toLive.push(game);
    }
    if (toLive.length === 0) return;

    try {
        const { updateDoc, doc } = window.firebaseFunctions;
        await Promise.all(toLive.map(game => updateDoc(doc(db, 'games', game.id), { status: 'live' })));
        console.log(`[syncGameStatusToLive] ${toLive.length} jogo(s) atualizado(s) para "ao vivo".`);
    } catch (err) {
        console.warn('[syncGameStatusToLive] Erro ao atualizar status:', err);
    }
}

// Função para scroll até o jogo ao vivo quando clicar na flag
function scrollToLiveGame() {
    // Encontrar o primeiro jogo ao vivo
    const liveGames = games.filter(game => game.status === 'live');
    if (liveGames.length === 0) {
        // Se não houver jogo ao vivo, apenas abrir a aba de jogos
        switchView('games');
        return;
    }
    
    // Abrir a aba de jogos
    switchView('games');
    
    // Aguardar um pouco para garantir que a view foi renderizada
    setTimeout(() => {
        // Encontrar o primeiro jogo ao vivo na lista renderizada
        const firstLiveGame = liveGames[0];
        const gameCard = document.getElementById(`game-${firstLiveGame.id}`);
        
        if (gameCard) {
            // Fazer scroll suave até o card do jogo
            gameCard.scrollIntoView({ 
                behavior: 'smooth', 
                block: 'center' 
            });
            
            // Adicionar um destaque visual temporário
            gameCard.style.transition = 'box-shadow 0.3s ease';
            gameCard.style.boxShadow = '0 0 20px rgba(255, 0, 0, 0.5)';
            setTimeout(() => {
                gameCard.style.boxShadow = '';
            }, 2000);
        } else {
            // Se o card não foi encontrado, pode estar filtrado
            // Remover filtros temporariamente e tentar novamente
            const statusFilter = document.getElementById('status-filter');
            if (statusFilter && statusFilter.value !== '') {
                statusFilter.value = '';
                renderGames();
                setTimeout(() => {
                    const gameCardRetry = document.getElementById(`game-${firstLiveGame.id}`);
                    if (gameCardRetry) {
                        gameCardRetry.scrollIntoView({ 
                            behavior: 'smooth', 
                            block: 'center' 
                        });
                        gameCardRetry.style.transition = 'box-shadow 0.3s ease';
                        gameCardRetry.style.boxShadow = '0 0 20px rgba(255, 0, 0, 0.5)';
                        setTimeout(() => {
                            gameCardRetry.style.boxShadow = '';
                        }, 2000);
                    }
                }, 300);
            }
        }
    }, 300);
}

async function loadData() {
    if (db) {
        // Dados serão carregados via listeners em tempo real
        return;
    }

    // Dados offline para teste
    loadOfflineData();
}

function loadOfflineData() {
    championships = [
        { id: 'brasileirao', name: 'Brasileirão Série A', weight: 3 },
        { id: 'libertadores', name: 'Libertadores', weight: 5 },
        { id: 'copa_brasil', name: 'Copa do Brasil', weight: 4 },
        { id: 'mundial', name: 'Mundial', weight: 6 }
    ];

    games = [
        {
            id: '1',
            championship: 'brasileirao',
            opponent: 'Palmeiras',
            date: new Date('2026-03-15T20:00:00'),
            flamengoScore: null,
            opponentScore: null,
            status: 'upcoming',
            scorers: []
        }
    ];

    players = [
        { id: '1', name: 'Gabigol', number: 10 },
        { id: '2', name: 'Pedro', number: 9 },
        { id: '3', name: 'Arrascaeta', number: 14 }
    ];

    updateChampionshipFilters();
    renderGames();
    calculateRanking();
}

function updateChampionshipFilters() {
    const filter = document.getElementById('championship-filter');
    const gameFilter = document.getElementById('game-championship');
    
    // Coletar todos os campeonatos (da lista + dos jogos)
    const allChampIds = new Set();
    championships.forEach(c => allChampIds.add(c.id));
    games.forEach(g => {
        if (g.championship) allChampIds.add(g.championship);
    });
    
    // Criar lista completa de campeonatos
    const allChampionships = [...championships];
    allChampIds.forEach(champId => {
        if (!championships.find(c => c.id === champId)) {
            allChampionships.push({
                id: champId,
                name: champId.split('_').map(word => 
                    word.charAt(0).toUpperCase() + word.slice(1)
                ).join(' ')
            });
        }
    });
    
    const options = allChampionships.map(champ => 
        `<option value="${champ.id}">${champ.name}</option>`
    ).join('');

    // Reconstruir as opções apaga a seleção atual; guardamos e restauramos o valor
    // (isso roda a cada atualização em tempo real de jogos/campeonatos).
    const prevFilterValue = filter ? filter.value : '';
    const prevGameFilterValue = gameFilter ? gameFilter.value : '';

    if (filter) {
        filter.innerHTML = '<option value="">Todos os campeonatos</option>' + options;
        if (prevFilterValue && allChampIds.has(prevFilterValue)) {
            filter.value = prevFilterValue;
        }
    }
    if (gameFilter) {
        gameFilter.innerHTML = '<option value="">Selecione o campeonato</option>' + options;
        if (prevGameFilterValue && allChampIds.has(prevGameFilterValue)) {
            gameFilter.value = prevGameFilterValue;
        }
    }
}

async function renderGames() {
    const container = document.getElementById('games-list');
    
    // Verificar duplicatas antes de filtrar
    const gameIds = games.map(g => g.id);
    const duplicateIds = gameIds.filter((id, index) => gameIds.indexOf(id) !== index);
    if (duplicateIds.length > 0) {
        console.warn('[renderGames] Duplicatas detectadas:', duplicateIds);
        // Remover duplicatas mantendo apenas o primeiro
        const seen = new Set();
        games = games.filter(game => {
            if (seen.has(game.id)) {
                return false;
            }
            seen.add(game.id);
            return true;
        });
    }
    
    const filteredGames = getFilteredGames();
    
    console.log(`[renderGames] Total de jogos no array: ${games.length}, Filtrados: ${filteredGames.length}`);

    if (filteredGames.length === 0) {
        container.innerHTML = '<p style="text-align: center; color: #666; padding: 40px;">Nenhum jogo encontrado.</p>';
        return;
    }

    // Garantir que não há duplicatas nos jogos filtrados
    const seenFilteredIds = new Set();
    const uniqueFilteredGames = filteredGames.filter(game => {
        if (seenFilteredIds.has(game.id)) {
            console.warn(`[renderGames] Duplicata removida no filtro: ${game.id}`);
            return false;
        }
        seenFilteredIds.add(game.id);
        return true;
    });
    
    console.log(`[renderGames] Renderizando ${uniqueFilteredGames.length} jogos únicos`);

    // Identificar o próximo jogo (primeiro jogo com status "upcoming")
    const nextGame = uniqueFilteredGames.find(g => g.status === 'upcoming');
    
    // Buscar todos os palpites de jogos que estão ao vivo ou finalizados, e também do próximo jogo
    const liveOrFinishedGames = uniqueFilteredGames.filter(g => g.status === 'live' || g.status === 'finished');
    const gamesToFetchBets = nextGame 
        ? [...liveOrFinishedGames, nextGame]
        : liveOrFinishedGames;
    const allBetsMap = {}; // Mapa: gameId -> array de palpites
    
    if (gamesToFetchBets.length > 0 && db) {
        try {
            const { collection, getDocs } = window.firebaseFunctions;
            // Buscar todos os palpites de uma vez
            const allBetsSnapshot = await getDocs(collection(db, 'bets'));
            const allBetsData = allBetsSnapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
            
            // Agrupar palpites por gameId
            gamesToFetchBets.forEach(game => {
                allBetsMap[game.id] = allBetsData.filter(b => b.gameId === game.id);
            });
        } catch (error) {
            console.error('Erro ao buscar palpites:', error);
        }
    }

    container.innerHTML = uniqueFilteredGames.map(game => {
        const champ = championships.find(c => c.id === game.championship);
        const gameDate = game.date?.toDate ? game.date.toDate() : new Date(game.date);
        const dateStr = gameDate.toLocaleDateString('pt-BR', { 
            day: '2-digit', 
            month: '2-digit', 
            year: 'numeric' 
        });
        const timeStr = formatGameTime(game.date);
        
        // Formatar placar respeitando mando de campo
        const gameScore = game.flamengoScore !== null 
            ? formatScoreByHomeAway(game)
            : null;
        const score = gameScore ? gameScore.formatted : 'A definir';

        // Buscar palpite do usuário atual para este jogo
        const userBet = currentUser ? bets.find(b => b.gameId === game.id && b.userId === currentUser.id) : null;
        const canEditBet = currentUser && game.status === 'upcoming' && !(game.status === 'live' || game.status === 'finished');
        const canMakeBet = currentUser && game.status === 'upcoming' && !userBet;

        // Buscar todos os palpites deste jogo se estiver ao vivo ou finalizado
        const allGameBets = (game.status === 'live' || game.status === 'finished') 
            ? (allBetsMap[game.id] || [])
            : [];
        
        // Verificar se é o próximo jogo e buscar usuários sem palpite
        const isNextGame = nextGame && game.id === nextGame.id;
        let missingBetsSection = '';
        
        if (isNextGame && game.status === 'upcoming') {
            // Buscar todos os palpites deste jogo (do Firestore e local)
            const nextGameBetsFromFirestore = allBetsMap[game.id] || [];
            const nextGameBetsFromLocal = bets.filter(b => b.gameId === game.id);
            
            // Combinar palpites (remover duplicatas por userId)
            const allNextGameBets = [...nextGameBetsFromFirestore];
            nextGameBetsFromLocal.forEach(localBet => {
                if (!allNextGameBets.find(b => b.userId === localBet.userId)) {
                    allNextGameBets.push(localBet);
                }
            });
            
            const usersWithBets = new Set(allNextGameBets.map(b => b.userId));
            
            // Identificar usuários sem palpite
            const usersWithoutBets = users.filter(u => !usersWithBets.has(u.id));
            
            if (usersWithoutBets.length > 0) {
                const missingNames = usersWithoutBets
                    .map(u => u.name || 'Participante')
                    .sort((a, b) => a.localeCompare(b));
                
                missingBetsSection = `
                    <div class="missing-bets-section">
                        <div class="missing-bets-header">
                            <span class="missing-bets-label">⏳ Ainda falta palpite de:</span>
                        </div>
                        <div class="missing-bets-list">
                            ${missingNames.map(name => `
                                <span class="missing-bet-name">${name}</span>
                            `).join('')}
                        </div>
                    </div>
                `;
            }
        }

        // Formatar marcadores do palpite do usuário
        let betScorersText = '';
        if (userBet && userBet.scorers && userBet.scorers.length > 0) {
            const scorerNames = userBet.scorers.map(sId => {
                const player = players.find(p => p.id === sId);
                return player ? (player.abbreviation || player.name) : '?';
            });
            betScorersText = scorerNames.join(', ');
        }

        // Função helper para formatar marcadores de qualquer palpite
        const formatScorers = (scorers) => {
            if (!scorers || scorers.length === 0) return '';
            return scorers.map(sId => {
                const player = players.find(p => p.id === sId);
                return player ? (player.abbreviation || player.name) : '?';
            }).join(', ');
        };

        // Determinar posição dos times baseado no mando de campo
        const homeAway = game.homeAway || 'mandante'; // Fallback para mandante
        const isHome = homeAway === 'mandante';
        const leftTeam = isHome ? 'Flamengo' : game.opponent;
        const rightTeam = isHome ? game.opponent : 'Flamengo';
        
        // Formatar fase
        const phaseMap = {
            'regular': 'Regular',
            'oitavas': 'Oitavas',
            'quartas': 'Quartas',
            'semi': 'Semi',
            'final': 'Final'
        };
        const phase = game.phase || 'regular'; // Fallback para regular
        const phaseText = phaseMap[phase] || 'Regular';
        
        // Formatar mando de campo
        const homeAwayText = isHome ? 'Mandante' : 'Visitante';
        
        // Formatar local
        const locationText = game.location || 'A definir';
        
        return `
            <div class="game-card" id="game-${game.id}" data-game-id="${game.id}">
                <div class="game-card-header">
                    <div class="game-teams-container">
                        <span class="game-team ${isHome ? 'home-team' : 'away-team'}">${leftTeam}</span>
                        <span class="game-vs">vs</span>
                        <span class="game-team ${isHome ? 'away-team' : 'home-team'}">${rightTeam}</span>
                    </div>
                    <div class="game-status status-${game.status}">
                        ${getStatusText(game.status)}
                    </div>
                </div>
                
                <div class="game-details">
                    <div class="game-detail-item">
                        <span class="game-detail-label">📅 Data:</span>
                        <span class="game-detail-value">${dateStr}</span>
                    </div>
                    <div class="game-detail-item">
                        <span class="game-detail-label">🕐 Hora:</span>
                        <span class="game-detail-value">${timeStr}</span>
                    </div>
                    <div class="game-detail-item">
                        <span class="game-detail-label">🏆 Campeonato:</span>
                        <span class="game-detail-value">${champ?.name || 'N/A'}</span>
                    </div>
                    <div class="game-detail-item">
                        <span class="game-detail-label">📍 Local:</span>
                        <span class="game-detail-value">${locationText}</span>
                    </div>
                    <div class="game-detail-item">
                        <span class="game-detail-label">🏟️ Mando:</span>
                        <span class="game-detail-value">${homeAwayText}</span>
                    </div>
                    <div class="game-detail-item">
                        <span class="game-detail-label">🎯 Fase:</span>
                        <span class="game-detail-value">${phaseText}</span>
                    </div>
                    <div class="game-detail-item">
                        <span class="game-detail-label">⚽ Placar:</span>
                        <span class="game-detail-value game-score">${score}</span>
                    </div>
                </div>

                ${game.status === 'upcoming' ? `
                    ${currentUser ? `
                        <div class="game-bet-display ${userBet ? 'has-bet' : 'no-bet'}">
                            ${userBet ? `
                                <div class="game-bet-header">
                                    <span class="game-bet-label">🎯 Seu Palpite:</span>
                                    <span class="game-bet-score">${formatScoreByHomeAway(game, userBet).formatted}</span>
                                </div>
                                ${betScorersText ? `
                                    <div class="game-bet-scorers">
                                        <span class="game-bet-scorers-label">Marcadores:</span>
                                        <span class="game-bet-scorers-value">${betScorersText}</span>
                                    </div>
                                ` : ''}
                            ` : `
                                <div class="game-bet-empty">
                                    <span class="game-bet-empty-icon">📝</span>
                                    <span class="game-bet-empty-text">Ainda não foi feito palpite para este jogo</span>
                                </div>
                            `}
                        </div>
                    ` : ''}
                    ${missingBetsSection}
                ` : `
                    <div class="all-bets-section">
                        <div class="all-bets-header">
                            <h3>${game.status === 'live' ? '🔴 Palpites dos Participantes' : '📊 Palpites dos Participantes'}</h3>
                            <span class="bets-count">${allGameBets.length} palpite${allGameBets.length !== 1 ? 's' : ''}</span>
                        </div>
                        ${allGameBets.length > 0 ? `
                            <div class="all-bets-list">
                                ${allGameBets
                                    .sort((a, b) => {
                                        // Seu próprio palpite sempre primeiro
                                        if (currentUser) {
                                            if (a.userId === currentUser.id) return -1;
                                            if (b.userId === currentUser.id) return 1;
                                        }
                                        // Se o jogo está finalizado, ordenar por pontos (mais pontos primeiro)
                                        if (game.status === 'finished' && game.flamengoScore !== null) {
                                            const pointsA = calculatePoints(a, game).points;
                                            const pointsB = calculatePoints(b, game).points;
                                            if (pointsB !== pointsA) return pointsB - pointsA;
                                        }
                                        // Caso contrário, ordenar por nome
                                        const userA = users.find(u => u.id === a.userId);
                                        const userB = users.find(u => u.id === b.userId);
                                        const nameA = userA ? userA.name : '';
                                        const nameB = userB ? userB.name : '';
                                        return nameA.localeCompare(nameB);
                                    })
                                    .map(bet => {
                                    const betUser = users.find(u => u.id === bet.userId);
                                    const userName = betUser ? betUser.name : 'Participante';
                                    const isCurrentUser = currentUser && bet.userId === currentUser.id;
                                    const betScorers = formatScorers(bet.scorers);
                                    
                                    // Calcular pontos se o jogo estiver finalizado
                                    let pointsInfo = '';
                                    if (game.status === 'finished' && game.flamengoScore !== null) {
                                        const result = calculatePoints(bet, game);
                                        pointsInfo = `
                                            <div class="bet-points ${result.points > 0 ? 'points-positive' : 'points-zero'}">
                                                <span class="points-label">Pontos:</span>
                                                <span class="points-value">${result.points.toFixed(1)}</span>
                                                ${result.points > 0 ? `<span class="points-breakdown">(${result.breakdown})</span>` : ''}
                                            </div>
                                        `;
                                    }
                                    
                                    const betScore = formatScoreByHomeAway(game, bet);
                                    return `
                                        <div class="participant-bet-card ${isCurrentUser ? 'current-user-bet' : ''}">
                                            <div class="participant-bet-header">
                                                <span class="participant-name ${isCurrentUser ? 'you-label' : ''}">
                                                    ${isCurrentUser ? '👤 Você' : `👤 ${userName}`}
                                                </span>
                                                <span class="participant-bet-score">${betScore.formatted}</span>
                                            </div>
                                            ${betScorers ? `
                                                <div class="participant-bet-scorers">
                                                    <span class="scorers-label">Marcadores:</span>
                                                    <span class="scorers-value">${betScorers}</span>
                                                </div>
                                            ` : ''}
                                            ${pointsInfo}
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        ` : `
                            <div class="no-bets-message">
                                <p>Nenhum participante fez palpite para este jogo ainda.</p>
                            </div>
                        `}
                    </div>
                `}

                <div class="game-actions">
                    ${canMakeBet ? `
                        <button class="btn btn-primary btn-small" onclick="openBetModal('${game.id}')">
                            Fazer Palpite
                        </button>
                    ` : ''}
                    ${userBet && canEditBet ? `
                        <button class="btn btn-secondary btn-small" onclick="openBetModal('${game.id}')">
                            Editar Palpite
                        </button>
                    ` : ''}
                    ${userBet && (game.status === 'live' || game.status === 'finished') ? `
                        <button class="btn btn-secondary btn-small" disabled style="opacity: 0.6; cursor: not-allowed;">
                            ${game.status === 'live' ? 'Jogo ao vivo - Palpite bloqueado' : 'Jogo finalizado'}
                        </button>
                    ` : ''}
                    ${currentUser?.isAdmin ? `
                        <button class="btn btn-secondary btn-small" onclick="openGameModal('${game.id}')">
                            Editar Jogo
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');
    
    // Atualizar flag de jogo ao vivo após renderizar
    updateLiveGameFlag();
}

function getFilteredGames() {
    const champFilter = document.getElementById('championship-filter')?.value || '';
    const statusFilter = document.getElementById('status-filter')?.value || '';

    // Filtrar jogos
    let filtered = games.filter(game => {
        const champMatch = !champFilter || game.championship === champFilter;
        
        // Por padrão, não mostrar jogos finalizados (só mostrar se o filtro estiver selecionado)
        let statusMatch;
        if (statusFilter) {
            // Se há filtro selecionado, mostrar apenas os jogos com esse status
            statusMatch = game.status === statusFilter;
        } else {
            // Se não há filtro, ocultar jogos finalizados
            statusMatch = game.status !== 'finished';
        }
        
        return champMatch && statusMatch;
    });

    // Ordenar por data: se há filtro por status, ordem descending (mais recentes primeiro)
    // Caso contrário, ordem crescente (mais antigos primeiro)
    filtered.sort((a, b) => {
        const dateA = a.date?.toDate ? a.date.toDate() : new Date(a.date);
        const dateB = b.date?.toDate ? b.date.toDate() : new Date(b.date);
        if (statusFilter) {
            // Com filtro por status: descending (mais recentes primeiro)
            return dateB - dateA;
        } else {
            // Sem filtro: crescente (mais antigos primeiro)
            return dateA - dateB;
        }
    });

    return filtered;
}

function filterGames() {
    renderGames();
}

function getStatusText(status) {
    const statusMap = {
        'upcoming': 'Próximo',
        'live': 'Ao vivo',
        'finished': 'Finalizado'
    };
    return statusMap[status] || status;
}

// Função para formatar data e hora com ambos os timezones (Rio de Janeiro e EST)
function formatGameDateTime(gameDate) {
    // Converter para Date se necessário
    const date = gameDate?.toDate ? gameDate.toDate() : new Date(gameDate);
    
    // Formatar para Rio de Janeiro (America/Sao_Paulo) com AM/PM
    const rioDateFormatter = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
    const rioTimeFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });
    const rioDate = rioDateFormatter.format(date);
    const rioTime = rioTimeFormatter.format(date);
    const rioDateTime = `${rioDate} ${rioTime} BRA`;
    
    // Formatar para EST (America/Toronto - Ontario, Canadá) com AM/PM
    const estDateFormatter = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Toronto',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
    const estTimeFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Toronto',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });
    const estDate = estDateFormatter.format(date);
    const estTime = estTimeFormatter.format(date);
    
    // Se a data for a mesma, mostrar apenas hora EST, senão mostrar data e hora completas
    if (rioDate === estDate) {
        return `${rioDateTime} (${estTime} EST)`;
    } else {
        return `${rioDateTime} (${estDate} ${estTime} EST)`;
    }
}

// Função para formatar apenas a hora com ambos os timezones
function formatGameTime(gameDate) {
    const date = gameDate?.toDate ? gameDate.toDate() : new Date(gameDate);
    
    // Hora do Rio de Janeiro com AM/PM
    const rioTime = date.toLocaleTimeString('en-US', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });
    
    // Hora EST com AM/PM
    const estTime = date.toLocaleTimeString('en-US', {
        timeZone: 'America/Toronto',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });
    
    return `${rioTime} BRA<br>(${estTime} EST)`;
}

// Função helper para obter as 3 primeiras letras de um time em uppercase
function getTeamInitials(teamName) {
    if (!teamName) return '???';
    // Remover espaços e pegar as 3 primeiras letras
    const cleaned = teamName.replace(/\s+/g, '').toUpperCase();
    return cleaned.substring(0, 3) || '???';
}

// Função helper para formatar placar respeitando mando de campo
// Retorna objeto com leftScore, rightScore, leftInitials, rightInitials
function formatScoreByHomeAway(game, bet = null) {
    const homeAway = game.homeAway || 'mandante';
    const isHome = homeAway === 'mandante';
    
    // Determinar qual time fica à esquerda e qual à direita
    const leftTeamName = isHome ? 'Flamengo' : game.opponent;
    const rightTeamName = isHome ? game.opponent : 'Flamengo';
    
    // Obter iniciais
    const leftInitials = getTeamInitials(leftTeamName);
    const rightInitials = getTeamInitials(rightTeamName);
    
    // Obter placares
    let leftScore, rightScore;
    if (bet) {
        // Para palpites: usar flamengoScore e opponentScore do palpite
        leftScore = isHome ? bet.flamengoScore : bet.opponentScore;
        rightScore = isHome ? bet.opponentScore : bet.flamengoScore;
    } else {
        // Para jogos: usar flamengoScore e opponentScore do jogo
        leftScore = isHome ? game.flamengoScore : game.opponentScore;
        rightScore = isHome ? game.opponentScore : game.flamengoScore;
    }
    
    // Verificar se os placares são null/undefined
    if (leftScore === null || leftScore === undefined || rightScore === null || rightScore === undefined) {
        return {
            leftScore: null,
            rightScore: null,
            leftInitials,
            rightInitials,
            formatted: 'A definir'
        };
    }
    
    // Determinar qual time é Flamengo para aplicar cor vermelha
    const leftIsFlamengo = leftTeamName === 'Flamengo';
    const rightIsFlamengo = rightTeamName === 'Flamengo';
    
    // Criar HTML formatado com cores diferentes
    const formatted = `<span class="team-initials ${leftIsFlamengo ? 'flamengo-initials' : 'opponent-initials'}">${leftInitials}</span> <span class="score-number">${leftScore}</span> <span class="score-separator">x</span> <span class="score-number">${rightScore}</span> <span class="team-initials ${rightIsFlamengo ? 'flamengo-initials' : 'opponent-initials'}">${rightInitials}</span>`;
    
    return {
        leftScore,
        rightScore,
        leftInitials,
        rightInitials,
        formatted
    };
}

function openBetModal(gameId) {
    if (!currentUser) {
        showAlert('Faça login para fazer palpites', 'warning', 'Login Necessário');
        return;
    }

    currentGameId = gameId;
    const game = games.find(g => g.id === gameId);
    
    // Verificar se o jogo está ao vivo ou finalizado
    if (game && (game.status === 'live' || game.status === 'finished')) {
        showAlert('Este jogo está ' + (game.status === 'live' ? 'ao vivo' : 'finalizado') + '. Não é possível fazer ou alterar palpites.', 'warning', 'Jogo Indisponível');
        return;
    }
    
    const champ = championships.find(c => c.id === game.championship);

    document.getElementById('bet-game-info').innerHTML = `
        <strong>Flamengo vs ${game.opponent}</strong><br>
        ${champ?.name || ''} - ${formatGameDateTime(game.date)}
    `;

    // Limitar gols
    const maxGoals = config.maxGoals || 20;
    document.getElementById('bet-flamengo').max = maxGoals;
    document.getElementById('bet-opponent').max = maxGoals;

    // Carregar palpite existente
    const existingBet = bets.find(b => b.gameId === gameId);
    if (existingBet) {
        document.getElementById('bet-flamengo').value = existingBet.flamengoScore;
        document.getElementById('bet-opponent').value = existingBet.opponentScore;
        renderScorers(existingBet.scorers || []);
    } else {
        document.getElementById('bet-flamengo').value = '';
        document.getElementById('bet-opponent').value = '';
        document.getElementById('scorers-list').innerHTML = '';
    }

    document.getElementById('bet-modal').style.display = 'block';
}

// Armazenar instâncias do Choices.js para poder destruir quando necessário
let choicesInstances = new Map();

function addScorerInput() {
    const container = document.getElementById('scorers-list');
    const scorerDiv = document.createElement('div');
    scorerDiv.className = 'scorer-item';
    scorerDiv.setAttribute('data-scorer-id', Date.now().toString());
    
    const select = document.createElement('select');
    select.className = 'player-select';
    select.innerHTML = '<option value="">Digite para buscar jogador...</option>' +
        players.map(p => `<option value="${p.id}">${p.number ? `${p.number} - ` : ''}${p.name}${p.abbreviation ? ` (${p.abbreviation})` : ''}</option>`).join('');
    
    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn btn-danger btn-small';
    removeBtn.textContent = 'Remover';
    removeBtn.onclick = () => {
        const scorerId = scorerDiv.getAttribute('data-scorer-id');
        if (choicesInstances.has(scorerId)) {
            choicesInstances.get(scorerId).destroy();
            choicesInstances.delete(scorerId);
        }
        scorerDiv.remove();
    };
    
    scorerDiv.appendChild(select);
    scorerDiv.appendChild(removeBtn);
    container.appendChild(scorerDiv);
    
    // Inicializar Choices.js após o elemento ser adicionado ao DOM
    setTimeout(() => {
        if (typeof Choices !== 'undefined') {
            const scorerId = scorerDiv.getAttribute('data-scorer-id');
            const choices = new Choices(select, {
                searchEnabled: true,
                searchChoices: true,
                searchFields: ['label', 'value'],
                placeholder: true,
                placeholderValue: 'Digite para buscar jogador...',
                searchPlaceholderValue: 'Buscar por nome, número ou abreviação...',
                itemSelectText: '',
                shouldSort: true,
                fuseOptions: {
                    threshold: 0.3,
                    keys: ['label']
                }
            });
            choicesInstances.set(scorerId, choices);
        }
    }, 100);
}

function renderScorers(scorers) {
    const container = document.getElementById('scorers-list');
    container.innerHTML = '';
    
    // Limpar instâncias antigas
    choicesInstances.forEach(choice => choice.destroy());
    choicesInstances.clear();
    
    scorers.forEach(scorerId => {
        const scorerDiv = document.createElement('div');
        scorerDiv.className = 'scorer-item';
        scorerDiv.setAttribute('data-scorer-id', Date.now().toString() + Math.random());
        
        const select = document.createElement('select');
        select.className = 'player-select';
        select.innerHTML = '<option value="">Digite para buscar jogador...</option>' +
            players.map(p => `<option value="${p.id}" ${p.id === scorerId ? 'selected' : ''}>${p.number ? `${p.number} - ` : ''}${p.name}${p.abbreviation ? ` (${p.abbreviation})` : ''}</option>`).join('');
        
        const removeBtn = document.createElement('button');
        removeBtn.className = 'btn btn-danger btn-small';
        removeBtn.textContent = 'Remover';
        removeBtn.onclick = () => {
            const scorerIdAttr = scorerDiv.getAttribute('data-scorer-id');
            if (choicesInstances.has(scorerIdAttr)) {
                choicesInstances.get(scorerIdAttr).destroy();
                choicesInstances.delete(scorerIdAttr);
            }
            scorerDiv.remove();
        };
        
        scorerDiv.appendChild(select);
        scorerDiv.appendChild(removeBtn);
        container.appendChild(scorerDiv);
        
        // Inicializar Choices.js após o elemento ser adicionado ao DOM
        setTimeout(() => {
            if (typeof Choices !== 'undefined') {
                const scorerIdAttr = scorerDiv.getAttribute('data-scorer-id');
                const choices = new Choices(select, {
                    searchEnabled: true,
                    searchChoices: true,
                    searchFields: ['label', 'value'],
                    placeholder: true,
                    placeholderValue: 'Digite para buscar jogador...',
                    searchPlaceholderValue: 'Buscar por nome, número ou abreviação...',
                    itemSelectText: '',
                    shouldSort: true,
                    fuseOptions: {
                        threshold: 0.3,
                        keys: ['label']
                    }
                });
                // Definir valor selecionado
                if (scorerId) {
                    choices.setChoiceByValue(scorerId);
                }
                choicesInstances.set(scorerIdAttr, choices);
            }
        }, 100);
    });
}

async function submitBet() {
    // Validação extra: verificar status atual do jogo antes de salvar
    // Isso previne que usuários salvem edições após o jogo mudar de status
    // mesmo que o browser não tenha sido atualizado
    if (!currentGameId) {
        showAlert('Erro: ID do jogo não encontrado', 'error', 'Erro');
        return;
    }

    let currentGame = games.find(g => g.id === currentGameId);
    
    // Se estiver online, buscar status atualizado do Firestore
    if (db && currentGame) {
        try {
            const { doc, getDoc } = window.firebaseFunctions;
            const gameDoc = await getDoc(doc(db, 'games', currentGameId));
            if (gameDoc.exists()) {
                const gameData = gameDoc.data();
                currentGame = { ...currentGame, status: gameData.status };
                
                // Atualizar na lista local também
                const gameIndex = games.findIndex(g => g.id === currentGameId);
                if (gameIndex >= 0) {
                    games[gameIndex].status = gameData.status;
                }
            }
        } catch (error) {
            console.error('Erro ao verificar status do jogo:', error);
            // Continuar com o jogo da lista local em caso de erro
        }
    }

    // Verificar se o jogo está ao vivo ou finalizado
    if (currentGame && (currentGame.status === 'live' || currentGame.status === 'finished')) {
        showAlert(
            `Este jogo está ${currentGame.status === 'live' ? 'ao vivo' : 'finalizado'}. Não é possível fazer ou alterar palpites.`,
            'error',
            'Jogo Indisponível'
        );
        // Fechar modal se estiver aberto
        const betModal = document.getElementById('bet-modal');
        if (betModal) {
            betModal.style.display = 'none';
        }
        // Atualizar visualização dos jogos
        renderGames();
        return;
    }

    const flamengoScore = parseInt(document.getElementById('bet-flamengo').value);
    const opponentScore = parseInt(document.getElementById('bet-opponent').value);

    if (isNaN(flamengoScore) || isNaN(opponentScore)) {
        showAlert('Preencha os placares corretamente', 'error', 'Erro de Validação');
        return;
    }

    // Validar que os placares são números válidos e não negativos
    if (flamengoScore < 0 || opponentScore < 0) {
        showAlert('Os placares não podem ser negativos', 'error', 'Erro de Validação');
        return;
    }

    // Validar máximo de gols por time
    const maxGoals = config.maxGoals || 20;
    if (flamengoScore > maxGoals || opponentScore > maxGoals) {
        showAlert(
            `O número de gols de um dos times não pode ultrapassar <strong>${maxGoals} gols</strong>.<br><br>Você inseriu: Flamengo ${flamengoScore} x ${opponentScore} Adversário.<br>Por favor, ajuste os placares.`,
            'error',
            'Limite de Gols Excedido'
        );
        return;
    }

    // Coletar marcadores (compatível com Choices.js)
    const scorerSelects = document.querySelectorAll('#scorers-list select');
    const scorers = Array.from(scorerSelects)
        .map(select => {
            // Se Choices.js está sendo usado, pegar o valor do Choices
            const choicesInstance = Array.from(choicesInstances.values()).find(c => c.passedElement.element === select);
            if (choicesInstance) {
                return choicesInstance.getValue(true); // true = retorna apenas valores
            }
            return select.value;
        })
        .filter(id => id);

    // Validar número de marcadores - NÃO PODE ultrapassar número de gols do Flamengo
    if (scorers.length > flamengoScore) {
        showAlert(
            `Você selecionou <strong>${scorers.length} marcador(es)</strong>, mas o Flamengo tem apenas <strong>${flamengoScore} gol(s)</strong> no seu palpite.<br><br>Por favor, ajuste o número de marcadores ou o placar do Flamengo.`,
            'error',
            'Número de Marcadores Inválido'
        );
        return;
    }
    
    // Validação adicional: se o Flamengo tem 0 gols, não pode ter marcadores
    if (flamengoScore === 0 && scorers.length > 0) {
        showAlert(
            'Se o Flamengo não marcou gols (0), não é possível adicionar marcadores.',
            'error',
            'Validação de Marcadores'
        );
        return;
    }

    const betData = {
        userId: currentUser.id,
        gameId: currentGameId,
        flamengoScore: flamengoScore,
        opponentScore: opponentScore,
        scorers: scorers,
        timestamp: new Date()
    };

    if (db) {
        try {
            const { setDoc, doc, Timestamp } = window.firebaseFunctions;
            const betId = `${currentUser.id}_${currentGameId}`;
            
            await setDoc(doc(db, 'bets', betId), {
                ...betData,
                timestamp: Timestamp.now()
            });

            // Atualizar lista local de palpites
            const existingIndex = bets.findIndex(b => b.gameId === currentGameId);
            if (existingIndex >= 0) {
                bets[existingIndex] = { ...betData, id: betId };
            } else {
                bets.push({ ...betData, id: betId });
            }

            showAlert('Palpite salvo com sucesso!', 'success', 'Sucesso');
            document.getElementById('bet-modal').style.display = 'none';
            
            // Atualizar visualização dos jogos para mostrar o palpite
            renderGames();
        } catch (error) {
            console.error('Erro ao salvar palpite:', error);
            showAlert('Erro ao salvar palpite. Tente novamente.', 'error', 'Erro');
        }
    } else {
        // Modo offline
        const existingIndex = bets.findIndex(b => b.gameId === currentGameId);
        if (existingIndex >= 0) {
            bets[existingIndex] = betData;
        } else {
            bets.push(betData);
        }
        showAlert('Palpite salvo!', 'success', 'Sucesso');
        document.getElementById('bet-modal').style.display = 'none';
        
        // Atualizar visualização dos jogos para mostrar o palpite
        renderGames();
    }
}

async function loadUserBets() {
    if (!currentUser || !db) return;

    try {
        const { collection, getDocs, query, where } = window.firebaseFunctions;
        const betsRef = collection(db, 'bets');
        const q = query(betsRef, where('userId', '==', currentUser.id));
        const snapshot = await getDocs(q);
        
        bets = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
    } catch (error) {
        console.error('Erro ao carregar palpites:', error);
    }
}

// Função helper para criar tooltip de marcador
function createScorerTooltip(playerId, abbreviation) {
    const player = players.find(p => p.id === playerId);
    if (!player) return abbreviation;
    
    const playerName = player.name || 'Desconhecido';
    const playerNumber = player.number ? `#${player.number}` : '';
    const tooltipText = playerNumber ? `${playerName} ${playerNumber}` : playerName;
    
    return `
        <span class="scorer-with-tooltip">
            <span class="scorer-abbreviation">${abbreviation}</span>
            <span class="scorer-tooltip-icon" data-tooltip="${tooltipText}">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="6" cy="6" r="5" stroke="#000000" stroke-width="1.5" fill="white"/>
                    <text x="6" y="7.5" font-size="6" font-weight="bold" text-anchor="middle" fill="#000000" font-family="Arial, sans-serif">i</text>
                </svg>
            </span>
            <span class="scorer-tooltip-text">${tooltipText}</span>
        </span>
    `;
}

// Função helper para formatar marcadores com tooltips
function formatScorersWithTooltips(scorerIds) {
    if (!scorerIds || scorerIds.length === 0) return 'Nenhum marcador';
    
    return scorerIds.map(sId => {
        const player = players.find(p => p.id === sId);
        if (!player) return '?';
        
        const abbreviation = player.abbreviation || player.name || '?';
        return createScorerTooltip(sId, abbreviation);
    }).join(', ');
}

function renderBets() {
    const container = document.getElementById('bets-list');
    renderMyBetsSummary();
    
    if (bets.length === 0) {
        container.innerHTML = '<p>Você ainda não fez nenhum palpite.</p>';
        return;
    }

    // Ordenar palpites por data do jogo (mais recentes primeiro - decrescente)
    const sortedBets = [...bets].sort((a, b) => {
        const gameA = games.find(g => g.id === a.gameId);
        const gameB = games.find(g => g.id === b.gameId);
        if (!gameA || !gameB) return 0;
        const dateA = gameA.date?.toDate ? gameA.date.toDate() : new Date(gameA.date);
        const dateB = gameB.date?.toDate ? gameB.date.toDate() : new Date(gameB.date);
        return dateB - dateA; // Mais recentes primeiro (decrescente)
    });

    container.innerHTML = sortedBets.map((bet, index) => {
        const game = games.find(g => g.id === bet.gameId);
        if (!game) return '';

        const champ = championships.find(c => c.id === game.championship);
        const result = game.status === 'finished' && game.flamengoScore !== null
            ? calculatePoints(bet, game)
            : null;

        // Primeiro jogo (index 0) expandido por padrão
        const isExpanded = index === 0;
        const accordionId = `bet-accordion-${bet.id}`;
        const contentId = `bet-content-${bet.id}`;

        // Formatar marcadores do palpite com tooltips
        const betScorersHtml = bet.scorers && bet.scorers.length > 0
            ? formatScorersWithTooltips(bet.scorers)
            : '<span style="color: #999;">Nenhum marcador selecionado</span>';

        // Formatar marcadores reais do jogo com tooltips
        const gameScorersHtml = game.scorers && game.scorers.length > 0
            ? formatScorersWithTooltips(game.scorers)
            : '<span style="color: #999;">Nenhum marcador registrado</span>';

        // Renderizar breakdown de pontos se o jogo estiver finalizado
        let pointsBreakdownHtml = '';
        if (result && game.status === 'finished' && game.flamengoScore !== null) {
            const details = result.breakdownDetails;
            
            pointsBreakdownHtml = `
                <div class="bet-points-section">
                    <div class="bet-points-header">
                        <h4>Pontos Conquistados</h4>
                        <div class="bet-points-total ${result.points > 0 ? 'points-positive' : 'points-zero'}">
                            Total: <strong>${result.points.toFixed(1)}</strong>
                        </div>
                    </div>
                    <div class="bet-points-breakdown">
                        <div class="breakdown-item ${details.exactScore > 0 ? 'has-points' : 'no-points'}">
                            <span class="breakdown-label">Placar Exato:</span>
                            <span class="breakdown-value">${details.exactScore.toFixed(1)}</span>
                        </div>
                        <div class="breakdown-item ${details.resultPlusGoals > 0 ? 'has-points' : 'no-points'}">
                            <span class="breakdown-label">Resultado + Gols:</span>
                            <span class="breakdown-value">${(details.resultPlusGoals || 0).toFixed(1)}</span>
                        </div>
                        <div class="breakdown-item ${details.correctResult > 0 ? 'has-points' : 'no-points'}">
                            <span class="breakdown-label">Resultado:</span>
                            <span class="breakdown-value">${details.correctResult.toFixed(1)}</span>
                        </div>
                        <div class="breakdown-item ${details.correctGoals > 0 ? 'has-points' : 'no-points'}">
                            <span class="breakdown-label">Gols de um Time:</span>
                            <span class="breakdown-value">${details.correctGoals.toFixed(1)}</span>
                        </div>
                        <div class="breakdown-item ${details.correctScorers > 0 ? 'has-points' : 'no-points'}">
                            <span class="breakdown-label">Marcadores:</span>
                            <span class="breakdown-value">${details.correctScorers.toFixed(1)}</span>
                        </div>
                    </div>
                </div>
            `;
        }

        const statusBadge = game.status === 'finished' 
            ? '<span class="game-status-badge status-finished">Finalizado</span>'
            : game.status === 'live'
            ? '<span class="game-status-badge status-live">Ao vivo</span>'
            : '<span class="game-status-badge status-upcoming">Próximo</span>';

        return `
            <div class="bet-accordion" id="${accordionId}">
                <div class="bet-accordion-header ${isExpanded ? 'expanded' : ''}" onclick="toggleBetAccordion('${bet.id}')">
                    <div class="bet-accordion-header-content">
                        <div>
                            <strong>Flamengo vs ${game.opponent}</strong><br>
                            <small>${champ?.name || ''} - ${formatGameDateTime(game.date)}</small>
                        </div>
                        ${statusBadge}
                    </div>
                    <div class="bet-accordion-arrow ${isExpanded ? 'expanded' : ''}">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="6 9 12 15 18 9"></polyline>
                        </svg>
                    </div>
                </div>
                <div class="bet-accordion-content ${isExpanded ? 'expanded' : ''}" id="${contentId}">
                    <div class="bet-details-section">
                        <div class="bet-detail-row">
                            <span class="bet-detail-label">Seu palpite:</span>
                            <span class="bet-detail-value">${formatScoreByHomeAway(game, bet).formatted}</span>
                        </div>
                        ${bet.scorers && bet.scorers.length > 0 ? `
                            <div class="bet-detail-row">
                                <span class="bet-detail-label">Marcadores do palpite:</span>
                                <span class="bet-detail-value">${betScorersHtml}</span>
                            </div>
                        ` : ''}
                        ${game.status === 'finished' && game.flamengoScore !== null ? `
                            <div class="bet-detail-row">
                                <span class="bet-detail-label">Placar real:</span>
                                <span class="bet-detail-value">${formatScoreByHomeAway(game).formatted}</span>
                            </div>
                            ${game.scorers && game.scorers.length > 0 ? `
                                <div class="bet-detail-row">
                                    <span class="bet-detail-label">Marcadores reais:</span>
                                    <span class="bet-detail-value">${gameScorersHtml}</span>
                                </div>
                            ` : ''}
                        ` : ''}
                    </div>
                    ${pointsBreakdownHtml}
                </div>
            </div>
        `;
    }).join('');
    
    // Adicionar event listeners para tooltips após renderizar
    setTimeout(() => {
        setupScorerTooltips();
    }, 100);
}

// Função para toggle do acordeão
function toggleBetAccordion(betId) {
    const accordion = document.getElementById(`bet-accordion-${betId}`);
    const content = document.getElementById(`bet-content-${betId}`);
    const header = accordion.querySelector('.bet-accordion-header');
    const arrow = accordion.querySelector('.bet-accordion-arrow');
    
    const isExpanded = content.classList.contains('expanded');
    
    if (isExpanded) {
        content.classList.remove('expanded');
        header.classList.remove('expanded');
        arrow.classList.remove('expanded');
    } else {
        content.classList.add('expanded');
        header.classList.add('expanded');
        arrow.classList.add('expanded');
    }
}

// Função para configurar tooltips de marcadores
function setupScorerTooltips() {
    const tooltipIcons = document.querySelectorAll('.scorer-tooltip-icon');
    
    tooltipIcons.forEach(icon => {
        const tooltip = icon.nextElementSibling;
        
        // Para mobile: toggle no click
        icon.addEventListener('click', (e) => {
            e.stopPropagation();
            const isActive = tooltip.classList.contains('active');
            
            // Fechar todos os outros tooltips
            document.querySelectorAll('.scorer-tooltip-text').forEach(t => {
                if (t !== tooltip) t.classList.remove('active');
            });
            
            tooltip.classList.toggle('active', !isActive);
        });
        
        // Para desktop: hover
        icon.addEventListener('mouseenter', () => {
            tooltip.classList.add('active');
        });
        
        icon.addEventListener('mouseleave', () => {
            tooltip.classList.remove('active');
        });
    });
    
    // Fechar tooltips ao clicar fora
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.scorer-with-tooltip')) {
            document.querySelectorAll('.scorer-tooltip-text').forEach(t => {
                t.classList.remove('active');
            });
        }
    });
}

// ============================================================
// CORREÇÃO DE PONTUAÇÃO DE MARCADORES + AUDITORIA
// ------------------------------------------------------------
// Bug antigo: se o palpite repetia um marcador (ex.: "PE, PE") e o jogador
// marcou só 1 gol, os dois palpites pontuavam. Regra correta: cada marcador
// conta no máximo o número de gols que ele fez no jogo.
//
// Os jogos até a data de corte abaixo mantêm a pontuação ORIGINAL (com o bug)
// nas colunas de campeonato. A diferença aparece na coluna/tabela "Auditoria"
// (valores negativos) e é somada ao Total. Jogos depois do corte usam a regra
// correta direto. Nada é reescrito no Firebase.
// ============================================================
// Fim do dia 29/11/2026 (horário de Brasília, UTC-3)
const SCORER_FIX_LEGACY_CUTOFF = new Date('2026-11-30T02:59:59.999Z');

function getGameDateObj(game) {
    return game.date?.toDate ? game.date.toDate() : new Date(game.date);
}

// Jogo que ainda usa a pontuação original (com o bug) nas colunas de campeonato
function isLegacyScoringGame(game) {
    const d = getGameDateObj(game);
    return !isNaN(d) && d <= SCORER_FIX_LEGACY_CUTOFF;
}

function countById(ids) {
    const counts = {};
    (ids || []).forEach(id => { counts[id] = (counts[id] || 0) + 1; });
    return counts;
}

// Marcadores corretos conforme a regra ANTIGA (com bug): cada item do palpite
// conta se o jogador marcou ao menos uma vez.
function countCorrectScorersLegacy(betScorers, gameScorers) {
    return (betScorers || []).filter(sId => (gameScorers || []).includes(sId)).length;
}

// Marcadores corretos conforme a regra CORRETA: cada jogador conta no máximo
// o número de vezes que marcou no jogo.
function countCorrectScorersFixed(betScorers, gameScorers) {
    const betCounts = countById(betScorers);
    const gameCounts = countById(gameScorers);
    return Object.keys(betCounts).reduce((sum, id) => {
        return sum + Math.min(betCounts[id], gameCounts[id] || 0);
    }, 0);
}

// Detalhe dos marcadores contados a mais pela regra antiga:
// [{ playerId, betCount, gameCount, extra }]
function getExcessScorers(bet, game) {
    const betCounts = countById(bet.scorers);
    const gameCounts = countById(game.scorers);
    const excess = [];
    Object.keys(betCounts).forEach(id => {
        const gameCount = gameCounts[id] || 0;
        if (gameCount === 0) return; // não marcou: nunca pontuou
        const extra = betCounts[id] - Math.min(betCounts[id], gameCount);
        if (extra > 0) {
            excess.push({ playerId: id, betCount: betCounts[id], gameCount, extra });
        }
    });
    return excess;
}

// Pontuação com a regra corrigida
function calculatePointsFixed(bet, game) {
    return calculatePointsCore(bet, game, false);
}

// Pontuação com a regra original (com o bug dos marcadores repetidos)
function calculatePointsLegacy(bet, game) {
    return calculatePointsCore(bet, game, true);
}

// Pontuação "como foi concedida": original para jogos até a data de corte,
// corrigida para os jogos seguintes.
function calculatePoints(bet, game) {
    return isLegacyScoringGame(game)
        ? calculatePointsLegacy(bet, game)
        : calculatePointsFixed(bet, game);
}

// Correção (valor <= 0) a ser aplicada sobre os pontos concedidos
// de um palpite. Zero para jogos que já usam a regra correta.
function getAuditDelta(bet, game) {
    if (!isLegacyScoringGame(game)) return 0;
    const fixed = calculatePointsFixed(bet, game).points;
    const legacy = calculatePointsLegacy(bet, game).points;
    const delta = Math.round((fixed - legacy) * 100) / 100;
    return delta < 0 ? delta : 0;
}

function calculatePointsCore(bet, game, legacyScorers) {
    const champId = game.championship;
    const phase = game.phase || 'regular'; // Fallback para regular
    const weights = config.weights;
    
    // Obter peso específico do campeonato e fase
    // Se não existir, usar fallback: primeiro tenta o campeonato com fase regular, depois usa 1
    let totalMultiplier = 1;
    if (config.championshipPhaseWeights && config.championshipPhaseWeights[champId]) {
        const champPhases = config.championshipPhaseWeights[champId];
        totalMultiplier = champPhases[phase] || champPhases.regular || 1;
    } else if (config.championshipWeights && config.championshipWeights[champId]) {
        // Migração: se ainda tiver a estrutura antiga, calcular baseado no peso antigo
        const oldChampWeight = config.championshipWeights[champId];
        const oldPhaseWeight = (config.phaseWeights && config.phaseWeights[phase]) || 1;
        totalMultiplier = oldChampWeight * oldPhaseWeight;
    }

    let points = 0;
    const breakdown = [];
    const breakdownDetails = {
        exactScore: 0,
        resultPlusGoals: 0,
        correctResult: 0,
        correctGoals: 0,
        correctScorers: 0
    };
    let hasScoredMainCriteria = false; // Flag para indicar se já pontuou por um dos critérios principais

    // 1. Cravar resultado (placar exato) - PRIORIDADE MÁXIMA
    // Se acertou o placar exato, NÃO pode pontuar por resultado ou gols de um time
    if (bet.flamengoScore === game.flamengoScore && bet.opponentScore === game.opponentScore) {
        const exactScorePoints = weights.exactScore * totalMultiplier;
        points += exactScorePoints;
        breakdownDetails.exactScore = exactScorePoints;
        breakdown.push('Placar exato');
        hasScoredMainCriteria = true; // Já pontuou, não pode pontuar pelos outros critérios
    }

    const betResult = bet.flamengoScore > bet.opponentScore ? 'win' : 
                     bet.flamengoScore < bet.opponentScore ? 'loss' : 'draw';
    const gameResult = game.flamengoScore > game.opponentScore ? 'win' : 
                      game.flamengoScore < game.opponentScore ? 'loss' : 'draw';
    const correctFlamengoGoals = bet.flamengoScore === game.flamengoScore;
    const correctOpponentGoals = bet.opponentScore === game.opponentScore;

    // 2. Resultado + gols de um time (acertar vitória/empate/derrota E acertar pelo menos um número de gols)
    // Só pontua se NÃO acertou placar exato
    if (!hasScoredMainCriteria && betResult === gameResult && (correctFlamengoGoals || correctOpponentGoals)) {
        const resultPlusGoalsPoints = (weights.resultPlusGoals ?? 20) * totalMultiplier;
        points += resultPlusGoalsPoints;
        breakdownDetails.resultPlusGoals = resultPlusGoalsPoints;
        breakdown.push('Resultado + gols de um time');
        hasScoredMainCriteria = true;
    }

    // 3. Acertar resultado (vitória/empate/derrota) - só resultado, sem gols
    // Só pontua se NÃO acertou placar exato e NÃO acertou resultado+gols
    if (!hasScoredMainCriteria && betResult === gameResult) {
        const resultPoints = weights.correctResult * totalMultiplier;
        points += resultPoints;
        breakdownDetails.correctResult = resultPoints;
        breakdown.push('Resultado');
        hasScoredMainCriteria = true; // Já pontuou, não pode pontuar por gols de um time
    }

    // 4. Acertar número de gols de um dos times (sem acertar resultado)
    // Só pontua se NÃO acertou placar exato, NÃO resultado+gols e NÃO resultado
    if (!hasScoredMainCriteria) {
        let goalsPoints = 0;
        if (bet.flamengoScore === game.flamengoScore) {
            goalsPoints += weights.correctGoals * totalMultiplier;
        }
        if (bet.opponentScore === game.opponentScore) {
            goalsPoints += weights.correctGoals * totalMultiplier;
        }
        if (goalsPoints > 0) {
            points += goalsPoints;
            breakdownDetails.correctGoals = goalsPoints;
            breakdown.push('Gols de um time');
            hasScoredMainCriteria = true;
        }
    }

    // 5. Acertar marcadores - SEMPRE CUMULATIVO (pode somar com qualquer um dos 3 critérios acima)
    // Pontuação por marcadores é independente e sempre somada
    if (game.scorers && game.scorers.length > 0 && bet.scorers && bet.scorers.length > 0) {
        const correctScorers = legacyScorers
            ? countCorrectScorersLegacy(bet.scorers, game.scorers)
            : countCorrectScorersFixed(bet.scorers, game.scorers);
        if (correctScorers > 0) {
            const scorersPoints = correctScorers * weights.correctScorers * totalMultiplier;
            points += scorersPoints;
            breakdownDetails.correctScorers = scorersPoints;
            breakdown.push(`${correctScorers} marcador(es)`);
        }
    }

    return {
        points: points,
        breakdown: breakdown.join(', ') || 'Nenhum ponto',
        breakdownDetails: breakdownDetails
    };
}

async function calculateRanking() {
    // Calcular pontos de todos os usuários
    const userPoints = {};

    users.forEach(user => {
        userPoints[user.id] = {
            user: user,
            championships: {},
            total: 0,
            audit: 0,
            cravudinhas: 0
        };
    });

    // Buscar todos os palpites se estiver online
    let allBets = bets;
    if (db && games.some(g => g.status === 'finished')) {
        try {
            const { collection, getDocs } = window.firebaseFunctions;
            const snapshot = await getDocs(collection(db, 'bets'));
            allBets = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
        } catch (error) {
            console.error('Erro ao carregar palpites:', error);
        }
    }

    // Processar todos os jogos finalizados
    games.filter(g => g.status === 'finished').forEach(game => {
        // Buscar todos os palpites deste jogo
        const gameBets = allBets.filter(b => b.gameId === game.id);

        gameBets.forEach(bet => {
            if (!userPoints[bet.userId]) return;

            const result = calculatePoints(bet, game);
            const champ = championships.find(c => c.id === game.championship);
            const champId = champ?.id || 'other';

            if (!userPoints[bet.userId].championships[champId]) {
                userPoints[bet.userId].championships[champId] = 0;
            }

            userPoints[bet.userId].championships[champId] += result.points;
            userPoints[bet.userId].total += result.points;

            // Contar cravudinhas (placar exato) - verificação direta e precisa
            // Verificar se o placar do palpite é EXATAMENTE igual ao placar do jogo
            if (bet.flamengoScore === game.flamengoScore && 
                bet.opponentScore === game.opponentScore &&
                game.flamengoScore !== null && 
                game.opponentScore !== null) {
                userPoints[bet.userId].cravudinhas++;
            }
        });
    });

    // Auditoria: correções (negativas) dos jogos que usaram a regra antiga de marcadores
    const audit = computeScorerAudit(allBets);
    Object.keys(audit.totals).forEach(userId => {
        if (!userPoints[userId]) return;
        userPoints[userId].audit = audit.totals[userId];
        userPoints[userId].total += audit.totals[userId];
    });

    // Converter para array e ordenar
    const ranking = Object.values(userPoints)
        .sort((a, b) => b.total - a.total);

    // Atualizar headers antes de renderizar
    const allChampIds = new Set();
    games.forEach(game => {
        if (game.championship) {
            allChampIds.add(game.championship);
        }
    });
    
    const allChampionships = [...championships];
    allChampIds.forEach(champId => {
        if (!championships.find(c => c.id === champId)) {
            allChampionships.push({
                id: champId,
                name: champId.split('_').map(word => 
                    word.charAt(0).toUpperCase() + word.slice(1)
                ).join(' ')
            });
        }
    });
    
    updateRankingTableHeaders(allChampionships);
    lastRanking = ranking;
    renderRanking(ranking);
    renderPodium(ranking);
    renderAuditWidget(audit, ranking);
    renderMyBetsSummary();
}

// Varre todos os jogos finalizados (regra antiga) e calcula, por jogo e por
// participante, quantos pontos precisam ser descontados por marcadores repetidos.
// Retorna { games: [{ game, entries: { userId: { delta, excess } } }], totals: { userId: soma } }
function computeScorerAudit(allBets) {
    const result = { games: [], totals: {} };

    const legacyGames = games
        .filter(g => g.status === 'finished' && isLegacyScoringGame(g))
        .sort((a, b) => getGameDateObj(a) - getGameDateObj(b));

    legacyGames.forEach(game => {
        const entries = {};
        allBets.filter(b => b.gameId === game.id).forEach(bet => {
            const delta = getAuditDelta(bet, game);
            if (delta >= 0) return;
            entries[bet.userId] = { delta, excess: getExcessScorers(bet, game) };
            result.totals[bet.userId] = Math.round(((result.totals[bet.userId] || 0) + delta) * 100) / 100;
        });
        if (Object.keys(entries).length > 0) {
            result.games.push({ game, entries });
        }
    });

    return result;
}

function formatAuditPoints(value) {
    return value === 0 ? '–' : value.toFixed(2);
}

function getScorerLabel(playerId) {
    const player = players.find(p => p.id === playerId);
    return player ? (player.abbreviation || player.name) : '?';
}

// Renderiza o widget de auditoria na home (abaixo da classificação)
function renderAuditWidget(audit, ranking) {
    const container = document.getElementById('audit-section-body');
    if (!container) return;

    if (audit.games.length === 0) {
        container.innerHTML = '<p class="audit-empty">Nenhuma correção necessária até o momento.</p>';
        return;
    }

    const headerCells = audit.games.map(({ game }) => {
        const d = getGameDateObj(game);
        const dateStr = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
        const opponent = game.opponent || 'Adversário';
        const champ = championships.find(c => c.id === game.championship);
        const fullDate = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const headerTip = `Flamengo x ${opponent}\n${champ?.name ? champ.name + ' · ' : ''}${fullDate}`;
        return `<th class="audit-game-th has-tip" tabindex="0" data-tip="${headerTip.replace(/"/g, '&quot;')}"><span class="audit-game-opp">${opponent}</span><span class="audit-game-date">${dateStr}</span></th>`;
    }).join('');

    const rows = ranking.map(item => {
        const userId = item.user.id;
        const cells = audit.games.map(({ game, entries }) => {
            const entry = entries[userId];
            if (!entry) return '<td class="audit-cell audit-zero">–</td>';
            const lines = entry.excess.map(ex => {
                const name = getScorerLabel(ex.playerId);
                return `${name}: palpitou ${ex.betCount}x, marcou ${ex.gameCount}x (${ex.extra} a mais)`;
            });
            const tip = `${item.user.name} · vs ${game.opponent || 'Adversário'}\n${lines.join('\n')}\nCorreção: ${entry.delta.toFixed(2)} pts`;
            return `<td class="audit-cell audit-negative has-tip" tabindex="0" data-tip="${tip.replace(/"/g, '&quot;')}">${entry.delta.toFixed(2)}</td>`;
        }).join('');
        const total = audit.totals[userId] || 0;
        return `
            <tr>
                <td class="audit-name-cell">${item.user.name}</td>
                ${cells}
                <td class="audit-total-cell ${total < 0 ? 'audit-negative' : 'audit-zero'}">${formatAuditPoints(total)}</td>
            </tr>
        `;
    }).join('');

    container.innerHTML = `
        <div class="audit-table-scroll">
            <table class="audit-table">
                <thead>
                    <tr>
                        <th class="audit-name-th">Participante</th>
                        ${headerCells}
                        <th class="audit-total-th">Total</th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
        </div>
    `;

    setupAuditTooltips(container);
}

// Tooltip flutuante (fica fora do container com scroll para não ser cortado)
function setupAuditTooltips(container) {
    let tip = document.getElementById('audit-tooltip');
    if (!tip) {
        tip = document.createElement('div');
        tip.id = 'audit-tooltip';
        tip.className = 'audit-tooltip';
        document.body.appendChild(tip);

        // Fechar ao tocar fora (mobile) ou rolar
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.audit-table .has-tip')) tip.classList.remove('visible');
        });
        window.addEventListener('scroll', () => tip.classList.remove('visible'), true);
    }

    const show = (cell) => {
        tip.textContent = cell.dataset.tip;
        tip.classList.add('visible');
        const rect = cell.getBoundingClientRect();
        const tipRect = tip.getBoundingClientRect();
        let left = rect.left + rect.width / 2 - tipRect.width / 2;
        left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8));
        let top = rect.top - tipRect.height - 8;
        if (top < 8) top = rect.bottom + 8;
        tip.style.left = `${left}px`;
        tip.style.top = `${top}px`;
    };

    container.querySelectorAll('.has-tip').forEach(cell => {
        cell.addEventListener('mouseenter', () => show(cell));
        cell.addEventListener('mouseleave', () => tip.classList.remove('visible'));
        cell.addEventListener('focus', () => show(cell));
        cell.addEventListener('blur', () => tip.classList.remove('visible'));
        cell.addEventListener('click', (e) => {
            e.stopPropagation();
            show(cell);
        });
    });
}

function renderRanking(ranking) {
    const tbody = document.getElementById('ranking-tbody');

    // Coletar todos os campeonatos que têm jogos (não só os da lista de championships)
    const allChampIds = new Set();
    games.forEach(game => {
        if (game.championship) {
            allChampIds.add(game.championship);
        }
    });
    
    // Combinar campeonatos da lista com campeonatos dos jogos
    const allChampionships = [...championships];
    allChampIds.forEach(champId => {
        if (!championships.find(c => c.id === champId)) {
            // Adicionar campeonato que não está na lista mas tem jogos
            allChampionships.push({
                id: champId,
                name: champId.split('_').map(word => 
                    word.charAt(0).toUpperCase() + word.slice(1)
                ).join(' ')
            });
        }
    });

    tbody.innerHTML = ranking.map((item, index) => {
        const champScores = allChampionships.map(champ => {
            const score = item.championships[champ.id] || 0;
            return `<td class="score-cell ${getScoreClass(score, ranking, champ.id)}" style="--heat:${getScoreHeat(score, ranking, champ.id)}">${score.toFixed(2)}</td>`;
        }).join('');

        return `
            <tr class="ranking-row-clickable" onclick="openParticipantCharts('${item.user.id}')" title="Clique para ver análise completa">
                <td class="rank-cell">${index + 1}º</td>
                <td class="player-name-cell">${item.user.name}</td>
                <td class="trophy-cell">${item.cravudinhas > 0 ? `<span class="trophy-count">🏆 ${item.cravudinhas}</span>` : ''}</td>
                ${champScores}
                <td class="audit-col-cell ${item.audit < 0 ? 'audit-negative' : 'audit-zero'}" title="${item.audit < 0 ? 'Correção por marcadores repetidos (ver tabela de auditoria abaixo)' : 'Sem correções'}">${formatAuditPoints(item.audit || 0)}</td>
                <td class="score-cell ${getScoreClass(item.total, ranking, 'total')}" style="--heat:${getScoreHeat(item.total, ranking, 'total')}">${item.total.toFixed(2)}</td>
            </tr>
        `;
    }).join('');
    
    // Inicializar filtros de campeonato
    initializeChampionshipFilters();
    
    // Configurar event listeners dos filtros
    setupEvolutionChartFilters();
    
    // Renderizar gráfico de evolução após renderizar a tabela
    setTimeout(() => {
        if (evolutionChartData) {
            evolutionChartData.ranking = ranking;
        }
        renderEvolutionChart(ranking);
    }, 100);
}

function updateRankingTableHeaders(allChampionships) {
    // Atualizar o thead da tabela com todos os campeonatos
    const theadRow = document.querySelector('#ranking-table thead tr');
    if (!theadRow) return;

    // Manter as primeiras 3 colunas (#, Participante, 🏆)
    const firstHeaders = `
        <th>#</th>
        <th>Participante</th>
        <th id="cravudinhas-header">🏆</th>
    `;

    // Criar headers para cada campeonato
    const champHeaders = allChampionships.map(champ => {
        const headerId = `${champ.id}-header`;
        return `<th id="${headerId}">${champ.name}</th>`;
    }).join('');

    // Header da Auditoria (correções de pontos) e do Total
    const auditHeader = '<th id="audit-header" title="Correção de pontos por marcadores repetidos">Auditoria</th>';
    const totalHeader = '<th id="total-header">Total</th>';

    theadRow.innerHTML = firstHeaders + champHeaders + auditHeader + totalHeader;
}

// Intensidade (0 a 1) do valor dentro da coluna: alimenta o heatmap contínuo (--heat no CSS)
function getScoreHeat(score, ranking, champId) {
    if (ranking.length === 0) return 0.5;
    const scores = ranking.map(r =>
        champId === 'total' ? r.total : (r.championships[champId] || 0)
    );
    const max = Math.max(...scores);
    const min = Math.min(...scores);
    const range = max - min;
    if (range === 0) return 0; // todos iguais: sem destaque
    return Math.round(((score - min) / range) * 100) / 100;
}

function getScoreClass(score, ranking, champId) {
    if (ranking.length === 0) return '';
    
    const scores = ranking.map(r => 
        champId === 'total' ? r.total : (r.championships[champId] || 0)
    );
    const max = Math.max(...scores);
    const min = Math.min(...scores);
    const range = max - min;
    
    if (range === 0) return 'medium';
    
    const percentile = (score - min) / range;
    if (percentile >= 0.7) return 'high';
    if (percentile >= 0.3) return 'medium';
    return 'low';
}


// Variáveis para armazenar instâncias dos gráficos
let evolutionChartInstance = null;
let participantChartsInstances = {};
let allEvolutionBets = []; // Armazenar todos os bets para o gráfico
let evolutionChartData = null; // Armazenar dados processados
let evolutionMode = 'points'; // 'points' | 'position'
let evolutionVisibility = {}; // userId -> true/false (preferência do usuário nas linhas)
let lastRanking = []; // Último ranking calculado (usado no pódio, Meus Palpites e análise)

// Função para renderizar gráfico de evolução geral
async function renderEvolutionChart(ranking) {
    const canvas = document.getElementById('evolution-chart');
    const placeholder = document.getElementById('evolution-placeholder');
    
    if (!canvas) return;
    
    // Buscar todos os bets do Firestore se disponível
    if (db) {
        try {
            const { collection, getDocs } = window.firebaseFunctions;
            const snapshot = await getDocs(collection(db, 'bets'));
            allEvolutionBets = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
        } catch (error) {
            console.error('Erro ao carregar palpites para gráfico:', error);
            allEvolutionBets = bets; // Fallback para bets locais
        }
    } else {
        allEvolutionBets = bets;
    }
    
    // Verificar se há dados suficientes (pelo menos 2 jogos finalizados)
    let finishedGames = games.filter(g => g.status === 'finished').sort((a, b) => {
        const dateA = a.date?.toDate ? a.date.toDate() : new Date(a.date);
        const dateB = b.date?.toDate ? b.date.toDate() : new Date(b.date);
        return dateA - dateB;
    });
    
    if (finishedGames.length < 2) {
        canvas.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        return;
    }
    
    // Aplicar filtro de data
    const dateFilter = document.getElementById('evolution-date-filter')?.value || 'all';
    const now = new Date();
    if (dateFilter === 'month') {
        const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        finishedGames = finishedGames.filter(game => {
            const gameDate = game.date?.toDate ? game.date.toDate() : new Date(game.date);
            return gameDate >= oneMonthAgo;
        });
    } else if (dateFilter === 'week') {
        const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        finishedGames = finishedGames.filter(game => {
            const gameDate = game.date?.toDate ? game.date.toDate() : new Date(game.date);
            return gameDate >= oneWeekAgo;
        });
    }
    
    if (finishedGames.length < 2) {
        canvas.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        placeholder.innerHTML = '<p>📊 Não há dados suficientes no período selecionado</p>';
        return;
    }
    
    // Aplicar filtro por campeonato
    const selectedChampionships = getSelectedChampionships();
    if (selectedChampionships.length > 0) {
        finishedGames = finishedGames.filter(game => selectedChampionships.includes(game.championship));
    }
    
    if (finishedGames.length < 2) {
        canvas.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        placeholder.innerHTML = '<p>📊 Não há dados suficientes com os filtros selecionados</p>';
        return;
    }
    
    if (placeholder) placeholder.style.display = 'none';
    canvas.style.display = 'block';
    
    // Destruir gráfico anterior se existir
    if (evolutionChartInstance) {
        evolutionChartInstance.destroy();
    }
    
    // Preparar dados de evolução para TODOS os participantes
    const labels = [];
    const datasets = [];

    // 1) Pontos acumulados de cada participante, jogo a jogo
    const evolutions = ranking.map(item => {
        const series = [];
        let cumulativePoints = 0;
        finishedGames.forEach(game => {
            const gameBet = allEvolutionBets.find(b => b.gameId === game.id && b.userId === item.user.id);
            if (gameBet) {
                const result = calculatePoints(gameBet, game);
                cumulativePoints += result.points + getAuditDelta(gameBet, game);
            }
            series.push(Math.round(cumulativePoints * 100) / 100);
        });
        return series;
    });

    // 2) Posição (1 = líder) após cada jogo; empates dividem a mesma posição
    const positions = evolutions.map(series => series.map((pts, g) => {
        let better = 0;
        evolutions.forEach(other => { if (other[g] > pts) better++; });
        return better + 1;
    }));

    const isPositionMode = evolutionMode === 'position';
    const hexToRgba = (hex, alpha) => {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    };

    ranking.forEach((item, index) => {
        if (evolutions[index].length === 0) return;
        const userId = item.user.id;
        const isMe = !!(currentUser && currentUser.id === userId);
        const defaultVisible = index < 5 || isMe;
        const visible = evolutionVisibility[userId] !== undefined ? evolutionVisibility[userId] : defaultVisible;
        const borderColor = index === 0 ? '#c8102e' : (index === 1 ? '#111827' : getColorForIndex(index));

        datasets.push({
            label: item.user.name,
            userId: userId,
            data: isPositionMode ? positions[index] : evolutions[index],
            pointsData: evolutions[index],
            positionData: positions[index],
            borderColor: borderColor,
            backgroundColor: hexToRgba(borderColor, 0.1),
            borderWidth: isMe ? 4 : (index < 3 ? 3 : 2.5),
            tension: 0.35,
            cubicInterpolationMode: 'monotone', // evita "estourar" além do 1º/último lugar
            clip: false,
            fill: false,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: borderColor,
            pointHoverBorderColor: '#ffffff',
            pointHoverBorderWidth: 2,
            hidden: !visible
        });
    });

    // Criar labels com datas dos jogos e armazenar informações dos jogos
    const gameInfo = []; // Array para armazenar informações de cada jogo (adversário, data completa)
    finishedGames.forEach(game => {
        const gameDate = game.date?.toDate ? game.date.toDate() : new Date(game.date);
        labels.push(gameDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }));
        gameInfo.push({
            opponent: game.opponent || 'Adversário',
            date: gameDate.toLocaleDateString('pt-BR', { 
                day: '2-digit', 
                month: '2-digit', 
                year: 'numeric' 
            }),
            dateFull: gameDate
        });
    });
    
    if (labels.length === 0) {
        canvas.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        return;
    }

    // Eixo Y dinâmico (pontos) ou fixo invertido (posição)
    const yRange = getEvolutionYRange(datasets, ranking.length);

    // Armazenar dados para uso na legenda e filtros
    evolutionChartData = { labels, datasets, finishedGames, ranking, gameInfo, positions };

    // Renderizar legenda customizada
    renderEvolutionLegend(datasets);
    updateEvolutionControls();

    evolutionChartInstance = new Chart(canvas, {
        type: 'line',
        data: {
            labels: labels,
            datasets: datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 500 },
            layout: { padding: { top: 10, bottom: 4, right: 10 } },
            plugins: {
                legend: {
                    display: false // Usar legenda customizada
                },
                tooltip: {
                    mode: 'index',
                    intersect: false,
                    // Líder primeiro em qualquer modo
                    itemSort: (a, b) => isPositionMode ? a.parsed.y - b.parsed.y : b.parsed.y - a.parsed.y,
                    backgroundColor: 'rgba(17, 24, 39, 0.95)',
                    padding: 12,
                    cornerRadius: 12,
                    boxPadding: 4,
                    titleFont: { size: 13, weight: 'bold' },
                    bodyFont: { size: 12 },
                    callbacks: {
                        title: function(context) {
                            const dataIndex = context[0].dataIndex;
                            if (evolutionChartData && evolutionChartData.gameInfo && evolutionChartData.gameInfo[dataIndex]) {
                                const info = evolutionChartData.gameInfo[dataIndex];
                                return `${info.date} · vs ${info.opponent}`;
                            }
                            return context[0].label || '';
                        },
                        label: function(context) {
                            const ds = context.dataset;
                            const pts = ds.pointsData[context.dataIndex];
                            const pos = ds.positionData[context.dataIndex];
                            return `${pos}º ${ds.label} · ${pts.toFixed(1)} pts`;
                        },
                        labelColor: function(context) {
                            return {
                                borderColor: context.dataset.borderColor,
                                backgroundColor: context.dataset.borderColor,
                                borderRadius: 3
                            };
                        }
                    }
                }
            },
            scales: {
                y: {
                    reverse: isPositionMode,
                    min: yRange.min,
                    max: yRange.max,
                    grid: { color: 'rgba(0, 0, 0, 0.05)' },
                    border: { display: false },
                    ticks: {
                        font: { size: 11, weight: '600' },
                        color: '#6b7280',
                        stepSize: yRange.step,
                        callback: (value) => isPositionMode ? `${value}º` : Math.round(value)
                    }
                },
                x: {
                    grid: { display: false },
                    ticks: {
                        font: { size: 11, weight: '600' },
                        color: '#6b7280',
                        maxRotation: 0,
                        autoSkip: true,
                        maxTicksLimit: 8
                    }
                }
            },
            interaction: {
                mode: 'index',
                axis: 'x',
                intersect: false
            }
        }
    });
}

// Faixa do eixo Y conforme o modo (pontos ou posição) e as linhas visíveis
function getEvolutionYRange(datasets, totalParticipants) {
    if (evolutionMode === 'position') {
        return { min: 1, max: Math.max(totalParticipants, 2), step: 1 };
    }
    let minY = Infinity;
    let maxY = -Infinity;
    datasets.forEach(ds => {
        if (ds.hidden) return;
        ds.data.forEach(v => {
            if (v < minY) minY = v;
            if (v > maxY) maxY = v;
        });
    });
    if (!isFinite(minY)) { minY = 0; maxY = 10; }
    const pad = (maxY - minY) * 0.08 || 1;
    const span = (maxY + pad) - Math.max(0, minY - pad);
    const step = span > 400 ? 100 : span > 150 ? 50 : span > 60 ? 20 : span > 20 ? 5 : 2;
    // Mínimo e máximo múltiplos do passo (senão o Chart.js recalcula o passo e gera decimais)
    minY = Math.max(0, Math.floor((minY - pad) / step) * step);
    maxY = Math.ceil((maxY + pad) / step) * step;
    return { min: minY, max: maxY, step };
}

// Sincroniza o estado dos botões (modo e atalhos) com as variáveis
function updateEvolutionControls() {
    document.querySelectorAll('#evolution-mode-toggle button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === evolutionMode);
    });
    const meBtn = document.getElementById('evolution-quick-me');
    if (meBtn) meBtn.style.display = currentUser ? '' : 'none';
}

// Atalhos: Top 5, Só eu, Todos
function applyEvolutionQuick(kind) {
    if (!evolutionChartData || !evolutionChartData.ranking) return;
    evolutionChartData.ranking.forEach((item, index) => {
        const isMe = !!(currentUser && currentUser.id === item.user.id);
        if (kind === 'all') evolutionVisibility[item.user.id] = true;
        else if (kind === 'me') evolutionVisibility[item.user.id] = isMe;
        else evolutionVisibility[item.user.id] = index < 5 || isMe;
    });
    renderEvolutionChart(evolutionChartData.ranking);
}

// Função para renderizar legenda customizada com interatividade
function renderEvolutionLegend(datasets) {
    const legendContainer = document.getElementById('evolution-legend');
    if (!legendContainer || !evolutionChartData) return;
    
    legendContainer.innerHTML = datasets.map((dataset, index) => {
        const isVisible = !dataset.hidden;
        const color = dataset.borderColor;
        return `
            <div class="legend-item ${isVisible ? 'active' : 'inactive'}" 
                 data-index="${index}" 
                 style="border-color: ${color};">
                <span class="legend-color" style="background-color: ${color};"></span>
                <span class="legend-label">${dataset.label}</span>
            </div>
        `;
    }).join('');
    
    // Adicionar event listeners
    legendContainer.querySelectorAll('.legend-item').forEach(item => {
        item.addEventListener('click', () => {
            const index = parseInt(item.dataset.index);
            toggleDatasetVisibility(index);
        });
    });
}

// Função para mostrar/esconder dataset
function toggleDatasetVisibility(index) {
    if (!evolutionChartInstance || !evolutionChartData) return;
    
    const dataset = evolutionChartInstance.data.datasets[index];
    const meta = evolutionChartInstance.getDatasetMeta(index);
    
    // Toggle visibility (e lembrar a escolha para os próximos re-renders)
    dataset.hidden = !dataset.hidden;
    meta.hidden = dataset.hidden;
    if (dataset.userId) evolutionVisibility[dataset.userId] = !dataset.hidden;
    
    // Atualizar legenda
    const legendItem = document.querySelector(`#evolution-legend .legend-item[data-index="${index}"]`);
    if (legendItem) {
        legendItem.classList.toggle('active', !dataset.hidden);
        legendItem.classList.toggle('inactive', dataset.hidden);
    }
    
    // Recalcular eixo Y baseado nos dados visíveis (no modo posição o eixo é fixo)
    const yRange = getEvolutionYRange(evolutionChartInstance.data.datasets, evolutionChartData.ranking.length);
    evolutionChartInstance.options.scales.y.min = yRange.min;
    evolutionChartInstance.options.scales.y.max = yRange.max;
    evolutionChartInstance.options.scales.y.ticks.stepSize = yRange.step;
    
    evolutionChartInstance.update();
}

// Função para obter campeonatos selecionados
function getSelectedChampionships() {
    const checkboxes = document.querySelectorAll('#evolution-championship-filters input[type="checkbox"]:checked');
    return Array.from(checkboxes).map(cb => cb.value);
}

// Função para inicializar filtros de campeonato
function initializeChampionshipFilters() {
    const container = document.getElementById('evolution-championship-filters');
    if (!container) return;
    
    // Coletar todos os campeonatos únicos dos jogos finalizados
    const champIds = new Set();
    games.filter(g => g.status === 'finished').forEach(game => {
        if (game.championship) champIds.add(game.championship);
    });
    
    const allChampionships = [...championships];
    champIds.forEach(champId => {
        if (!championships.find(c => c.id === champId)) {
            allChampionships.push({
                id: champId,
                name: champId.split('_').map(word => 
                    word.charAt(0).toUpperCase() + word.slice(1)
                ).join(' ')
            });
        }
    });
    
    if (allChampionships.length === 0) {
        container.innerHTML = '<span style="color: #666; font-size: 0.9em;">Nenhum campeonato disponível</span>';
        return;
    }
    
    container.innerHTML = allChampionships.map(champ => `
        <label class="championship-checkbox-label">
            <input type="checkbox" value="${champ.id}" checked class="championship-checkbox">
            <span>${champ.name}</span>
        </label>
    `).join('');
    
    // Adicionar event listeners
    container.querySelectorAll('.championship-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', () => {
            if (evolutionChartData && evolutionChartData.ranking) {
                renderEvolutionChart(evolutionChartData.ranking);
            }
        });
    });
}

// Função para configurar event listeners dos filtros (chamada após renderizar)
function setupEvolutionChartFilters() {
    const dateFilter = document.getElementById('evolution-date-filter');
    if (dateFilter) {
        // Remover listener anterior se existir
        const newDateFilter = dateFilter.cloneNode(true);
        dateFilter.parentNode.replaceChild(newDateFilter, dateFilter);
        
        newDateFilter.addEventListener('change', () => {
            if (evolutionChartData && evolutionChartData.ranking) {
                renderEvolutionChart(evolutionChartData.ranking);
            }
        });
    }

    // Alternar entre Pontos e Posição (onclick evita listeners duplicados)
    document.querySelectorAll('#evolution-mode-toggle button').forEach(btn => {
        btn.onclick = () => {
            if (evolutionMode === btn.dataset.mode) return;
            evolutionMode = btn.dataset.mode;
            updateEvolutionControls();
            if (evolutionChartData && evolutionChartData.ranking) {
                renderEvolutionChart(evolutionChartData.ranking);
            }
        };
    });

    // Atalhos de visibilidade: Top 5 / Só eu / Todos
    document.querySelectorAll('#evolution-quick button').forEach(btn => {
        btn.onclick = () => applyEvolutionQuick(btn.dataset.quick);
    });
    updateEvolutionControls();
}

// Função para obter cor baseada no índice
function getColorForIndex(index) {
    // Cores bem distintas e visuais para cada participante
    const colors = [
        '#c8102e', // Vermelho Flamengo (primeiro lugar)
        '#000000', // Preto (segundo lugar)
        '#0066cc', // Azul
        '#00aa44', // Verde
        '#ff6600', // Laranja
        '#9900cc', // Roxo
        '#cc0066', // Rosa/Magenta
        '#00cccc', // Ciano
        '#ffcc00', // Amarelo
        '#cc6600', // Marrom
        '#006699', // Azul escuro
        '#cc0000', // Vermelho escuro
        '#009900', // Verde escuro
        '#6600cc', // Roxo escuro
        '#cc0099', // Rosa escuro
        '#00cc99', // Verde-água
        '#ff9900', // Laranja claro
        '#6699ff', // Azul claro
        '#99cc00', // Verde-limão
        '#ff3399'  // Rosa claro
    ];
    return colors[index % colors.length];
}

// Função para abrir modal de gráficos do participante
async function openParticipantCharts(userId) {
    const user = users.find(u => u.id === userId);
    if (!user) return;
    
    document.getElementById('participant-charts-title').textContent = `Análise: ${user.name}`;
    document.getElementById('participant-charts-modal').style.display = 'block';
    
    // Renderizar gráficos do participante
    await renderParticipantCharts(userId);
}

// Função para renderizar gráficos individuais do participante
async function renderParticipantCharts(userId) {
    const user = users.find(u => u.id === userId);
    if (!user) return;
    
    // Buscar todos os palpites do usuário
    let userBets = bets.filter(b => b.userId === userId);
    if (db) {
        try {
            const { collection, getDocs, query, where } = window.firebaseFunctions;
            const snapshot = await getDocs(query(collection(db, 'bets'), where('userId', '==', userId)));
            userBets = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
        } catch (error) {
            console.error('Erro ao carregar palpites do usuário:', error);
        }
    }
    
    // Filtrar apenas jogos finalizados
    const finishedGames = games.filter(g => g.status === 'finished').sort((a, b) => {
        const dateA = a.date?.toDate ? a.date.toDate() : new Date(a.date);
        const dateB = b.date?.toDate ? b.date.toDate() : new Date(b.date);
        return dateA - dateB;
    });
    
    // Estatísticas e gráficos novos (cartões, pontos por jogo e radar)
    const participantRows = getParticipantRows(userBets, finishedGames);
    renderParticipantStats(userId, participantRows);
    setupParticipantGamesToggle();
    renderParticipantGamesChart(participantRows);

    let groupBets = (allEvolutionBets && allEvolutionBets.length) ? allEvolutionBets : bets;
    if (db) {
        try {
            const { collection, getDocs } = window.firebaseFunctions;
            const allSnapshot = await getDocs(collection(db, 'bets'));
            groupBets = allSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (error) {
            console.error('Erro ao carregar palpites do grupo:', error);
        }
    }
    renderParticipantRadarChart(userId, participantRows, groupBets);

    // Gráfico 1: Evolução de Pontos
    renderParticipantEvolutionChart(userId, userBets, finishedGames);
    
    // Gráfico 2: Pontos por Campeonato
    renderParticipantChampionshipsChart(userId, userBets, finishedGames);
    
    // Gráfico 3: Desempenho por Tipo de Acerto
    renderParticipantBreakdownChart(userId, userBets, finishedGames);
}

// Gráfico de evolução individual
function renderParticipantEvolutionChart(userId, userBets, finishedGames) {
    const canvas = document.getElementById('participant-evolution-chart');
    const placeholder = document.getElementById('participant-evolution-placeholder');
    
    if (finishedGames.length < 2) {
        if (canvas) canvas.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        return;
    }
    
    if (placeholder) placeholder.style.display = 'none';
    if (canvas) canvas.style.display = 'block';
    
    if (participantChartsInstances.evolution) {
        participantChartsInstances.evolution.destroy();
    }
    
    const labels = [];
    const points = [];
    let cumulativePoints = 0;
    
    finishedGames.forEach(game => {
        const bet = userBets.find(b => b.gameId === game.id);
        if (bet) {
            const result = calculatePoints(bet, game);
            cumulativePoints += result.points + getAuditDelta(bet, game);
        }
        points.push(cumulativePoints);
        const gameDate = game.date?.toDate ? game.date.toDate() : new Date(game.date);
        labels.push(gameDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }));
    });
    
    if (points.length === 0) {
        if (canvas) canvas.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        return;
    }
    
    participantChartsInstances.evolution = new Chart(canvas, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Pontos Acumulados',
                data: points,
                borderColor: '#c8102e',
                backgroundColor: 'rgba(200, 16, 46, 0.1)',
                borderWidth: 3,
                tension: 0.4,
                fill: true,
                pointRadius: 0,
                pointHoverRadius: 6,
                pointBackgroundColor: '#c8102e',
                pointBorderColor: '#ffffff',
                pointBorderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    display: false
                },
                tooltip: {
                    backgroundColor: 'rgba(17, 24, 39, 0.95)',
                    padding: 10,
                    cornerRadius: 10,
                    callbacks: {
                        label: (ctx) => `${ctx.parsed.y.toFixed(1)} pts acumulados`
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: {
                        color: 'rgba(0, 0, 0, 0.05)'
                    }
                },
                x: {
                    grid: {
                        display: false
                    }
                }
            }
        }
    });
}

// Gráfico de pontos por campeonato
function renderParticipantChampionshipsChart(userId, userBets, finishedGames) {
    const canvas = document.getElementById('participant-championships-chart');
    const placeholder = document.getElementById('participant-championships-placeholder');
    
    const champPoints = {};
    
    finishedGames.forEach(game => {
        const bet = userBets.find(b => b.gameId === game.id);
        if (bet) {
            const result = calculatePoints(bet, game);
            const champ = championships.find(c => c.id === game.championship);
            const champName = champ?.name || game.championship;
            if (!champPoints[champName]) {
                champPoints[champName] = 0;
            }
            champPoints[champName] += result.points;
        }
    });
    
    if (Object.keys(champPoints).length === 0) {
        if (canvas) canvas.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        return;
    }
    
    if (placeholder) placeholder.style.display = 'none';
    if (canvas) canvas.style.display = 'block';
    
    if (participantChartsInstances.championships) {
        participantChartsInstances.championships.destroy();
    }
    
    const labels = Object.keys(champPoints);
    const data = Object.values(champPoints);
    
    participantChartsInstances.championships = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Pontos',
                data: data,
                backgroundColor: labels.map((_, i) => i === 0 ? '#c8102e' : '#1f2937'),
                borderRadius: 8,
                borderSkipped: false,
                maxBarThickness: 48
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: {
                    display: false
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: {
                        color: 'rgba(0, 0, 0, 0.05)'
                    }
                },
                x: {
                    grid: {
                        display: false
                    }
                }
            }
        }
    });
}

// Gráfico de breakdown por tipo de acerto
function renderParticipantBreakdownChart(userId, userBets, finishedGames) {
    const canvas = document.getElementById('participant-breakdown-chart');
    const placeholder = document.getElementById('participant-breakdown-placeholder');
    
    const breakdown = {
        'Placar Exato': 0,
        'Resultado + Gols': 0,
        'Resultado': 0,
        'Gols de um Time': 0,
        'Marcadores': 0
    };
    
    finishedGames.forEach(game => {
        const bet = userBets.find(b => b.gameId === game.id);
        if (bet) {
            const result = calculatePoints(bet, game);
            const breakdownStr = result.breakdown || '';
            const breakdownParts = breakdownStr.split(', ').filter(p => p);
            breakdownParts.forEach(type => {
                if (type.includes('Placar exato')) breakdown['Placar Exato']++;
                else if (type.includes('Resultado + gols')) breakdown['Resultado + Gols']++;
                else if (type.includes('Resultado')) breakdown['Resultado']++;
                else if (type.includes('Gols de um time')) breakdown['Gols de um Time']++;
                else if (type.includes('marcador')) breakdown['Marcadores']++;
            });
        }
    });
    
    const total = Object.values(breakdown).reduce((a, b) => a + b, 0);
    if (total === 0) {
        if (canvas) canvas.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        return;
    }
    
    if (placeholder) placeholder.style.display = 'none';
    if (canvas) canvas.style.display = 'block';
    
    if (participantChartsInstances.breakdown) {
        participantChartsInstances.breakdown.destroy();
    }
    
    const labels = Object.keys(breakdown);
    const data = Object.values(breakdown);
    
    participantChartsInstances.breakdown = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: data,
                backgroundColor: [
                    '#f2b01e',
                    '#c8102e',
                    '#16a34a',
                    '#3b82f6',
                    '#64748b'
                ],
                borderColor: '#ffffff',
                borderWidth: 3,
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            cutout: '62%',
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { usePointStyle: true, boxWidth: 8, font: { size: 12, weight: '600' } }
                },
                tooltip: {
                    backgroundColor: 'rgba(17, 24, 39, 0.95)',
                    padding: 10,
                    cornerRadius: 10
                }
            }
        }
    });
}

// ============================================================
// PÓDIO (topo da Classificação)
// ============================================================
function renderPodium(ranking) {
    const el = document.getElementById('podium');
    if (!el) return;
    if (!ranking.length || !(ranking[0].total > 0)) {
        el.innerHTML = '';
        return;
    }

    const leader = ranking[0].total;
    const medals = ['🥇', '🥈', '🥉'];
    // Ordem visual de pódio: 2º, 1º, 3º
    const order = [1, 0, 2].filter(i => ranking[i]);

    el.innerHTML = order.map(i => {
        const item = ranking[i];
        const diff = leader - item.total;
        return `
            <button type="button" class="podium-card podium-${i + 1}" data-user-id="${item.user.id}" title="Ver análise de ${item.user.name}">
                <span class="podium-medal">${medals[i]}</span>
                <span class="podium-name">${item.user.name}</span>
                <span class="podium-points">${item.total.toFixed(1)}<small>pts</small></span>
                <span class="podium-diff">${i === 0 ? 'Líder' : `−${diff.toFixed(1)} do líder`}</span>
                ${item.cravudinhas > 0 ? `<span class="podium-trophy">🏆 ${item.cravudinhas}</span>` : ''}
            </button>
        `;
    }).join('');

    el.querySelectorAll('.podium-card').forEach(card => {
        card.addEventListener('click', () => openParticipantCharts(card.dataset.userId));
    });
}

// ============================================================
// MEUS PALPITES: cartão resumo
// ============================================================
let myBetsSummaryRankingRequested = false;

function renderMyBetsSummary() {
    const el = document.getElementById('my-bets-summary');
    if (!el) return;
    if (!currentUser) {
        el.innerHTML = '';
        return;
    }

    // Se o ranking ainda não foi calculado, calcula uma vez (ele chama este render de novo)
    if (!lastRanking.length && !myBetsSummaryRankingRequested && users.length > 0) {
        myBetsSummaryRankingRequested = true;
        calculateRanking();
    }

    const myBets = bets.filter(b => !b.userId || b.userId === currentUser.id);
    const pos = lastRanking.findIndex(r => r.user.id === currentUser.id);
    const me = pos >= 0 ? lastRanking[pos] : null;

    // Aproveitamento: jogos em que pontuou / jogos finalizados com palpite
    const finished = games.filter(g => g.status === 'finished' && g.flamengoScore !== null && g.flamengoScore !== undefined);
    let played = 0;
    let scored = 0;
    finished.forEach(g => {
        const b = myBets.find(x => x.gameId === g.id);
        if (!b) return;
        played++;
        if (calculatePoints(b, g).points > 0) scored++;
    });
    const rate = played > 0 ? Math.round((scored / played) * 100) : 0;

    // Próximo jogo sem palpite
    const pending = games
        .filter(g => g.status === 'upcoming' && !myBets.some(b => b.gameId === g.id))
        .sort((a, b) => getGameDateObj(a) - getGameDateObj(b));
    const next = pending[0];

    const leaderGap = me && lastRanking[0] ? lastRanking[0].total - me.total : 0;
    const positionSub = me
        ? (pos === 0 ? 'Você lidera! 🔥' : `de ${lastRanking.length} participantes`)
        : 'calculando…';
    const pointsSub = me
        ? (pos === 0
            ? (lastRanking[1] ? `+${(me.total - lastRanking[1].total).toFixed(1)} sobre o 2º` : 'Sem rivais ainda')
            : `−${leaderGap.toFixed(1)} do líder`)
        : '';

    let nextHtml = '';
    if (next) {
        const d = getGameDateObj(next);
        const dateStr = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
        nextHtml = `
            <div class="my-summary-next">
                <div>
                    <span class="my-summary-next-label">⏳ Falta palpitar</span>
                    <strong>Flamengo x ${next.opponent || 'Adversário'}</strong>
                    <span class="my-summary-next-date">${dateStr}${pending.length > 1 ? ` · +${pending.length - 1} jogo(s) sem palpite` : ''}</span>
                </div>
                <button type="button" class="btn btn-primary btn-small" id="my-summary-go-games">Palpitar</button>
            </div>
        `;
    } else {
        nextHtml = `<div class="my-summary-next my-summary-next-ok">✅ Você está em dia com todos os palpites abertos.</div>`;
    }

    el.innerHTML = `
        <div class="my-summary-hero">
            <div class="my-summary-user">
                <span class="my-summary-avatar">${(currentUser.name || '?').trim().charAt(0).toUpperCase()}</span>
                <div>
                    <strong>${currentUser.name || ''}</strong>
                    <span>${played} palpite(s) em jogos encerrados</span>
                </div>
            </div>
        </div>
        <div class="my-summary-grid">
            <div class="my-stat my-stat-primary">
                <span class="my-stat-label">Posição</span>
                <span class="my-stat-value">${me ? `${pos + 1}º` : '–'}</span>
                <span class="my-stat-sub">${positionSub}</span>
            </div>
            <div class="my-stat">
                <span class="my-stat-label">Pontos</span>
                <span class="my-stat-value">${me ? me.total.toFixed(1) : '–'}</span>
                <span class="my-stat-sub">${pointsSub}</span>
            </div>
            <div class="my-stat">
                <span class="my-stat-label">Cravadas</span>
                <span class="my-stat-value">🏆 ${me ? me.cravudinhas : 0}</span>
                <span class="my-stat-sub">placares exatos</span>
            </div>
            <div class="my-stat">
                <span class="my-stat-label">Aproveitamento</span>
                <span class="my-stat-value">${rate}%</span>
                <span class="my-stat-sub">pontuou em ${scored} de ${played}</span>
                <span class="my-stat-bar"><span style="width:${rate}%"></span></span>
            </div>
        </div>
        ${nextHtml}
    `;

    const goBtn = document.getElementById('my-summary-go-games');
    if (goBtn) goBtn.addEventListener('click', () => switchView('games'));
}

// ============================================================
// ANÁLISE DO PARTICIPANTE: estatísticas + novos gráficos
// ============================================================
let participantGamesRange = '15'; // '15' | 'all'
let participantGamesRows = [];

// Linhas "um jogo por palpite" já com pontos finais (inclui correção da auditoria)
function getParticipantRows(userBets, finishedGames) {
    const rows = [];
    finishedGames.forEach(game => {
        const bet = userBets.find(b => b.gameId === game.id);
        if (!bet) return;
        const result = calculatePoints(bet, game);
        const points = Math.round((result.points + getAuditDelta(bet, game)) * 100) / 100;
        const exact = game.flamengoScore !== null && game.opponentScore !== null &&
            bet.flamengoScore === game.flamengoScore && bet.opponentScore === game.opponentScore;
        rows.push({ game, bet, result, points, exact });
    });
    return rows;
}

function renderParticipantStats(userId, rows) {
    const el = document.getElementById('participant-stats');
    if (!el) return;

    const pos = lastRanking.findIndex(r => r.user.id === userId);
    const total = rows.reduce((s, r) => s + r.points, 0);
    const exacts = rows.filter(r => r.exact).length;
    const scoredCount = rows.filter(r => r.points > 0).length;
    const rate = rows.length ? Math.round((scoredCount / rows.length) * 100) : 0;
    const avg = rows.length ? total / rows.length : 0;
    const best = rows.reduce((b, r) => (!b || r.points > b.points ? r : b), null);

    let streak = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i].points > 0) streak++;
        else break;
    }

    const cards = [
        { label: 'Posição', value: pos >= 0 ? `${pos + 1}º` : '–', sub: pos >= 0 ? `de ${lastRanking.length}` : '', primary: true },
        { label: 'Pontos', value: total.toFixed(1), sub: `${rows.length} jogos` },
        { label: 'Cravadas', value: `🏆 ${exacts}`, sub: 'placares exatos' },
        { label: 'Aproveitamento', value: `${rate}%`, sub: `${scoredCount} de ${rows.length}` },
        { label: 'Média/jogo', value: avg.toFixed(1), sub: 'pontos' },
        { label: 'Sequência', value: `${streak}`, sub: 'jogos seguidos pontuando' },
        { label: 'Melhor jogo', value: best ? best.points.toFixed(1) : '–', sub: best ? `vs ${best.game.opponent || 'Adversário'}` : '' }
    ];

    el.innerHTML = cards.map(c => `
        <div class="pstat ${c.primary ? 'pstat-primary' : ''}">
            <span class="pstat-label">${c.label}</span>
            <span class="pstat-value">${c.value}</span>
            <span class="pstat-sub">${c.sub}</span>
        </div>
    `).join('');
}

// Pontos por jogo (barras)
function renderParticipantGamesChart(rows) {
    const canvas = document.getElementById('participant-games-chart');
    const placeholder = document.getElementById('participant-games-placeholder');
    if (!canvas) return;

    participantGamesRows = rows;

    if (participantChartsInstances.games) {
        participantChartsInstances.games.destroy();
        participantChartsInstances.games = null;
    }

    if (rows.length === 0) {
        canvas.parentElement.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        return;
    }
    canvas.parentElement.style.display = '';
    if (placeholder) placeholder.style.display = 'none';

    const shown = participantGamesRange === 'all' ? rows : rows.slice(-15);
    const labels = shown.map(r => {
        const d = getGameDateObj(r.game);
        return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    });

    participantChartsInstances.games = new Chart(canvas, {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Pontos',
                data: shown.map(r => r.points),
                backgroundColor: shown.map(r => r.exact ? '#f2b01e' : (r.points > 0 ? '#c8102e' : '#cbd5e1')),
                borderRadius: 6,
                borderSkipped: false,
                maxBarThickness: 28
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(17, 24, 39, 0.95)',
                    padding: 12,
                    cornerRadius: 12,
                    callbacks: {
                        title: (ctx) => {
                            const r = shown[ctx[0].dataIndex];
                            return `vs ${r.game.opponent || 'Adversário'} · ${labels[ctx[0].dataIndex]}`;
                        },
                        label: (ctx) => {
                            const r = shown[ctx.dataIndex];
                            return [
                                `Palpite: ${r.bet.flamengoScore} x ${r.bet.opponentScore}`,
                                `Placar: ${r.game.flamengoScore} x ${r.game.opponentScore}${r.exact ? '  🎯 cravou!' : ''}`,
                                `Pontos: ${r.points.toFixed(1)}`
                            ];
                        }
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(0, 0, 0, 0.05)' },
                    border: { display: false },
                    ticks: { color: '#6b7280', font: { size: 11, weight: '600' } }
                },
                x: {
                    grid: { display: false },
                    ticks: { color: '#6b7280', font: { size: 10, weight: '600' }, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }
                }
            }
        }
    });
}

// Taxas de acerto por critério (para o radar)
const RADAR_CATEGORIES = [
    { key: 'exactScore', label: 'Placar exato' },
    { key: 'resultPlusGoals', label: 'Resultado + gols' },
    { key: 'correctResult', label: 'Resultado' },
    { key: 'correctGoals', label: 'Gols de um time' },
    { key: 'correctScorers', label: 'Marcadores' }
];

function getHitRates(betGamePairs) {
    const total = betGamePairs.length;
    if (total === 0) return RADAR_CATEGORIES.map(() => 0);
    return RADAR_CATEGORIES.map(cat => {
        const hits = betGamePairs.filter(({ bet, game }) => {
            const d = calculatePoints(bet, game).breakdownDetails;
            return (d[cat.key] || 0) > 0;
        }).length;
        return Math.round((hits / total) * 1000) / 10;
    });
}

function renderParticipantRadarChart(userId, rows, allBets) {
    const canvas = document.getElementById('participant-radar-chart');
    const placeholder = document.getElementById('participant-radar-placeholder');
    if (!canvas) return;

    if (participantChartsInstances.radar) {
        participantChartsInstances.radar.destroy();
        participantChartsInstances.radar = null;
    }

    if (rows.length === 0) {
        canvas.parentElement.style.display = 'none';
        if (placeholder) placeholder.style.display = 'block';
        return;
    }
    canvas.parentElement.style.display = '';
    if (placeholder) placeholder.style.display = 'none';

    const userRates = getHitRates(rows.map(r => ({ bet: r.bet, game: r.game })));

    // Média do grupo: média das taxas de cada participante que já tem palpites em jogos encerrados
    const finishedById = {};
    games.filter(g => g.status === 'finished').forEach(g => { finishedById[g.id] = g; });
    const byUser = {};
    allBets.forEach(b => {
        const g = finishedById[b.gameId];
        if (!g) return;
        (byUser[b.userId] = byUser[b.userId] || []).push({ bet: b, game: g });
    });
    const groupRates = RADAR_CATEGORIES.map(() => 0);
    const participants = Object.values(byUser);
    participants.forEach(pairs => {
        getHitRates(pairs).forEach((v, i) => { groupRates[i] += v; });
    });
    const groupAvg = groupRates.map(v => participants.length ? Math.round((v / participants.length) * 10) / 10 : 0);

    participantChartsInstances.radar = new Chart(canvas, {
        type: 'radar',
        data: {
            labels: RADAR_CATEGORIES.map(c => c.label),
            datasets: [
                {
                    label: 'Participante',
                    data: userRates,
                    borderColor: '#c8102e',
                    backgroundColor: 'rgba(200, 16, 46, 0.22)',
                    borderWidth: 2.5,
                    pointBackgroundColor: '#c8102e',
                    pointBorderColor: '#ffffff',
                    pointRadius: 4
                },
                {
                    label: 'Média do grupo',
                    data: groupAvg,
                    borderColor: '#64748b',
                    backgroundColor: 'rgba(100, 116, 139, 0.10)',
                    borderWidth: 2,
                    borderDash: [5, 4],
                    pointRadius: 0
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, font: { size: 12, weight: '600' } } },
                tooltip: {
                    backgroundColor: 'rgba(17, 24, 39, 0.95)',
                    padding: 10,
                    cornerRadius: 10,
                    callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.r.toFixed(1)}% dos jogos` }
                }
            },
            scales: {
                r: {
                    beginAtZero: true,
                    angleLines: { color: 'rgba(0,0,0,0.08)' },
                    grid: { color: 'rgba(0,0,0,0.08)' },
                    pointLabels: { font: { size: 11, weight: '700' }, color: '#374151' },
                    ticks: { display: false, backdropColor: 'transparent' }
                }
            }
        }
    });
}

// Alternar "Últimos 15 / Todos" no gráfico de pontos por jogo
function setupParticipantGamesToggle() {
    document.querySelectorAll('#participant-games-toggle button').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.range === participantGamesRange);
        btn.onclick = () => {
            participantGamesRange = btn.dataset.range;
            document.querySelectorAll('#participant-games-toggle button').forEach(b => {
                b.classList.toggle('active', b.dataset.range === participantGamesRange);
            });
            renderParticipantGamesChart(participantGamesRows);
        };
    });
}

// Admin functions
function loadAdminData() {
    if (!currentUser?.isAdmin) return;
    
    renderConfig();
    renderAdminGames();
    renderPlayers();
    loadInvites();
    
    // Inicializar indicadores de scroll após carregar dados
    setTimeout(() => {
        initScrollIndicators();
    }, 300);
}

function renderConfig() {
    const container = document.getElementById('scoring-weights-config');
    
    container.innerHTML = `
        <div class="config-section">
            <h3>⚙️ Configurações Gerais</h3>
            <div class="config-item">
                <label>
                    <strong>Máximo de gols por time</strong><br>
                    <small>Limite de gols de um dos times (não o somatório da partida)</small>
                </label>
                <input type="number" id="config-max-goals" value="${config.maxGoals}" min="5" max="50">
            </div>
        </div>

        <div class="config-section">
            <h3>📊 Pesos de Pontuação Base</h3>
            <p class="config-description">Estes são os pesos base que serão multiplicados pelo peso específico do campeonato e fase configurado abaixo</p>
            <div class="config-item">
                <label>
                    <strong>Placar Exato</strong><br>
                    <small>Acertar o placar completo (ex: 2x1)</small>
                </label>
                <input type="number" id="config-exact-score" value="${config.weights.exactScore}" min="1">
            </div>
            <div class="config-item">
                <label>
                    <strong>Resultado + Gols de um Time</strong><br>
                    <small>Acertar vitória/empate/derrota do Flamengo E acertar o número de gols de pelo menos um dos times</small>
                </label>
                <input type="number" id="config-result-plus-goals" value="${config.weights.resultPlusGoals ?? 20}" min="1">
            </div>
            <div class="config-item">
                <label>
                    <strong>Resultado</strong><br>
                    <small>Acertar vitória, empate ou derrota do Flamengo</small>
                </label>
                <input type="number" id="config-correct-result" value="${config.weights.correctResult}" min="1">
            </div>
            <div class="config-item">
                <label>
                    <strong>Gols de um Time</strong><br>
                    <small>Acertar número de gols do Flamengo OU do adversário</small>
                </label>
                <input type="number" id="config-correct-goals" value="${config.weights.correctGoals}" min="1">
            </div>
            <div class="config-item">
                <label>
                    <strong>Marcador (por gol)</strong><br>
                    <small>Pontos por cada marcador de gol acertado</small>
                </label>
                <input type="number" id="config-correct-scorers" value="${config.weights.correctScorers}" min="1">
            </div>
        </div>

        <div class="config-section">
            <h3>🏆 Pesos por Campeonato e Fase</h3>
            <p class="config-description">Configure os pesos específicos para cada fase de cada campeonato. O peso "Regular" de cada campeonato é o peso base (equivalente ao peso do campeonato anterior).</p>
            ${championships.map(champ => {
                // Valores padrão baseados nos campeonatos reais da database
                const defaultPhases = {
                    brasileirao: { regular: 1, oitavas: 1.5, quartas: 1.75, semi: 2, final: 3 },
                    carioca: { regular: 0.5, oitavas: 0.75, quartas: 0.875, semi: 1, final: 1.5 },
                    recopa: { regular: 1.5, oitavas: 2.25, quartas: 2.625, semi: 3, final: 4.5 },
                    supercopa: { regular: 1.5, oitavas: 2.25, quartas: 2.625, semi: 3, final: 4.5 }
                };
                
                const champPhases = config.championshipPhaseWeights?.[champ.id] || defaultPhases[champ.id] || {
                    regular: 1,
                    oitavas: 1.5,
                    quartas: 1.75,
                    semi: 2,
                    final: 3
                };
                return `
                    <div class="championship-phase-config" style="margin-bottom: 30px; padding: 20px; background: #f8f9fa; border-radius: 12px; border: 2px solid #e0e0e0;">
                        <h4 style="margin-bottom: 15px; color: var(--primary-color);">${champ.name}</h4>
                        <div class="config-item">
                            <label>Fase Regular:</label>
                            <input type="number" id="config-${champ.id}-regular" value="${champPhases.regular || 1}" min="0.5" step="0.1">
                        </div>
                        <div class="config-item">
                            <label>Oitavas de Final:</label>
                            <input type="number" id="config-${champ.id}-oitavas" value="${champPhases.oitavas || 1.5}" min="0.5" step="0.1">
                        </div>
                        <div class="config-item">
                            <label>Quartas de Final:</label>
                            <input type="number" id="config-${champ.id}-quartas" value="${champPhases.quartas || 1.75}" min="0.5" step="0.1">
                        </div>
                        <div class="config-item">
                            <label>Semifinal:</label>
                            <input type="number" id="config-${champ.id}-semi" value="${champPhases.semi || 2}" min="0.5" step="0.1">
                        </div>
                        <div class="config-item">
                            <label>Final:</label>
                            <input type="number" id="config-${champ.id}-final" value="${champPhases.final || 3}" min="0.5" step="0.1">
                        </div>
                    </div>
                `;
            }).join('')}
            
        </div>
    `;
    
    // Inicializar indicadores de scroll após renderizar
    setTimeout(() => {
        initScrollIndicators();
    }, 100);
}

function showConfigSaveConfirmModal() {
    const modal = document.getElementById('config-save-confirm-modal');
    if (!modal) return;
    const bsModal = typeof bootstrap !== 'undefined' && bootstrap.Modal.getInstance(modal)
        ? bootstrap.Modal.getInstance(modal)
        : new bootstrap.Modal(modal, { backdrop: true, keyboard: true });
    bsModal.show();
}

function onConfirmConfigSave() {
    const modal = document.getElementById('config-save-confirm-modal');
    if (modal && typeof bootstrap !== 'undefined') {
        const bsModal = bootstrap.Modal.getInstance(modal);
        if (bsModal) bsModal.hide();
    }
    saveConfig();
}

async function saveConfig() {
    // Coletar pesos por campeonato e fase
    const championshipPhaseWeights = {};
    championships.forEach(champ => {
        championshipPhaseWeights[champ.id] = {
            regular: parseFloat(document.getElementById(`config-${champ.id}-regular`).value) || 1,
            oitavas: parseFloat(document.getElementById(`config-${champ.id}-oitavas`).value) || 1.5,
            quartas: parseFloat(document.getElementById(`config-${champ.id}-quartas`).value) || 1.75,
            semi: parseFloat(document.getElementById(`config-${champ.id}-semi`).value) || 2,
            final: parseFloat(document.getElementById(`config-${champ.id}-final`).value) || 3
        };
    });

    const newConfig = {
        maxGoals: parseInt(document.getElementById('config-max-goals').value),
        weights: {
            exactScore: parseInt(document.getElementById('config-exact-score').value),
            resultPlusGoals: parseInt(document.getElementById('config-result-plus-goals').value) || 20,
            correctResult: parseInt(document.getElementById('config-correct-result').value),
            correctGoals: parseInt(document.getElementById('config-correct-goals').value),
            correctScorers: parseInt(document.getElementById('config-correct-scorers').value)
        },
        championshipPhaseWeights: championshipPhaseWeights
    };

    config = { ...config, ...newConfig };

    if (db) {
        try {
            const { setDoc, doc } = window.firebaseFunctions;
            await setDoc(doc(db, 'config', 'main'), newConfig);
            showAlert('Configurações salvas com sucesso!', 'success', 'Sucesso');
            renderConfig(); // Recarregar para mostrar valores atualizados
            recalculateAllScores(); // Recalcular pontuações dos jogos finalizados com as novas regras
        } catch (error) {
            console.error('Erro ao salvar configurações:', error);
            showAlert('Erro ao salvar configurações. Verifique o console para mais detalhes.', 'error', 'Erro');
        }
    } else {
        showAlert('Configurações salvas!', 'success', '✅ Sucesso');
        renderConfig();
        recalculateAllScores();
    }
}

/** Recalcula pontuações de todos os jogos finalizados com a config atual (ex.: após alterar pesos). */
function recalculateAllScores() {
    calculateRanking(); // Atualiza classificação
    renderGames();      // Atualiza pontos exibidos em cada jogo
}

function renderAdminGames() {
    const container = document.getElementById('admin-games-list');
    
    // Ordenar jogos por data crescente (mais antigos primeiro)
    const sortedGames = [...games].sort((a, b) => {
        const dateA = a.date?.toDate ? a.date.toDate() : new Date(a.date);
        const dateB = b.date?.toDate ? b.date.toDate() : new Date(b.date);
        return dateA - dateB;
    });
    
    if (sortedGames.length === 0) {
        container.innerHTML = '<p style="text-align: center; color: #666; padding: 40px;">Nenhum jogo cadastrado ainda.</p>';
        return;
    }
    
    container.innerHTML = sortedGames.map(game => {
        const champ = championships.find(c => c.id === game.championship);
        const gameDate = game.date?.toDate ? game.date.toDate() : new Date(game.date);
        const score = game.flamengoScore !== null 
            ? formatScoreByHomeAway(game).formatted
            : 'A definir';
        return `
            <div class="game-card">
                <div class="game-header">
                    <div>
                        <strong>Flamengo vs ${game.opponent}</strong><br>
                        <small>${champ?.name || ''} - ${formatGameDateTime(game.date)}</small>
                        ${game.flamengoScore !== null ? `<br><small>Placar: ${score}</small>` : ''}
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <button class="btn btn-secondary btn-small" onclick="openGameModal('${game.id}')">
                            Editar
                        </button>
                        <button class="btn btn-danger btn-small" onclick="removeGame('${game.id}')">
                            Remover
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function openGameModal(gameId = null) {
    currentGameId = gameId; // Definir o ID do jogo atual
    const game = gameId ? games.find(g => g.id === gameId) : null;
    
    document.getElementById('game-modal-title').textContent = game ? 'Editar Jogo' : 'Adicionar Jogo';
    
    // Mostrar/ocultar campo de status apenas para admins
    const statusSection = document.getElementById('game-status-section');
    if (currentUser?.isAdmin) {
        statusSection.style.display = 'block';
    } else {
        statusSection.style.display = 'none';
    }
    
    if (game) {
        document.getElementById('game-championship').value = game.championship;
        document.getElementById('game-opponent').value = game.opponent;
        document.getElementById('game-location').value = game.location || '';
        document.getElementById('game-home-away').value = game.homeAway || 'mandante';
        document.getElementById('game-phase').value = game.phase || 'regular';
        
        // Converter data do jogo para timezone do Rio de Janeiro e preencher campos
        const gameDate = game.date?.toDate ? game.date.toDate() : new Date(game.date);
        
        // Converter para timezone do Rio de Janeiro usando Intl.DateTimeFormat
        const rioFormatter = new Intl.DateTimeFormat('en-US', {
            timeZone: 'America/Sao_Paulo',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        });
        
        const parts = rioFormatter.formatToParts(gameDate);
        const year = parts.find(p => p.type === 'year').value;
        const month = parts.find(p => p.type === 'month').value;
        const day = parts.find(p => p.type === 'day').value;
        const hour = parts.find(p => p.type === 'hour').value;
        const minute = parts.find(p => p.type === 'minute').value;
        
        // Preencher campos de data e hora
        document.getElementById('game-date-input').value = `${year}-${month}-${day}`;
        document.getElementById('game-hour-input').value = parseInt(hour);
        document.getElementById('game-minute-input').value = parseInt(minute);
        
        document.getElementById('game-flamengo-score').value = game.flamengoScore || '';
        document.getElementById('game-opponent-score').value = game.opponentScore || '';
        if (currentUser?.isAdmin) {
            document.getElementById('game-status').value = game.status;
        }
        
        // Carregar marcadores do jogo
        renderGameScorers(game.scorers || []);
    } else {
        document.getElementById('game-championship').value = '';
        document.getElementById('game-opponent').value = '';
        document.getElementById('game-location').value = '';
        document.getElementById('game-home-away').value = 'mandante';
        document.getElementById('game-phase').value = 'regular';
        document.getElementById('game-date-input').value = '';
        document.getElementById('game-hour-input').value = '';
        document.getElementById('game-minute-input').value = '';
        document.getElementById('game-flamengo-score').value = '';
        document.getElementById('game-opponent-score').value = '';
        if (currentUser?.isAdmin) {
            document.getElementById('game-status').value = 'upcoming';
        }
        document.getElementById('game-scorers-list').innerHTML = '';
    }
    
    document.getElementById('game-modal').style.display = 'block';
}

// Armazenar instâncias do Choices.js para marcadores de jogos
let gameChoicesInstances = new Map();

function addGameScorerInput() {
    const container = document.getElementById('game-scorers-list');
    const scorerDiv = document.createElement('div');
    scorerDiv.className = 'scorer-item';
    scorerDiv.setAttribute('data-game-scorer-id', Date.now().toString());
    
    const select = document.createElement('select');
    select.className = 'player-select';
    select.innerHTML = '<option value="">Digite para buscar jogador...</option>' +
        players.map(p => `<option value="${p.id}">${p.number ? `${p.number} - ` : ''}${p.name}${p.abbreviation ? ` (${p.abbreviation})` : ''}</option>`).join('');
    
    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn btn-danger btn-small';
    removeBtn.textContent = 'Remover';
    removeBtn.onclick = () => {
        const scorerId = scorerDiv.getAttribute('data-game-scorer-id');
        if (gameChoicesInstances.has(scorerId)) {
            gameChoicesInstances.get(scorerId).destroy();
            gameChoicesInstances.delete(scorerId);
        }
        scorerDiv.remove();
    };
    
    scorerDiv.appendChild(select);
    scorerDiv.appendChild(removeBtn);
    container.appendChild(scorerDiv);
    
    // Inicializar Choices.js após o elemento ser adicionado ao DOM
    setTimeout(() => {
        if (typeof Choices !== 'undefined') {
            const scorerId = scorerDiv.getAttribute('data-game-scorer-id');
            const choices = new Choices(select, {
                searchEnabled: true,
                searchChoices: true,
                searchFields: ['label', 'value'],
                placeholder: true,
                placeholderValue: 'Digite para buscar jogador...',
                searchPlaceholderValue: 'Buscar por nome, número ou abreviação...',
                itemSelectText: '',
                shouldSort: true,
                fuseOptions: {
                    threshold: 0.3,
                    keys: ['label']
                }
            });
            gameChoicesInstances.set(scorerId, choices);
        }
    }, 100);
}

function renderGameScorers(scorers) {
    const container = document.getElementById('game-scorers-list');
    container.innerHTML = '';
    
    // Limpar instâncias antigas
    gameChoicesInstances.forEach(choice => choice.destroy());
    gameChoicesInstances.clear();
    
    scorers.forEach(scorerId => {
        const scorerDiv = document.createElement('div');
        scorerDiv.className = 'scorer-item';
        scorerDiv.setAttribute('data-game-scorer-id', Date.now().toString() + Math.random());
        
        const select = document.createElement('select');
        select.className = 'player-select';
        select.innerHTML = '<option value="">Digite para buscar jogador...</option>' +
            players.map(p => `<option value="${p.id}" ${p.id === scorerId ? 'selected' : ''}>${p.number ? `${p.number} - ` : ''}${p.name}${p.abbreviation ? ` (${p.abbreviation})` : ''}</option>`).join('');
        
        const removeBtn = document.createElement('button');
        removeBtn.className = 'btn btn-danger btn-small';
        removeBtn.textContent = 'Remover';
        removeBtn.onclick = () => {
            const scorerIdAttr = scorerDiv.getAttribute('data-game-scorer-id');
            if (gameChoicesInstances.has(scorerIdAttr)) {
                gameChoicesInstances.get(scorerIdAttr).destroy();
                gameChoicesInstances.delete(scorerIdAttr);
            }
            scorerDiv.remove();
        };
        
        scorerDiv.appendChild(select);
        scorerDiv.appendChild(removeBtn);
        container.appendChild(scorerDiv);
        
        // Inicializar Choices.js após o elemento ser adicionado ao DOM
        setTimeout(() => {
            if (typeof Choices !== 'undefined') {
                const scorerIdAttr = scorerDiv.getAttribute('data-game-scorer-id');
                const choices = new Choices(select, {
                    searchEnabled: true,
                    searchChoices: true,
                    searchFields: ['label', 'value'],
                    placeholder: true,
                    placeholderValue: 'Digite para buscar jogador...',
                    searchPlaceholderValue: 'Buscar por nome, número ou abreviação...',
                    itemSelectText: '',
                    shouldSort: true,
                    fuseOptions: {
                        threshold: 0.3,
                        keys: ['label']
                    }
                });
                // Definir valor selecionado
                if (scorerId) {
                    choices.setChoiceByValue(scorerId);
                }
                gameChoicesInstances.set(scorerIdAttr, choices);
            }
        }, 100);
    });
}

async function saveGame() {
    const championship = document.getElementById('game-championship').value;
    const opponent = document.getElementById('game-opponent').value;
    const dateInput = document.getElementById('game-date-input').value;
    const hourInput = document.getElementById('game-hour-input').value;
    const minuteInput = document.getElementById('game-minute-input').value;
    const flamengoScore = document.getElementById('game-flamengo-score').value;
    const opponentScore = document.getElementById('game-opponent-score').value;
    
    // Status só pode ser alterado por admin
    let status = 'upcoming';
    if (currentUser?.isAdmin) {
        status = document.getElementById('game-status').value;
    } else {
        // Se não é admin, manter o status atual do jogo
        const game = currentGameId ? games.find(g => g.id === currentGameId) : null;
        if (game) {
            status = game.status;
        }
    }

    if (!championship || !opponent || !dateInput || hourInput === '' || minuteInput === '') {
        showAlert('Preencha todos os campos obrigatórios', 'error', 'Campos Obrigatórios');
        return;
    }
    
    // Validar hora e minuto
    const hour = parseInt(hourInput);
    const minute = parseInt(minuteInput);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
        showAlert('Hora ou minuto inválidos. Hora deve ser entre 0-23 e minuto entre 0-59', 'error', 'Validação');
        return;
    }
    
    // Validar placares se fornecidos
    if (flamengoScore || opponentScore) {
        const flamengoScoreInt = flamengoScore ? parseInt(flamengoScore) : 0;
        const opponentScoreInt = opponentScore ? parseInt(opponentScore) : 0;
        
        // Validar que os placares são números válidos e não negativos
        if (flamengoScoreInt < 0 || opponentScoreInt < 0) {
            showAlert('Os placares não podem ser negativos', 'error', 'Erro de Validação');
            return;
        }
        
        // Validar máximo de gols por time
        const maxGoals = config.maxGoals || 20;
        if (flamengoScoreInt > maxGoals || opponentScoreInt > maxGoals) {
            showAlert(
                `O número de gols de um dos times não pode ultrapassar <strong>${maxGoals} gols</strong>.<br><br>Você inseriu: Flamengo ${flamengoScoreInt} x ${opponentScoreInt} Adversário.<br>Por favor, ajuste os placares.`,
                'error',
                'Limite de Gols Excedido'
            );
            return;
        }
    }
    
    // Criar data no timezone do Rio de Janeiro
    // A data do input está no formato YYYY-MM-DD
    const [year, month, day] = dateInput.split('-').map(Number);
    
    // Criar uma string de data/hora no formato ISO assumindo que é horário do Rio de Janeiro (UTC-3)
    // Brasil não usa mais horário de verão desde 2019, então sempre UTC-3
    const dateString = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00-03:00`;
    
    // Criar a data - o JavaScript vai converter automaticamente para UTC
    // Esta data representa o horário do Rio de Janeiro
    const finalDate = new Date(dateString);

    // Coletar marcadores de gols (compatível com Choices.js)
    const scorerSelects = document.querySelectorAll('#game-scorers-list select');
    const scorers = Array.from(scorerSelects)
        .map(select => {
            // Se Choices.js está sendo usado, pegar o valor do Choices
            const choicesInstance = Array.from(gameChoicesInstances.values()).find(c => c.passedElement.element === select);
            if (choicesInstance) {
                return choicesInstance.getValue(true); // true = retorna apenas valores
            }
            return select.value;
        })
        .filter(id => id);

    // Validar número de marcadores - NÃO PODE ultrapassar número de gols do Flamengo
    const flamengoScoreInt = flamengoScore ? parseInt(flamengoScore) : 0;
    if (flamengoScoreInt > 0 && scorers.length > flamengoScoreInt) {
        showAlert(
            `Você selecionou <strong>${scorers.length} marcador(es)</strong>, mas o Flamengo tem apenas <strong>${flamengoScoreInt} gol(s)</strong>.<br><br>Por favor, ajuste o número de marcadores ou o placar do Flamengo.`,
            'error',
            'Número de Marcadores Inválido'
        );
        return;
    }
    
    // Validação adicional: se o Flamengo tem 0 gols, não pode ter marcadores
    if (flamengoScoreInt === 0 && scorers.length > 0) {
        showAlert(
            'Se o Flamengo não marcou gols (0), não é possível adicionar marcadores.',
            'error',
            'Validação de Marcadores'
        );
        return;
    }

    // Coletar novos campos
    const location = document.getElementById('game-location').value.trim() || null;
    const homeAway = document.getElementById('game-home-away').value || 'mandante'; // Fallback para mandante
    const phase = document.getElementById('game-phase').value || 'regular'; // Fallback para regular
    
    const gameData = {
        championship,
        opponent,
        date: finalDate, // Data já ajustada para representar o horário do Rio de Janeiro
        status,
        flamengoScore: flamengoScore ? parseInt(flamengoScore) : null,
        opponentScore: opponentScore ? parseInt(opponentScore) : null,
        scorers: scorers,
        location: location, // Opcional
        homeAway: homeAway, // Obrigatório, mas com fallback
        phase: phase // Obrigatório, mas com fallback
    };

    if (db) {
        try {
            const { setDoc, doc, addDoc, collection, Timestamp } = window.firebaseFunctions;
            
            if (currentGameId) {
                await setDoc(doc(db, 'games', currentGameId), {
                    ...gameData,
                    date: Timestamp.fromDate(gameData.date)
                });
            } else {
                await addDoc(collection(db, 'games'), {
                    ...gameData,
                    date: Timestamp.fromDate(gameData.date)
                });
            }

            showAlert('Jogo salvo com sucesso!', 'success', 'Sucesso');
            document.getElementById('game-modal').style.display = 'none';
            currentGameId = null;
            
            // Recalcular ranking e atualizar palpites quando um jogo é editado
            // Isso garante que mudanças no placar ou marcadores sejam refletidas
            if (document.getElementById('ranking-view').classList.contains('active')) {
                calculateRanking();
            }
            if (document.getElementById('my-bets-view').classList.contains('active')) {
                renderBets();
            }
            if (document.getElementById('games-view').classList.contains('active')) {
                renderGames();
            }
        } catch (error) {
            console.error('Erro ao salvar jogo:', error);
            showAlert('Erro ao salvar jogo. Verifique o console para mais detalhes.', 'error', 'Erro');
        }
    } else {
        if (currentGameId) {
            const index = games.findIndex(g => g.id === currentGameId);
            if (index >= 0) {
                games[index] = { ...games[index], ...gameData };
            }
        } else {
            games.push({ id: Date.now().toString(), ...gameData });
        }
        showAlert('Jogo salvo!', 'success', '✅ Sucesso');
        document.getElementById('game-modal').style.display = 'none';
        renderAdminGames();
    }
}

function renderPlayers() {
    const container = document.getElementById('players-list');
    
    if (players.length === 0) {
        container.innerHTML = '<p style="text-align: center; color: #666; padding: 40px;">Nenhum jogador cadastrado ainda.</p>';
        return;
    }
    
    // Ordenar jogadores por número (se tiver) ou por nome
    const sortedPlayers = [...players].sort((a, b) => {
        if (a.number && b.number) {
            return a.number - b.number;
        }
        if (a.number && !b.number) return -1;
        if (!a.number && b.number) return 1;
        return (a.name || '').localeCompare(b.name || '');
    });
    
    container.innerHTML = `
        <div class="table-responsive">
            <table class="table table-hover align-middle">
                <thead>
                    <tr>
                        <th scope="col" style="width: 80px;">Número</th>
                        <th scope="col">Nome</th>
                        <th scope="col" style="width: 120px;">Abreviação</th>
                        <th scope="col" style="width: 180px;" class="text-end">Ações</th>
                    </tr>
                </thead>
                <tbody>
                    ${sortedPlayers.map(player => `
                        <tr>
                            <td><strong>${player.number || '-'}</strong></td>
                            <td>${player.name || '-'}</td>
                            <td><code>${player.abbreviation || '-'}</code></td>
                            <td class="text-end">
                                <div class="btn-group" role="group">
                                    <button class="btn btn-sm btn-outline-secondary" onclick="openPlayerModal('${player.id}')">Editar</button>
                                    <button class="btn btn-sm btn-outline-danger" onclick="removePlayer('${player.id}')">Remover</button>
                                </div>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

async function addPlayer() {
    const name = document.getElementById('new-player-name').value;
    const number = document.getElementById('new-player-number').value;
    const abbreviation = document.getElementById('new-player-abbreviation').value.toUpperCase();

    if (!name) {
        showAlert('Digite o nome do jogador', 'error', 'Campo Obrigatório');
        return;
    }

    if (abbreviation && abbreviation.length !== 2) {
        showAlert('A abreviação deve ter exatamente 2 letras', 'error', 'Validação');
        return;
    }

    const playerData = {
        name: name,
        number: number ? parseInt(number) : null,
        abbreviation: abbreviation || null
    };

    if (db) {
        try {
            const { addDoc, collection } = window.firebaseFunctions;
            await addDoc(collection(db, 'players'), playerData);
            document.getElementById('new-player-name').value = '';
            document.getElementById('new-player-number').value = '';
            document.getElementById('new-player-abbreviation').value = '';
            showAlert('Jogador adicionado com sucesso!', 'success', 'Sucesso');
        } catch (error) {
            console.error('Erro ao adicionar jogador:', error);
            console.error('Código do erro:', error.code);
            console.error('Mensagem:', error.message);
            
            let errorMsg = 'Erro ao adicionar jogador.';
            if (error.code === 'permission-denied') {
                errorMsg = 'Permissão negada! Verifique as regras de segurança do Firestore e certifique-se de estar logado como admin.';
            } else if (error.code === 'not-found') {
                errorMsg = 'Coleção não encontrada! Certifique-se de que a coleção "players" existe no Firestore.';
            } else {
                errorMsg = `Erro: ${error.message || error.code || 'Erro desconhecido'}. Verifique o console (F12) para mais detalhes.`;
            }
            showAlert(errorMsg, 'error', 'Erro');
        }
    } else {
        players.push({ id: Date.now().toString(), ...playerData });
        document.getElementById('new-player-name').value = '';
        document.getElementById('new-player-number').value = '';
        document.getElementById('new-player-abbreviation').value = '';
        renderPlayers();
    }
}

async function removePlayer(playerId) {
    if (!confirm('Tem certeza que deseja remover este jogador?')) return;

    if (db) {
        try {
            const { deleteDoc, doc } = window.firebaseFunctions;
            await deleteDoc(doc(db, 'players', playerId));
            showAlert('Jogador removido com sucesso!', 'success', 'Sucesso');
        } catch (error) {
            console.error('Erro ao remover jogador:', error);
            showAlert('Erro ao remover jogador. Verifique o console para mais detalhes.', 'error', 'Erro');
        }
    } else {
        players = players.filter(p => p.id !== playerId);
        renderPlayers();
    }
}

async function removeGame(gameId) {
    const game = games.find(g => g.id === gameId);
    if (!game) {
        showAlert('Jogo não encontrado', 'error', 'Erro');
        return;
    }

    const champ = championships.find(c => c.id === game.championship);
    const confirmMessage = `Tem certeza que deseja remover este jogo?\n\nFlamengo vs ${game.opponent}\n${champ?.name || ''} - ${formatGameDateTime(game.date)}\n\n⚠️ Esta ação não pode ser desfeita!`;
    
    if (!confirm(confirmMessage)) return;

    if (db) {
        try {
            const { deleteDoc, doc } = window.firebaseFunctions;
            await deleteDoc(doc(db, 'games', gameId));
            
            // Remover da lista local
            games = games.filter(g => g.id !== gameId);
            
            showAlert('Jogo removido com sucesso!', 'success', 'Sucesso');
            renderAdminGames();
            
            // Atualizar outras views se necessário
            if (document.getElementById('games-view').classList.contains('active')) {
                renderGames();
            }
            if (document.getElementById('ranking-view').classList.contains('active')) {
                calculateRanking();
            }
        } catch (error) {
            console.error('Erro ao remover jogo:', error);
            showAlert('Erro ao remover jogo. Verifique o console para mais detalhes.', 'error', 'Erro');
        }
    } else {
        // Modo offline
        games = games.filter(g => g.id !== gameId);
        showAlert('Jogo removido!', 'success', 'Sucesso');
        renderAdminGames();
        
        // Atualizar outras views se necessário
        if (document.getElementById('games-view').classList.contains('active')) {
            renderGames();
        }
        if (document.getElementById('ranking-view').classList.contains('active')) {
            calculateRanking();
        }
    }
}

async function sendInvite() {
    const email = document.getElementById('invite-email').value;
    const name = document.getElementById('invite-name').value;
    const password = document.getElementById('invite-password').value;
    const role = document.getElementById('invite-role').value;

    if (!email || !name || !password) {
        showAlert('Preencha todos os campos', 'error', '❌ Campos Obrigatórios');
        return;
    }

    // Hash da senha usando bcrypt
    let hashedPassword;
    try {
        const bcryptLib = getBcrypt();
        hashedPassword = bcryptLib.hashSync(password, 10);
    } catch (error) {
        console.error('Erro ao fazer hash da senha:', error);
        showAlert('Erro ao processar senha. Verifique se bcryptjs foi carregado e recarregue a página.', 'error', 'Erro');
        return;
    }

    const userData = {
        email: email,
        name: name,
        password: hashedPassword, // Senha em hash
        isAdmin: role === 'admin',
        invited: true,
        acceptedAt: null, // Será preenchido quando o usuário fizer login pela primeira vez
        createdAt: new Date()
    };

    if (db) {
        try {
            const { setDoc, doc, Timestamp } = window.firebaseFunctions;
            const userId = email.replace(/[^a-zA-Z0-9]/g, '_');
            userData.createdAt = Timestamp.now();
            await setDoc(doc(db, 'users', userId), userData);
            
            document.getElementById('invite-email').value = '';
            document.getElementById('invite-name').value = '';
            document.getElementById('invite-password').value = '';
            document.getElementById('invite-role').value = 'participant';
            showAlert('Convite enviado com sucesso!', 'success', 'Sucesso');
            loadInvites();
        } catch (error) {
            console.error('Erro ao enviar convite:', error);
            showAlert('Erro ao enviar convite. Verifique o console para mais detalhes.', 'error', 'Erro');
        }
    } else {
        showAlert('Convite criado (modo offline)', 'info', 'ℹ️ Informação');
    }
}

async function loadInvites() {
    if (!db) return;
    
    try {
        const { collection, getDocs, query, where } = window.firebaseFunctions;
        const snapshot = await getDocs(query(collection(db, 'users'), where('invited', '==', true)));
        
        const invites = snapshot.docs.map(doc => {
            const data = doc.data();
            let acceptedAt = null;
            if (data.acceptedAt) {
                // Firestore Timestamp tem método toDate()
                if (data.acceptedAt.toDate) {
                    acceptedAt = data.acceptedAt.toDate();
                } else if (data.acceptedAt instanceof Date) {
                    acceptedAt = data.acceptedAt;
                } else if (data.acceptedAt.seconds) {
                    // Timestamp como objeto com seconds
                    acceptedAt = new Date(data.acceptedAt.seconds * 1000);
                } else {
                    acceptedAt = new Date(data.acceptedAt);
                }
            }
            return {
                id: doc.id,
                ...data,
                acceptedAt: acceptedAt
            };
        });

        // Ordenar: não aceitos primeiro, depois aceitos
        invites.sort((a, b) => {
            if (!a.acceptedAt && b.acceptedAt) return -1;
            if (a.acceptedAt && !b.acceptedAt) return 1;
            if (a.acceptedAt && b.acceptedAt) {
                return b.acceptedAt - a.acceptedAt; // Mais recentes primeiro
            }
            return 0;
        });

        const container = document.getElementById('invites-list');
        if (invites.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #666; padding: 40px;">Nenhum convite enviado ainda.</p>';
            return;
        }

        container.innerHTML = invites.map(invite => {
            const isAccepted = invite.acceptedAt !== null;
            const acceptedDate = isAccepted ? invite.acceptedAt.toLocaleString('pt-BR') : null;
            const roleBadge = invite.isAdmin 
                ? '<span class="role-badge admin-badge">👑 Admin</span>' 
                : '<span class="role-badge participant-badge">👤 Participante</span>';
            const statusBadge = isAccepted 
                ? `<span class="status-badge accepted-badge">✅ Aceito em ${acceptedDate}</span>` 
                : '<span class="status-badge pending-badge">⏳ Aguardando aceitação</span>';

            return `
                <div class="invite-card ${isAccepted ? 'accepted' : 'pending'}">
                    <div class="invite-card-content">
                        <div class="invite-card-header">
                            <strong>${invite.name}</strong>
                            ${roleBadge}
                        </div>
                        <div class="invite-card-body">
                            <small class="invite-email">${invite.email}</small>
                            ${statusBadge}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    } catch (error) {
        console.error('Erro ao carregar convites:', error);
    }
}

// Mapeamento de competições da planilha para IDs do sistema
const championshipMapping = {
    'Carioca': 'carioca',
    'Brasileirão': 'brasileirao',
    'Brasileirao': 'brasileirao',
    'Supercopa Rei': 'supercopa',
    'Supercopa': 'supercopa',
    'Recopa': 'recopa',
    'Libertadores': 'libertadores',
    'Copa do Brasil': 'copa_brasil',
    'Copa Betano do Brasil': 'copa_brasil',
    'Mundial': 'mundial',
    'Mundial de Clubes': 'mundial',
    'Club World Cup': 'mundial'
};

let gamesToImport = [];
let playersToImport = [];
let isImportingPlayers = false;

function parseImportData() {
    const text = document.getElementById('import-games-text').value.trim();
    if (!text) {
        showAlert('Por favor, cole os dados da planilha', 'warning', 'Dados Necessários');
        return;
    }

    // Parsear dados (pode ser CSV, TSV ou separado por múltiplos espaços)
    const lines = text.split('\n').filter(line => line.trim());
    const parsedGames = [];

    lines.forEach((line, index) => {
        // Tentar diferentes separadores
        let parts = line.split('\t'); // Tabulação (mais comum do Google Sheets)
        if (parts.length < 5) {
            parts = line.split(','); // CSV
        }
        if (parts.length < 5) {
            parts = line.split(/\s{2,}/); // Múltiplos espaços
        }

        if (parts.length < 5) {
            console.warn(`Linha ${index + 1} ignorada (formato inválido):`, line);
            return;
        }

        // Mapear colunas (assumindo: Data, Hora, Competição, Mandante, Visitante)
        const dateStr = parts[0]?.trim();
        const timeStr = parts[1]?.trim();
        const competition = parts[2]?.trim();
        const homeTeam = parts[3]?.trim();
        const awayTeam = parts[4]?.trim();

        if (!dateStr || !competition) {
            console.warn(`Linha ${index + 1} ignorada (dados incompletos):`, line);
            return;
        }

        // Parsear data (formato DD/MM/YYYY)
        const [day, month, year] = dateStr.split('/');
        if (!day || !month || !year) {
            console.warn(`Linha ${index + 1} ignorada (data inválida):`, dateStr);
            return;
        }

        // Parsear hora (formato HH:MM ou "A definir")
        let hour = 20; // Default
        let minute = 0;
        if (timeStr && timeStr !== 'A definir' && timeStr !== 'a definir') {
            const timeParts = timeStr.split(':');
            if (timeParts.length >= 2) {
                hour = parseInt(timeParts[0]) || 20;
                minute = parseInt(timeParts[1]) || 0;
            }
        }

        // Criar data no timezone do Rio de Janeiro (UTC-3)
        // Formato: YYYY-MM-DDTHH:mm:ss-03:00
        const dateString = `${parseInt(year)}-${String(parseInt(month)).padStart(2, '0')}-${String(parseInt(day)).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00-03:00`;
        const gameDate = new Date(dateString);

        // Determinar adversário (sempre Flamengo vs X ou X vs Flamengo)
        let opponent = '';
        if (homeTeam && homeTeam.toLowerCase().includes('flamengo')) {
            opponent = awayTeam;
        } else if (awayTeam && awayTeam.toLowerCase().includes('flamengo')) {
            opponent = homeTeam;
        } else {
            // Se Flamengo não estiver explícito, assumir que é o primeiro time diferente
            opponent = homeTeam !== 'Flamengo' ? homeTeam : awayTeam;
        }

        // Mapear competição
        const champId = championshipMapping[competition] || competition.toLowerCase().replace(/\s+/g, '_');

        // Determinar mando de campo baseado na posição do Flamengo
        let homeAway = 'mandante'; // Fallback padrão
        if (homeTeam && homeTeam.toLowerCase().includes('flamengo')) {
            homeAway = 'mandante';
        } else if (awayTeam && awayTeam.toLowerCase().includes('flamengo')) {
            homeAway = 'visitante';
        }

        parsedGames.push({
            date: gameDate,
            championship: champId,
            championshipName: competition, // Nome original para criar competição
            opponent: opponent || 'Adversário',
            status: 'upcoming',
            flamengoScore: null,
            opponentScore: null,
            scorers: [],
            location: null, // Opcional, não vem da planilha
            homeAway: homeAway, // Mandante ou visitante
            phase: 'regular', // Fallback para regular
            originalData: line // Para debug
        });
    });

    if (parsedGames.length === 0) {
        showAlert('Nenhum jogo válido encontrado. Verifique o formato dos dados.', 'error', 'Erro de Importação');
        return;
    }

    gamesToImport = parsedGames;
    showImportPreview(parsedGames);
}

function showImportPreview(games) {
    const container = document.getElementById('import-preview');
    
    container.innerHTML = `
        <div style="margin-bottom: 20px;">
            <p><strong>${games.length} jogos encontrados para importar:</strong></p>
        </div>
        <div style="max-height: 400px; overflow-y: auto; border: 1px solid #ddd; border-radius: 8px; padding: 15px;">
            <table style="width: 100%; border-collapse: collapse;">
                <thead>
                    <tr style="background: #f8f9fa; border-bottom: 2px solid #ddd;">
                        <th style="padding: 10px; text-align: left;">Data/Hora</th>
                        <th style="padding: 10px; text-align: left;">Competição</th>
                        <th style="padding: 10px; text-align: left;">Adversário</th>
                    </tr>
                </thead>
                <tbody>
                    ${games.map(game => {
                        const champ = championships.find(c => c.id === game.championship);
                        return `
                            <tr style="border-bottom: 1px solid #eee;">
                                <td style="padding: 8px;">${formatGameDateTime(game.date)}</td>
                                <td style="padding: 8px;">${champ?.name || game.championship}</td>
                                <td style="padding: 8px;">${game.opponent}</td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div>
        <div style="margin-top: 15px; padding: 15px; background: #fff3cd; border-radius: 8px; color: #856404;">
            <strong>⚠️ Atenção:</strong> Jogos com a mesma data e adversário serão atualizados. Novos jogos serão adicionados.
        </div>
    `;

    document.getElementById('import-modal').style.display = 'block';
}

let isImporting = false;

async function confirmImport() {
    if (isImporting) {
        return; // Evitar múltiplos cliques
    }

    if (gamesToImport.length === 0) {
        showAlert('Nenhum jogo para importar', 'warning', 'Nenhum Dado');
        return;
    }

    // Desabilitar botão e fechar modal imediatamente
    isImporting = true;
    const confirmBtn = document.getElementById('confirm-import-btn');
    const cancelBtn = document.getElementById('cancel-import-btn');
    
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '<span class="spinner"></span> Importando...';
    }
    if (cancelBtn) {
        cancelBtn.disabled = true;
    }

    // Fechar modal de preview
    document.getElementById('import-modal').style.display = 'none';

    // Mostrar mensagem na seção de importação
    const statusEl = document.getElementById('import-status');
    statusEl.style.display = 'block';
    statusEl.innerHTML = `
        <div style="padding: 20px; background: #fff3cd; border-radius: 8px; color: #856404; border-left: 4px solid #ffc107;">
            <div style="display: flex; align-items: center; gap: 10px;">
                <div class="spinner" style="width: 20px; height: 20px; border: 3px solid #856404; border-top-color: transparent;"></div>
                <strong>Importando ${gamesToImport.length} jogos...</strong>
            </div>
            <p style="margin-top: 10px; margin-bottom: 0;">Por favor, aguarde. Não feche esta página.</p>
        </div>
    `;

    let imported = 0;
    let updated = 0;
    let errors = 0;

    if (db) {
        try {
            const { addDoc, collection, getDocs, query, where, setDoc, doc, Timestamp } = window.firebaseFunctions;
            
            // Verificar e criar competições que não existem
            const champIds = [...new Set(gamesToImport.map(g => g.championship))];
            const existingChamps = championships.map(c => c.id);
            const missingChamps = champIds.filter(id => !existingChamps.includes(id));
            
            for (const champId of missingChamps) {
                // Criar competição automaticamente
                const gameWithChamp = gamesToImport.find(g => g.championship === champId);
                const displayName = gameWithChamp?.championshipName || 
                    champId.split('_').map(word => 
                        word.charAt(0).toUpperCase() + word.slice(1)
                    ).join(' ');
                
                await setDoc(doc(db, 'championships', champId), {
                    id: champId,
                    name: displayName
                });
                
                // Adicionar à lista local
                championships.push({ id: champId, name: displayName });
            }
            
            if (missingChamps.length > 0) {
                console.log(`Criadas ${missingChamps.length} competições automaticamente`);
            }
            
            for (const game of gamesToImport) {
                try {
                    // Verificar se já existe um jogo com mesma data e adversário
                    const gamesRef = collection(db, 'games');
                    const q = query(
                        gamesRef,
                        where('opponent', '==', game.opponent),
                        where('championship', '==', game.championship)
                    );
                    const snapshot = await getDocs(q);

                    // Remover campos temporários antes de salvar
                    const { championshipName, originalData, ...gameData } = game;
                    gameData.date = Timestamp.fromDate(game.date);

                    if (!snapshot.empty) {
                        // Atualizar jogo existente (pegar o primeiro)
                        const existingDoc = snapshot.docs[0];
                        await setDoc(doc(db, 'games', existingDoc.id), gameData, { merge: true });
                        updated++;
                    } else {
                        // Adicionar novo jogo
                        await addDoc(collection(db, 'games'), gameData);
                        imported++;
                    }
                } catch (error) {
                    console.error('Erro ao importar jogo:', game, error);
                    errors++;
                }
            }

            statusEl.innerHTML = `
                <div style="padding: 20px; background: #d4edda; border-radius: 8px; color: #155724; border-left: 4px solid #28a745;">
                    <strong>✅ Importação concluída com sucesso!</strong><br>
                    <div style="margin-top: 10px;">
                        <strong>${imported}</strong> jogos adicionados<br>
                        <strong>${updated}</strong> jogos atualizados<br>
                        ${errors > 0 ? `<strong style="color: #721c24;">${errors}</strong> erros` : ''}
                    </div>
                </div>
            `;

            // Limpar campos
            document.getElementById('import-games-text').value = '';
            gamesToImport = [];
            
            // Reabilitar botões
            isImporting = false;
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = 'Confirmar Importação';
            }
            if (cancelBtn) {
                cancelBtn.disabled = false;
            }

            // Recarregar lista de jogos e atualizar filtros
            setTimeout(() => {
                renderAdminGames();
                updateChampionshipFilters();
                calculateRanking(); // Atualizar ranking com novos campeonatos
            }, 1000);

        } catch (error) {
            console.error('Erro na importação:', error);
            statusEl.innerHTML = `
                <div style="padding: 20px; background: #f8d7da; border-radius: 8px; color: #721c24; border-left: 4px solid #dc3545;">
                    <strong>❌ Erro na importação:</strong><br>
                    ${error.message}
                </div>
            `;
            isImporting = false;
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = 'Confirmar Importação';
            }
            if (cancelBtn) {
                cancelBtn.disabled = false;
            }
        }
    } else {
        // Modo offline
        gamesToImport.forEach(game => {
            const existing = games.find(g => 
                g.opponent === game.opponent && 
                g.championship === game.championship &&
                Math.abs(new Date(g.date) - game.date) < 86400000 // Mesmo dia
            );

            if (existing) {
                Object.assign(existing, game);
                updated++;
            } else {
                games.push({ id: Date.now().toString() + Math.random(), ...game });
                imported++;
            }
        });

        statusEl.innerHTML = `
            <div style="padding: 20px; background: #d4edda; border-radius: 8px; color: #155724; border-left: 4px solid #28a745;">
                <strong>✅ Importação concluída (modo offline)!</strong><br>
                <div style="margin-top: 10px;">
                    <strong>${imported}</strong> jogos adicionados<br>
                    <strong>${updated}</strong> jogos atualizados
                </div>
            </div>
        `;

        document.getElementById('import-games-text').value = '';
        gamesToImport = [];
        document.getElementById('import-modal').style.display = 'none';
        isImporting = false;
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = 'Confirmar Importação';
        }
        if (cancelBtn) {
            cancelBtn.disabled = false;
        }
        renderAdminGames();
        updateChampionshipFilters();
        calculateRanking();
    }
}

// Importação de Jogadores
function parseImportPlayersData() {
    const text = document.getElementById('import-players-text').value.trim();
    if (!text) {
        showAlert('Por favor, cole os dados da planilha', 'warning', 'Dados Necessários');
        return;
    }

    const lines = text.split('\n').filter(line => line.trim());
    const parsedPlayers = [];

    lines.forEach((line, index) => {
        const trimmedLine = line.trim();
        if (!trimmedLine) return;

        // Tentar diferentes separadores
        let parts = trimmedLine.split('\t'); // Tabulação
        if (parts.length < 2) {
            parts = trimmedLine.split(','); // CSV
        }
        if (parts.length < 2) {
            // Tentar separar por espaços (formato: número nome abreviação)
            parts = trimmedLine.split(/\s+/);
        }

        if (parts.length < 2) {
            console.warn(`Linha ${index + 1} ignorada (formato inválido):`, line);
            return;
        }

        // Mapear colunas: Número, Nome, Abreviação (opcional)
        // Formato esperado: "29 Allan AA" ou "29\tAllan\tAA"
        let numberStr = parts[0]?.trim();
        let name = '';
        let abbreviation = null;

        // Se o primeiro campo é numérico, é o número
        if (numberStr && /^\d+$/.test(numberStr)) {
            // Temos número, nome e possivelmente abreviação
            name = parts[1]?.trim() || '';
            abbreviation = parts[2]?.trim()?.toUpperCase() || null;
        } else {
            // Não tem número, primeiro campo é o nome
            numberStr = null;
            name = parts[0]?.trim() || '';
            abbreviation = parts[1]?.trim()?.toUpperCase() || null;
        }

        if (!name) {
            console.warn(`Linha ${index + 1} ignorada (nome vazio):`, line);
            return;
        }

        // Validar abreviação se fornecida
        if (abbreviation) {
            if (abbreviation.length !== 2 || !/^[A-Z]{2}$/.test(abbreviation)) {
                console.warn(`Linha ${index + 1}: abreviação inválida "${abbreviation}", será ignorada`);
                abbreviation = null;
            }
        }

        parsedPlayers.push({
            number: numberStr ? parseInt(numberStr) : null,
            name: name,
            abbreviation: abbreviation
        });
    });

    if (parsedPlayers.length === 0) {
        showAlert('Nenhum jogador válido encontrado. Verifique o formato dos dados.', 'error', 'Erro de Importação');
        return;
    }

    playersToImport = parsedPlayers;
    showImportPlayersPreview(parsedPlayers);
}

function showImportPlayersPreview(players) {
    const container = document.getElementById('import-players-preview');
    
    container.innerHTML = `
        <div style="margin-bottom: 20px;">
            <p><strong>${players.length} jogadores encontrados para importar:</strong></p>
        </div>
        <div style="max-height: 400px; overflow-y: auto; border: 1px solid #ddd; border-radius: 8px; padding: 15px;">
            <table style="width: 100%; border-collapse: collapse;">
                <thead>
                    <tr style="background: #f8f9fa; border-bottom: 2px solid #ddd;">
                        <th style="padding: 10px; text-align: left;">Número</th>
                        <th style="padding: 10px; text-align: left;">Nome</th>
                        <th style="padding: 10px; text-align: left;">Abreviação</th>
                    </tr>
                </thead>
                <tbody>
                    ${players.map(player => `
                        <tr style="border-bottom: 1px solid #eee;">
                            <td style="padding: 8px;">${player.number || '-'}</td>
                            <td style="padding: 8px;">${player.name}</td>
                            <td style="padding: 8px;">${player.abbreviation || '-'}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
        <div style="margin-top: 15px; padding: 15px; background: #fff3cd; border-radius: 8px; color: #856404;">
            <strong>⚠️ Atenção:</strong> Jogadores com o mesmo número serão atualizados. Novos jogadores serão adicionados.
        </div>
    `;

    document.getElementById('import-players-modal').style.display = 'block';
}

async function confirmImportPlayers() {
    if (isImportingPlayers) {
        return;
    }

    if (playersToImport.length === 0) {
        showAlert('Nenhum jogador para importar', 'warning', 'Nenhum Dado');
        return;
    }

    isImportingPlayers = true;
    const confirmBtn = document.getElementById('confirm-import-players-btn');
    const cancelBtn = document.getElementById('cancel-import-players-btn');
    
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '<span class="spinner"></span> Importando...';
    }
    if (cancelBtn) {
        cancelBtn.disabled = true;
    }

    document.getElementById('import-players-modal').style.display = 'none';

    const statusEl = document.getElementById('import-players-status');
    statusEl.style.display = 'block';
    statusEl.innerHTML = `
        <div style="padding: 20px; background: #fff3cd; border-radius: 8px; color: #856404; border-left: 4px solid #ffc107;">
            <div style="display: flex; align-items: center; gap: 10px;">
                <div class="spinner" style="width: 20px; height: 20px; border: 3px solid #856404; border-top-color: transparent;"></div>
                <strong>Importando ${playersToImport.length} jogadores...</strong>
            </div>
            <p style="margin-top: 10px; margin-bottom: 0;">Por favor, aguarde. Não feche esta página.</p>
        </div>
    `;

    let imported = 0;
    let updated = 0;
    let errors = 0;

    if (db) {
        try {
            const { addDoc, collection, getDocs, query, where, setDoc, doc } = window.firebaseFunctions;
            
            const errorDetails = [];
            
            for (let i = 0; i < playersToImport.length; i++) {
                const player = playersToImport[i];
                try {
                    // Verificar se já existe jogador com mesmo número OU mesmo nome
                    let existingDoc = null;
                    const playersRef = collection(db, 'players');
                    
                    // Primeiro, tentar encontrar por número (se houver)
                    if (player.number) {
                        try {
                            const qByNumber = query(playersRef, where('number', '==', player.number));
                            const snapshotByNumber = await getDocs(qByNumber);
                            if (!snapshotByNumber.empty) {
                                existingDoc = snapshotByNumber.docs[0];
                            }
                        } catch (queryError) {
                            console.warn(`Erro ao buscar por número para jogador ${i + 1}:`, queryError);
                        }
                    }
                    
                    // Se não encontrou por número, tentar por nome (case-insensitive)
                    if (!existingDoc && player.name) {
                        try {
                            const allPlayersSnapshot = await getDocs(playersRef);
                            const matchingDoc = allPlayersSnapshot.docs.find(doc => {
                                const data = doc.data();
                                return data.name && data.name.toLowerCase() === player.name.toLowerCase();
                            });
                            if (matchingDoc) {
                                existingDoc = matchingDoc;
                            }
                        } catch (queryError) {
                            console.warn(`Erro ao buscar por nome para jogador ${i + 1}:`, queryError);
                        }
                    }

                    if (existingDoc) {
                        // Atualizar jogador existente
                        await setDoc(doc(db, 'players', existingDoc.id), player, { merge: true });
                        updated++;
                    } else {
                        // Adicionar novo jogador
                        await addDoc(collection(db, 'players'), player);
                        imported++;
                    }
                } catch (error) {
                    const errorMsg = `Jogador ${i + 1} (${player.name || 'sem nome'}): ${error.message || error.code || 'Erro desconhecido'}`;
                    console.error('Erro ao importar jogador:', player, error);
                    console.error('Código do erro:', error.code);
                    console.error('Mensagem:', error.message);
                    errorDetails.push(errorMsg);
                    errors++;
                }
            }
            
            // Se houver erros, mostrar detalhes
            if (errors > 0 && errorDetails.length > 0) {
                console.error('Detalhes dos erros:', errorDetails);
            }

            let statusMessage = '';
            if (errors === 0) {
                statusMessage = `
                    <div style="padding: 20px; background: #d4edda; border-radius: 8px; color: #155724; border-left: 4px solid #28a745;">
                        <strong>✅ Importação concluída com sucesso!</strong><br>
                        <div style="margin-top: 10px;">
                            <strong>${imported}</strong> jogadores adicionados<br>
                            <strong>${updated}</strong> jogadores atualizados
                        </div>
                    </div>
                `;
            } else {
                statusMessage = `
                    <div style="padding: 20px; background: #fff3cd; border-radius: 8px; color: #856404; border-left: 4px solid #ffc107;">
                        <strong>⚠️ Importação concluída com erros</strong><br>
                        <div style="margin-top: 10px;">
                            <strong>${imported}</strong> jogadores adicionados<br>
                            <strong>${updated}</strong> jogadores atualizados<br>
                            <strong style="color: #721c24;">${errors}</strong> erros
                        </div>
                        <div style="margin-top: 15px; padding: 10px; background: #f8d7da; border-radius: 6px; font-size: 12px;">
                            <strong>Possíveis causas:</strong><br>
                            • Verifique as regras de segurança do Firestore<br>
                            • Certifique-se de que a coleção "players" existe<br>
                            • Verifique o console do navegador (F12) para mais detalhes
                        </div>
                    </div>
                `;
            }
            
            statusEl.innerHTML = statusMessage;

            document.getElementById('import-players-text').value = '';
            playersToImport = [];
            isImportingPlayers = false;
            
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = 'Confirmar Importação';
            }
            if (cancelBtn) {
                cancelBtn.disabled = false;
            }

        } catch (error) {
            console.error('Erro na importação:', error);
            statusEl.innerHTML = `
                <div style="padding: 20px; background: #f8d7da; border-radius: 8px; color: #721c24; border-left: 4px solid #dc3545;">
                    <strong>❌ Erro na importação:</strong><br>
                    ${error.message}
                </div>
            `;
            isImportingPlayers = false;
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = 'Confirmar Importação';
            }
            if (cancelBtn) {
                cancelBtn.disabled = false;
            }
        }
    } else {
        // Modo offline
        playersToImport.forEach(player => {
            const existing = players.find(p => p.number === player.number);
            if (existing) {
                Object.assign(existing, player);
                updated++;
            } else {
                players.push({ id: Date.now().toString() + Math.random(), ...player });
                imported++;
            }
        });

        statusEl.innerHTML = `
            <div style="padding: 20px; background: #d4edda; border-radius: 8px; color: #155724; border-left: 4px solid #28a745;">
                <strong>✅ Importação concluída (modo offline)!</strong><br>
                <div style="margin-top: 10px;">
                    <strong>${imported}</strong> jogadores adicionados<br>
                    <strong>${updated}</strong> jogadores atualizados
                </div>
            </div>
        `;

        document.getElementById('import-players-text').value = '';
        playersToImport = [];
        isImportingPlayers = false;
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = 'Confirmar Importação';
        }
        if (cancelBtn) {
            cancelBtn.disabled = false;
        }
        renderPlayers();
    }
}

let currentPlayerId = null;

function openPlayerModal(playerId = null) {
    currentPlayerId = playerId;
    const player = playerId ? players.find(p => p.id === playerId) : null;
    
    document.getElementById('player-modal-title').textContent = player ? 'Editar Jogador' : 'Adicionar Jogador';
    
    if (player) {
        document.getElementById('edit-player-number').value = player.number || '';
        document.getElementById('edit-player-name').value = player.name || '';
        document.getElementById('edit-player-abbreviation').value = player.abbreviation || '';
    } else {
        document.getElementById('edit-player-number').value = '';
        document.getElementById('edit-player-name').value = '';
        document.getElementById('edit-player-abbreviation').value = '';
    }
    
    document.getElementById('player-modal').style.display = 'block';
}

async function savePlayerEdit() {
    const number = document.getElementById('edit-player-number').value;
    const name = document.getElementById('edit-player-name').value;
    const abbreviation = document.getElementById('edit-player-abbreviation').value.toUpperCase();

    if (!name) {
        showAlert('Digite o nome do jogador', 'error', 'Campo Obrigatório');
        return;
    }

    if (abbreviation && abbreviation.length !== 2) {
        showAlert('A abreviação deve ter exatamente 2 letras', 'error', 'Validação');
        return;
    }

    const playerData = {
        name: name,
        number: number ? parseInt(number) : null,
        abbreviation: abbreviation || null
    };

    if (db) {
        try {
            const { setDoc, doc, addDoc, collection } = window.firebaseFunctions;
            
            if (currentPlayerId) {
                await setDoc(doc(db, 'players', currentPlayerId), playerData, { merge: true });
                showAlert('Jogador atualizado com sucesso!', 'success', 'Sucesso');
            } else {
                await addDoc(collection(db, 'players'), playerData);
                showAlert('Jogador adicionado com sucesso!', 'success', 'Sucesso');
            }
            
            document.getElementById('player-modal').style.display = 'none';
            currentPlayerId = null;
        } catch (error) {
            console.error('Erro ao salvar jogador:', error);
            showAlert('Erro ao salvar jogador. Verifique o console para mais detalhes.', 'error', 'Erro');
        }
    } else {
        if (currentPlayerId) {
            const index = players.findIndex(p => p.id === currentPlayerId);
            if (index >= 0) {
                players[index] = { ...players[index], ...playerData };
            }
        } else {
            players.push({ id: Date.now().toString(), ...playerData });
        }
        document.getElementById('player-modal').style.display = 'none';
        currentPlayerId = null;
        renderPlayers();
    }
}

// Animação moderna do banner
let bannerAnimation = null;
let bannerAnimationFrame = null;

function initBannerAnimation() {
    const canvas = document.getElementById('banner-animation');
    if (!canvas) return;
    
    const header = document.querySelector('header');
    if (!header) return;
    
    // Configurar canvas
    const resizeCanvas = () => {
        canvas.width = header.offsetWidth;
        canvas.height = header.offsetHeight;
    };
    
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    // Partículas para animação
    class Particle {
        constructor() {
            this.reset();
        }
        
        reset() {
            this.x = Math.random() * canvas.width;
            this.y = Math.random() * canvas.height;
            this.size = Math.random() * 3 + 1;
            this.speedX = (Math.random() - 0.5) * 0.5;
            this.speedY = (Math.random() - 0.5) * 0.5;
            this.opacity = Math.random() * 0.3 + 0.1;
            this.life = Math.random() * 100 + 50;
            this.maxLife = this.life;
        }
        
        update() {
            this.x += this.speedX;
            this.y += this.speedY;
            this.life--;
            
            // Resetar se sair da tela ou vida acabou
            if (this.x < 0 || this.x > canvas.width || 
                this.y < 0 || this.y > canvas.height || 
                this.life <= 0) {
                this.reset();
            }
        }
        
        draw() {
            ctx.save();
            ctx.globalAlpha = this.opacity * (this.life / this.maxLife);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
            ctx.fill();
            
            // Brilho suave
            ctx.shadowBlur = 10;
            ctx.shadowColor = 'rgba(255, 255, 255, 0.8)';
            ctx.fill();
            ctx.restore();
        }
    }
    
    // Ondas para efeito de movimento
    class Wave {
        constructor(amplitude, frequency, speed, yOffset) {
            this.amplitude = amplitude;
            this.frequency = frequency;
            this.speed = speed;
            this.yOffset = yOffset;
            this.time = 0;
        }
        
        update() {
            this.time += this.speed;
        }
        
        draw() {
            ctx.save();
            ctx.strokeStyle = `rgba(255, 255, 255, 0.015)`; // Reduzida de 0.05 para 0.015
            ctx.lineWidth = 1; // Reduzida de 2 para 1
            ctx.beginPath();
            
            for (let x = 0; x < canvas.width; x += 2) {
                const y = this.yOffset + Math.sin((x * this.frequency + this.time) * 0.01) * this.amplitude;
                if (x === 0) {
                    ctx.moveTo(x, y);
                } else {
                    ctx.lineTo(x, y);
                }
            }
            
            ctx.stroke();
            ctx.restore();
        }
    }
    
    // Criar partículas
    const particles = [];
    const particleCount = 30;
    for (let i = 0; i < particleCount; i++) {
        particles.push(new Particle());
    }
    
    // Criar ondas
    const waves = [
        new Wave(15, 0.02, 0.5, canvas.height * 0.3),
        new Wave(20, 0.015, -0.3, canvas.height * 0.7),
        new Wave(10, 0.025, 0.4, canvas.height * 0.5)
    ];
    
    // Função de animação
    function animate() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        // Desenhar ondas
        waves.forEach(wave => {
            wave.update();
            wave.draw();
        });
        
        // Atualizar e desenhar partículas
        particles.forEach(particle => {
            particle.update();
            particle.draw();
        });
        
        // Conectar partículas próximas
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1;
        for (let i = 0; i < particles.length; i++) {
            for (let j = i + 1; j < particles.length; j++) {
                const dx = particles[i].x - particles[j].x;
                const dy = particles[i].y - particles[j].y;
                const distance = Math.sqrt(dx * dx + dy * dy);
                
                if (distance < 100) {
                    ctx.globalAlpha = (1 - distance / 100) * 0.3;
                    ctx.beginPath();
                    ctx.moveTo(particles[i].x, particles[i].y);
                    ctx.lineTo(particles[j].x, particles[j].y);
                    ctx.stroke();
                }
            }
        }
        ctx.globalAlpha = 1;
        
        bannerAnimationFrame = requestAnimationFrame(animate);
    }
    
    // Iniciar animação
    animate();
    
    // Limpar animação quando necessário
    bannerAnimation = {
        stop: () => {
            if (bannerAnimationFrame) {
                cancelAnimationFrame(bannerAnimationFrame);
            }
        }
    };
}

// Função para inicializar indicadores de scroll horizontal
function initScrollIndicators() {
    // Elementos com scroll horizontal
    const scrollContainers = [
        { element: document.getElementById('main-nav'), selector: '#main-nav' },
        { element: document.querySelector('.admin-tabs'), selector: '.admin-tabs' },
        { element: document.getElementById('ranking-table-container'), selector: '#ranking-table-container' },
        { element: document.querySelector('#players-list .table-responsive'), selector: '#players-list .table-responsive' }
    ];

    scrollContainers.forEach(({ element, selector }) => {
        if (!element) return;

        // Remover indicadores existentes se houver
        const existingIndicators = element.querySelectorAll('.scroll-indicator') || 
                                   element.parentElement?.querySelectorAll('.scroll-indicator');
        if (existingIndicators && existingIndicators.length > 0) {
            existingIndicators.forEach(ind => ind.remove());
        }

        // Verificar se há scroll horizontal
        const hasHorizontalScroll = element.scrollWidth > element.clientWidth;
        
        if (hasHorizontalScroll) {
            // Garantir que o elemento tenha position relative para o absolute funcionar
            if (getComputedStyle(element).position === 'static') {
                element.style.position = 'relative';
            }
            
            // Criar wrapper se não existir (para posicionar indicador fora do scroll)
            let wrapper = element.parentElement;
            if (!wrapper || !wrapper.classList.contains('scroll-wrapper')) {
                // Criar wrapper ao redor do elemento
                wrapper = document.createElement('div');
                wrapper.className = 'scroll-wrapper';
                wrapper.style.position = 'relative';
                element.parentNode.insertBefore(wrapper, element);
                wrapper.appendChild(element);
            }
            
            // Criar indicador para direita
            const indicatorRight = document.createElement('div');
            indicatorRight.className = 'scroll-indicator scroll-indicator-right visible';
            indicatorRight.innerHTML = '';
            
            // Criar indicador para esquerda
            const indicatorLeft = document.createElement('div');
            indicatorLeft.className = 'scroll-indicator scroll-indicator-left';
            indicatorLeft.innerHTML = '';
            
            // Adicionar evento de clique para scroll suave (direita)
            indicatorRight.addEventListener('click', () => {
                const scrollAmount = window.innerWidth / 2; // Meia tela
                element.scrollBy({
                    left: scrollAmount,
                    behavior: 'smooth'
                });
            });

            // Adicionar evento de clique para scroll suave (esquerda)
            indicatorLeft.addEventListener('click', () => {
                const scrollAmount = window.innerWidth / 2; // Meia tela
                element.scrollBy({
                    left: -scrollAmount,
                    behavior: 'smooth'
                });
            });

            // Adicionar ao wrapper (não ao elemento que faz scroll)
            wrapper.appendChild(indicatorRight);
            wrapper.appendChild(indicatorLeft);

            // Função para atualizar visibilidade dos indicadores
            const updateIndicators = () => {
                const isAtStart = element.scrollLeft <= 10;
                const isAtEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 10;
                
                // Indicador esquerdo
                indicatorLeft.style.opacity = isAtStart ? '0' : '1';
                indicatorLeft.style.pointerEvents = isAtStart ? 'none' : 'auto';
                
                // Indicador direito
                indicatorRight.style.opacity = isAtEnd ? '0' : '1';
                indicatorRight.style.pointerEvents = isAtEnd ? 'none' : 'auto';
            };

            element.addEventListener('scroll', updateIndicators);
            updateIndicators();

            // Atualizar ao redimensionar
            let resizeTimeout;
            const handleResize = () => {
                clearTimeout(resizeTimeout);
                resizeTimeout = setTimeout(() => {
                    const stillHasScroll = element.scrollWidth > element.clientWidth;
                    indicatorRight.style.display = stillHasScroll ? 'flex' : 'none';
                    indicatorLeft.style.display = stillHasScroll ? 'flex' : 'none';
                    updateIndicators();
                }, 250);
            };
            
            window.addEventListener('resize', handleResize);
            
            // Observar mudanças no conteúdo para atualizar indicadores
            const observer = new MutationObserver(() => {
                setTimeout(() => {
                    const stillHasScroll = element.scrollWidth > element.clientWidth;
                    indicatorRight.style.display = stillHasScroll ? 'flex' : 'none';
                    indicatorLeft.style.display = stillHasScroll ? 'flex' : 'none';
                    updateIndicators();
                }, 100);
            });
            
            observer.observe(element, { childList: true, subtree: true });
        }
    });
}

// Funções de Perfil
function renderProfile() {
    if (!currentUser) return;
    
    document.getElementById('profile-name').textContent = currentUser.name || 'N/A';
    document.getElementById('profile-email').textContent = currentUser.email || 'N/A';
    document.getElementById('profile-role').textContent = currentUser.isAdmin ? '👑 Administrador' : '👤 Participante';
}

async function changePassword() {
    if (!currentUser || !db) {
        showAlert('Erro: usuário não autenticado', 'error', 'Erro de Autenticação');
        return;
    }
    
    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-password').value;
    const errorEl = document.getElementById('change-password-error');
    
    // Validações
    if (!currentPassword || !newPassword || !confirmPassword) {
        errorEl.textContent = 'Preencha todos os campos';
        errorEl.style.display = 'block';
        return;
    }
    
    if (newPassword !== confirmPassword) {
        errorEl.textContent = 'As senhas não coincidem';
        errorEl.style.display = 'block';
        return;
    }
    
    if (newPassword.length < 4) {
        errorEl.textContent = 'A nova senha deve ter pelo menos 4 caracteres';
        errorEl.style.display = 'block';
        return;
    }
    
    try {
        const { collection, getDocs, query, where, setDoc, doc } = window.firebaseFunctions;
        
        // Buscar usuário atual no Firestore para verificar senha atual
        const userDoc = await getDocs(query(collection(db, 'users'), where('email', '==', currentUser.email)));
        if (userDoc.empty) {
            errorEl.textContent = 'Usuário não encontrado';
            errorEl.style.display = 'block';
            return;
        }
        
        const userData = userDoc.docs[0].data();
        const userId = userDoc.docs[0].id;
        
        // Verificar senha atual
        const bcryptLib = getBcrypt();
        let passwordValid = false;
        
        if (userData.password) {
            if (userData.password.startsWith('$2a$') || userData.password.startsWith('$2b$')) {
                passwordValid = bcryptLib.compareSync(currentPassword, userData.password);
            } else {
                // Senha antiga em texto plano
                passwordValid = userData.password === currentPassword;
            }
        }
        
        if (!passwordValid) {
            errorEl.textContent = 'Senha atual incorreta';
            errorEl.style.display = 'block';
            return;
        }
        
        // Hash da nova senha
        const hashedPassword = bcryptLib.hashSync(newPassword, 10);
        
        // Atualizar senha no Firestore
        await setDoc(doc(db, 'users', userId), {
            password: hashedPassword
        }, { merge: true });
        
        showAlert('Senha alterada com sucesso!', 'success', 'Sucesso');
        document.getElementById('change-password-modal').style.display = 'none';
        document.getElementById('current-password').value = '';
        document.getElementById('new-password').value = '';
        document.getElementById('confirm-password').value = '';
        errorEl.style.display = 'none';
        
    } catch (error) {
        console.error('Erro ao alterar senha:', error);
        errorEl.textContent = 'Erro ao alterar senha. Tente novamente.';
        errorEl.style.display = 'block';
    }
}

// Funções de Admin - Gerenciar Usuários
async function loadUsers() {
    if (!db || !currentUser?.isAdmin) return;
    
    try {
        const { collection, getDocs } = window.firebaseFunctions;
        const snapshot = await getDocs(collection(db, 'users'));
        
        const usersList = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
        
        // Ordenar: admins primeiro, depois por nome
        usersList.sort((a, b) => {
            if (a.isAdmin && !b.isAdmin) return -1;
            if (!a.isAdmin && b.isAdmin) return 1;
            return (a.name || '').localeCompare(b.name || '');
        });
        
        const container = document.getElementById('users-list');
        if (usersList.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #666; padding: 40px;">Nenhum usuário encontrado.</p>';
            return;
        }
        
        container.innerHTML = usersList.map(user => {
            const roleBadge = user.isAdmin 
                ? '<span class="role-badge admin-badge">👑 Admin</span>' 
                : '<span class="role-badge participant-badge">👤 Participante</span>';
            
            const acceptedBadge = user.acceptedAt 
                ? `<span class="status-badge accepted-badge">✅ Aceito</span>` 
                : '<span class="status-badge pending-badge">⏳ Pendente</span>';
            
            return `
                <div class="invite-card ${user.acceptedAt ? 'accepted' : 'pending'}" style="margin-bottom: 15px;">
                    <div class="invite-card-content">
                        <div class="invite-card-header">
                            <strong>${user.name || 'Sem nome'}</strong>
                            ${roleBadge}
                        </div>
                        <div class="invite-card-body">
                            <small class="invite-email">${user.email || 'Sem email'}</small>
                            ${acceptedBadge}
                        </div>
                        <div style="margin-top: 10px; display: flex; gap: 10px; flex-wrap: wrap;">
                            <button class="btn btn-secondary btn-small" onclick="window.openResetPasswordModal('${user.id}', '${user.name || user.email}')">
                                🔑 Resetar Senha
                            </button>
                            ${!user.isAdmin ? `
                                <button class="btn btn-danger btn-small" onclick="window.openDeleteUserModal('${user.id}', '${(user.name || user.email).replace(/'/g, "\\'")}')">
                                    🗑️ Deletar Participante
                                </button>
                            ` : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    } catch (error) {
        console.error('Erro ao carregar usuários:', error);
        document.getElementById('users-list').innerHTML = '<p style="color: red;">Erro ao carregar usuários.</p>';
    }
}

window.resetPasswordUserId = null;
window.deleteUserId = null;

function openResetPasswordModal(userId, userName) {
    window.resetPasswordUserId = userId;
    document.getElementById('reset-password-title').textContent = `Resetar Senha - ${userName}`;
    document.getElementById('reset-password-info').textContent = `Defina uma nova senha temporária para ${userName}. O usuário poderá alterá-la depois no seu perfil.`;
    document.getElementById('reset-password-new').value = '';
    document.getElementById('reset-password-confirm').value = '';
    document.getElementById('reset-password-error').style.display = 'none';
    document.getElementById('reset-password-modal').style.display = 'block';
}

async function resetUserPassword() {
    if (!currentUser?.isAdmin || !db || !window.resetPasswordUserId) {
        showAlert('Erro: operação não autorizada', 'error', 'Acesso Negado');
        return;
    }
    
    const newPassword = document.getElementById('reset-password-new').value;
    const confirmPassword = document.getElementById('reset-password-confirm').value;
    const errorEl = document.getElementById('reset-password-error');
    
    // Validações
    if (!newPassword || !confirmPassword) {
        errorEl.textContent = 'Preencha todos os campos';
        errorEl.style.display = 'block';
        return;
    }
    
    if (newPassword !== confirmPassword) {
        errorEl.textContent = 'As senhas não coincidem';
        errorEl.style.display = 'block';
        return;
    }
    
    if (newPassword.length < 4) {
        errorEl.textContent = 'A senha deve ter pelo menos 4 caracteres';
        errorEl.style.display = 'block';
        return;
    }
    
    try {
        const bcryptLib = getBcrypt();
        const hashedPassword = bcryptLib.hashSync(newPassword, 10);
        
        const { setDoc, doc } = window.firebaseFunctions;
        await setDoc(doc(db, 'users', window.resetPasswordUserId), {
            password: hashedPassword
        }, { merge: true });
        
        showAlert('Senha resetada com sucesso!', 'success', 'Sucesso');
        document.getElementById('reset-password-modal').style.display = 'none';
        document.getElementById('reset-password-new').value = '';
        document.getElementById('reset-password-confirm').value = '';
        errorEl.style.display = 'none';
        window.resetPasswordUserId = null;
        
        // Recarregar lista de usuários
        loadUsers();
        
    } catch (error) {
        console.error('Erro ao resetar senha:', error);
        errorEl.textContent = 'Erro ao resetar senha. Tente novamente.';
        errorEl.style.display = 'block';
    }
}

function openDeleteUserModal(userId, userName) {
    window.deleteUserId = userId;
    document.getElementById('delete-user-title').textContent = `Deletar Participante - ${userName}`;
    document.getElementById('delete-user-info').textContent = `Tem certeza que deseja deletar o participante "${userName}"? Esta ação é irreversível e irá deletar todos os palpites deste participante.`;
    document.getElementById('delete-user-error').style.display = 'none';
    document.getElementById('delete-user-modal').style.display = 'block';
}

async function deleteUser() {
    if (!currentUser?.isAdmin || !db || !window.deleteUserId) {
        showAlert('Erro: operação não autorizada', 'error', 'Acesso Negado');
        return;
    }
    
    const userId = window.deleteUserId;
    const errorEl = document.getElementById('delete-user-error');
    
    try {
        const { collection, getDocs, doc, deleteDoc, query, where } = window.firebaseFunctions;
        
        // 1. Deletar todos os palpites do usuário
        const betsQuery = query(collection(db, 'bets'), where('userId', '==', userId));
        const betsSnapshot = await getDocs(betsQuery);
        
        const deletePromises = [];
        betsSnapshot.forEach(betDoc => {
            deletePromises.push(deleteDoc(doc(db, 'bets', betDoc.id)));
        });
        
        await Promise.all(deletePromises);
        console.log(`[deleteUser] ${deletePromises.length} palpites deletados para o usuário ${userId}`);
        
        // 2. Deletar o usuário
        await deleteDoc(doc(db, 'users', userId));
        console.log(`[deleteUser] Usuário ${userId} deletado com sucesso`);
        
        // Fechar modal
        document.getElementById('delete-user-modal').style.display = 'none';
        window.deleteUserId = null;
        
        // Recarregar lista de usuários
        await loadUsers();
        
        // Mostrar mensagem de sucesso
        showAlert(
            `O participante e todos os seus palpites foram deletados com sucesso.`,
            'success',
            'Participante Deletado'
        );
    } catch (error) {
        console.error('Erro ao deletar usuário:', error);
        errorEl.textContent = `Erro ao deletar participante: ${error.message}`;
        errorEl.style.display = 'block';
    }
}

// Expor funções globalmente
window.openBetModal = openBetModal;
window.openGameModal = openGameModal;
window.removePlayer = removePlayer;
window.openPlayerModal = openPlayerModal;
window.removeGame = removeGame;
window.openParticipantCharts = openParticipantCharts;
window.openResetPasswordModal = openResetPasswordModal;
window.openDeleteUserModal = openDeleteUserModal;
window.deleteUser = deleteUser;
window.toggleBetAccordion = toggleBetAccordion;