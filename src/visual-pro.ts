import {
  doc,
  firestore,
  getDoc,
  serverTimestamp,
  setDoc,
} from './firebase'
import { escapeHtml } from './html'

export type VisualProThemeId =
  | 'padrao'
  | 'led-terminal'
  | 'cockpit-noturno'
  | 'painel-itapemirim'
  | 'telemetria-obd'
  | 'transcol-classico'
  | 'frota-es'
  | 'terceira-ponte'
  | 'convento-penha'
  | 'praia-camburi'
  | 'cyberpunk-vitoria'
  | 'tokyo-expresso'
  | 'aurora-boreal'
  | 'meia-noite-amoled'
  | 'vapor-rodovia'
  | 'executivo-nordico'
  | 'papel-jornal'
  | 'azul-oceano-claro'
  | 'garagem-diesel'
  | 'floresta-atlantico'
  | 'ouro-imperial'

export type VisualProCategory = 'all' | 'cabine' | 'frota' | 'noturno' | 'claros' | 'especiais'

interface ThemeCssTokens {
  bgPrimary: string
  bgCard: string
  bgElevated: string
  bgSidebar: string
  bgTopbar: string
  accent: string
  accentContrast: string
  accentSoft: string
  textMain: string
  textMuted: string
  border: string
  fontDisplay: string
  fontMono: string
  colorScheme: 'light' | 'dark'
}

export interface VisualProTheme {
  id: VisualProThemeId
  name: string
  subtitle: string
  description: string
  category: Exclude<VisualProCategory, 'all'>
  categoryLabel: string
  isPro: boolean
  shaderIndex: number
  previewPattern: 'classic' | 'led' | 'grid' | 'waves' | 'horizon' | 'rain' | 'minimal'
  fontLabel: string
  sampleText: string
  swatches: [string, string, string, string]
  tokens: ThemeCssTokens
}

export const VISUAL_PRO_STORAGE_KEY = 'expresso_visual_pro'
export const ACTIVE_THEME_STORAGE_KEY = 'expresso_tema_ativo'
export const STRIPE_PAYMENT_LINK = 'https://buy.stripe.com/00wbJ30KtcVwbp769Q5gc00'

const GOOGLE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Bricolage+Grotesque:wght@600;700&family=Cinzel:wght@600;700&family=DM+Sans:wght@500;700&family=IBM+Plex+Mono:wght@500;600&family=JetBrains+Mono:wght@400;600;700&family=Manrope:wght@500;600;700&family=Outfit:wght@500;600;700&family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@500;600;700&family=Rajdhani:wght@600;700&family=Share+Tech+Mono&family=Urbanist:wght@500;600;700&display=swap'

const CATEGORY_TABS: ReadonlyArray<{ id: VisualProCategory; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'cabine', label: 'Cabine & LED' },
  { id: 'frota', label: 'Frota & ES' },
  { id: 'noturno', label: 'Noturno & Neon' },
  { id: 'claros', label: 'Claros' },
  { id: 'especiais', label: 'Especiais & Retrô' },
]

export const VISUAL_PRO_THEMES: readonly VisualProTheme[] = [
  {
    id: 'padrao',
    name: 'Padrão',
    subtitle: 'Visual clássico limpo',
    description: 'Interface original do Expresso Horizonte com alternância de modo claro e escuro.',
    category: 'claros',
    categoryLabel: 'Claro',
    isPro: false,
    shaderIndex: 0,
    previewPattern: 'classic',
    fontLabel: 'TikTok Sans',
    sampleText: '506 · T. Laranjeiras / T. Carapina',
    swatches: ['#102b3c', '#f5f7f8', '#e9a43a', '#2e9b71'],
    tokens: {
      bgPrimary: '#f5f7f8',
      bgCard: '#ffffff',
      bgElevated: '#f8fafb',
      bgSidebar: '#102b3c',
      bgTopbar: 'rgba(255, 255, 255, 0.94)',
      accent: '#173c50',
      accentContrast: '#ffffff',
      accentSoft: 'rgba(233, 164, 58, 0.14)',
      textMain: '#172a3a',
      textMuted: '#5d737d',
      border: '#e5ebed',
      fontDisplay: "'TikTok Sans', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'light',
    },
  },
  {
    id: 'led-terminal',
    name: '1. Painel LED Terminal',
    subtitle: 'Letreiro eletrônico Mobitec / Dimelthoz',
    description: 'Preto profundo com matriz âmbar de alta leitura, grade LED e scanlines sutis.',
    category: 'cabine',
    categoryLabel: 'Cabine & LED',
    isPro: true,
    shaderIndex: 1,
    previewPattern: 'led',
    fontLabel: 'Share Tech Mono + JetBrains Mono',
    sampleText: 'LINHA 501 · JACARAIPE VIA CARAPINA',
    swatches: ['#07080a', '#111418', '#ff9e00', '#fff1d6'],
    tokens: {
      bgPrimary: '#07080a',
      bgCard: 'rgba(16, 19, 24, 0.94)',
      bgElevated: 'rgba(24, 28, 36, 0.96)',
      bgSidebar: 'rgba(10, 12, 15, 0.97)',
      bgTopbar: 'rgba(9, 11, 14, 0.92)',
      accent: '#ff9e00',
      accentContrast: '#07080a',
      accentSoft: 'rgba(255, 158, 0, 0.16)',
      textMain: '#fff1d6',
      textMuted: '#f0b85c',
      border: '#473314',
      fontDisplay: "'Share Tech Mono', 'JetBrains Mono', monospace",
      fontMono: "'JetBrains Mono', 'Share Tech Mono', monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'cockpit-noturno',
    name: '2. Cabine Noturna / Cockpit',
    subtitle: 'Conforto visual no OMSI 2 à noite',
    description: 'Preto fosco antirreflexo com indicadores em esmeralda suave e alertas em vermelho painel.',
    category: 'cabine',
    categoryLabel: 'Cabine & LED',
    isPro: true,
    shaderIndex: 2,
    previewPattern: 'grid',
    fontLabel: 'Outfit + JetBrains Mono',
    sampleText: 'RPM 1.450 · PRESSÃO AR 8.4 BAR',
    swatches: ['#0b0d10', '#13171d', '#10b981', '#ef4444'],
    tokens: {
      bgPrimary: '#0b0d10',
      bgCard: 'rgba(18, 22, 28, 0.94)',
      bgElevated: 'rgba(25, 31, 39, 0.97)',
      bgSidebar: 'rgba(12, 15, 20, 0.98)',
      bgTopbar: 'rgba(12, 15, 19, 0.92)',
      accent: '#10b981',
      accentContrast: '#051a12',
      accentSoft: 'rgba(16, 185, 129, 0.16)',
      textMain: '#eefcf6',
      textMuted: '#8bd8bd',
      border: '#26383e',
      fontDisplay: "'Outfit', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'painel-itapemirim',
    name: '3. Painel Rodoviário Clássico',
    subtitle: 'Faixas refletivas e amarelo estrada',
    description: 'Grafite rodoviário com tipografia condensada forte e destaques em amarelo ouro de alta visibilidade.',
    category: 'cabine',
    categoryLabel: 'Cabine & LED',
    isPro: true,
    shaderIndex: 3,
    previewPattern: 'horizon',
    fontLabel: 'Barlow Condensed + IBM Plex Mono',
    sampleText: 'BR-101 SUL · SERVIÇO RODOVIÁRIO',
    swatches: ['#121316', '#1c1f24', '#facc15', '#e2e8f0'],
    tokens: {
      bgPrimary: '#121316',
      bgCard: 'rgba(26, 28, 33, 0.94)',
      bgElevated: 'rgba(35, 38, 45, 0.97)',
      bgSidebar: 'rgba(16, 17, 20, 0.98)',
      bgTopbar: 'rgba(18, 19, 22, 0.92)',
      accent: '#facc15',
      accentContrast: '#141102',
      accentSoft: 'rgba(250, 204, 21, 0.16)',
      textMain: '#f8fafc',
      textMuted: '#fde68a',
      border: '#443f23',
      fontDisplay: "'Barlow Condensed', 'DM Sans', sans-serif",
      fontMono: "'IBM Plex Mono', 'JetBrains Mono', monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'telemetria-obd',
    name: '4. Telemetria & Tacógrafo',
    subtitle: 'Instrumentação técnica em tempo real',
    description: 'Azul técnico escuro com grade milimetrada, fonte monoespaçada e ondas de osciloscópio.',
    category: 'cabine',
    categoryLabel: 'Cabine & LED',
    isPro: true,
    shaderIndex: 4,
    previewPattern: 'grid',
    fontLabel: 'IBM Plex Mono',
    sampleText: 'TACÓGRAFO · 62 KM/H · INTERVALO OK',
    swatches: ['#07111a', '#0d1d2b', '#38bdf8', '#22c55e'],
    tokens: {
      bgPrimary: '#07111a',
      bgCard: 'rgba(11, 25, 38, 0.94)',
      bgElevated: 'rgba(17, 36, 54, 0.97)',
      bgSidebar: 'rgba(8, 18, 28, 0.98)',
      bgTopbar: 'rgba(7, 17, 26, 0.92)',
      accent: '#38bdf8',
      accentContrast: '#031521',
      accentSoft: 'rgba(56, 189, 248, 0.16)',
      textMain: '#ebf8ff',
      textMuted: '#8ad8fb',
      border: '#1f4461',
      fontDisplay: "'IBM Plex Mono', monospace",
      fontMono: "'IBM Plex Mono', monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'transcol-classico',
    name: '5. Clássico Transcol ES',
    subtitle: 'Identidade visual oficial da frota',
    description: 'Azul institucional, branco gelo e ciano sobre ondas geométricas fluidas em baixa opacidade.',
    category: 'frota',
    categoryLabel: 'Frota & ES',
    isPro: true,
    shaderIndex: 5,
    previewPattern: 'waves',
    fontLabel: 'Plus Jakarta Sans',
    sampleText: 'GVBus · Terminal Itaparica / Campo Grande',
    swatches: ['#004aad', '#00a8e8', '#f2f7fc', '#ffffff'],
    tokens: {
      bgPrimary: '#f2f7fc',
      bgCard: 'rgba(255, 255, 255, 0.95)',
      bgElevated: 'rgba(241, 247, 255, 0.98)',
      bgSidebar: '#003580',
      bgTopbar: 'rgba(255, 255, 255, 0.92)',
      accent: '#004aad',
      accentContrast: '#ffffff',
      accentSoft: 'rgba(0, 168, 232, 0.14)',
      textMain: '#0b2242',
      textMuted: '#2e527d',
      border: '#c7dbf3',
      fontDisplay: "'Plus Jakarta Sans', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'light',
    },
  },
  {
    id: 'frota-es',
    name: '6. Frota Santa Zita / Praia Sol',
    subtitle: 'Pintura metálica das operadoras ES',
    description: 'Gradiente metálico escuro com acentos em turquesa e dourado e linhas de rota animadas.',
    category: 'frota',
    categoryLabel: 'Frota & ES',
    isPro: true,
    shaderIndex: 6,
    previewPattern: 'waves',
    fontLabel: 'Rajdhani + Plus Jakarta Sans',
    sampleText: 'SANTA ZITA · PRAIA SOL · EXPRESSO ES',
    swatches: ['#091218', '#11222c', '#14b8a6', '#eab308'],
    tokens: {
      bgPrimary: '#091218',
      bgCard: 'rgba(14, 28, 37, 0.94)',
      bgElevated: 'rgba(20, 39, 51, 0.97)',
      bgSidebar: 'rgba(8, 19, 26, 0.98)',
      bgTopbar: 'rgba(10, 21, 29, 0.92)',
      accent: '#14b8a6',
      accentContrast: '#041c19',
      accentSoft: 'rgba(234, 179, 8, 0.18)',
      textMain: '#f0fdfa',
      textMuted: '#99e2d8',
      border: '#214754',
      fontDisplay: "'Rajdhani', 'Plus Jakarta Sans', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'terceira-ponte',
    name: '7. Terceira Ponte Crepúsculo',
    subtitle: 'Travessia Vitória / Vila Velha ao entardecer',
    description: 'Azul-marinho crepúsculo com brilho alaranjado do pôr do sol e cabos estaiados em GLSL.',
    category: 'frota',
    categoryLabel: 'Frota & ES',
    isPro: true,
    shaderIndex: 7,
    previewPattern: 'horizon',
    fontLabel: 'Manrope + JetBrains Mono',
    sampleText: '500 · T. VILA VELHA / T. ITACIBÁ',
    swatches: ['#0c1428', '#162340', '#fb923c', '#60a5fa'],
    tokens: {
      bgPrimary: '#0c1428',
      bgCard: 'rgba(19, 29, 54, 0.94)',
      bgElevated: 'rgba(27, 40, 72, 0.97)',
      bgSidebar: 'rgba(11, 18, 36, 0.98)',
      bgTopbar: 'rgba(12, 20, 40, 0.92)',
      accent: '#fb923c',
      accentContrast: '#1c0c02',
      accentSoft: 'rgba(251, 146, 60, 0.17)',
      textMain: '#f8fafc',
      textMuted: '#fdba74',
      border: '#314472',
      fontDisplay: "'Manrope', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'convento-penha',
    name: '8. Espírito Santo Bandeira',
    subtitle: 'Trabalha e Confia · Azul, Branco e Rosa',
    description: 'Interface clara inspirada na bandeira capixaba com azul celeste, rosa suave e auroras sutis.',
    category: 'frota',
    categoryLabel: 'Frota & ES',
    isPro: true,
    shaderIndex: 8,
    previewPattern: 'waves',
    fontLabel: 'Plus Jakarta Sans',
    sampleText: 'CONVENTO DA PENHA · LINHA 508',
    swatches: ['#f6f8fb', '#ffffff', '#1d6fe8', '#e14d86'],
    tokens: {
      bgPrimary: '#f6f8fb',
      bgCard: 'rgba(255, 255, 255, 0.95)',
      bgElevated: 'rgba(247, 249, 253, 0.98)',
      bgSidebar: '#153a6e',
      bgTopbar: 'rgba(255, 255, 255, 0.92)',
      accent: '#1d6fe8',
      accentContrast: '#ffffff',
      accentSoft: 'rgba(225, 77, 134, 0.13)',
      textMain: '#13243f',
      textMuted: '#475c7a',
      border: '#d6e1f2',
      fontDisplay: "'Plus Jakarta Sans', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'light',
    },
  },
  {
    id: 'praia-camburi',
    name: '9. Brisa de Camburi',
    subtitle: 'Orla clara e solar de Vitória',
    description: 'Fundo areia claro aconchegante com azul-marinho oceano, coral solar e ondas de maré calmas.',
    category: 'frota',
    categoryLabel: 'Frota & ES',
    isPro: true,
    shaderIndex: 9,
    previewPattern: 'waves',
    fontLabel: 'Bricolage Grotesque + DM Sans',
    sampleText: '505 · ORLA DE CAMBURI / T. LARANJEIRAS',
    swatches: ['#f7f6f1', '#ffffff', '#0284c7', '#ea580c'],
    tokens: {
      bgPrimary: '#f7f6f1',
      bgCard: 'rgba(255, 255, 255, 0.95)',
      bgElevated: 'rgba(249, 247, 240, 0.98)',
      bgSidebar: '#0b3b54',
      bgTopbar: 'rgba(255, 253, 248, 0.92)',
      accent: '#0284c7',
      accentContrast: '#ffffff',
      accentSoft: 'rgba(234, 88, 12, 0.12)',
      textMain: '#162d3a',
      textMuted: '#496573',
      border: '#dfd9cc',
      fontDisplay: "'Bricolage Grotesque', 'DM Sans', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'light',
    },
  },
  {
    id: 'cyberpunk-vitoria',
    name: '10. Cyberpunk Vitória Chuvoso',
    subtitle: 'Neon urbano & chuva no para-brisa',
    description: 'Roxo-azulado noturno, bordas luminosas em ciano e magenta e reflexos de chuva em GLSL.',
    category: 'noturno',
    categoryLabel: 'Noturno & Neon',
    isPro: true,
    shaderIndex: 10,
    previewPattern: 'rain',
    fontLabel: 'Outfit + JetBrains Mono',
    sampleText: 'TERCEIRA PONTE · NEON RAIN MODE',
    swatches: ['#0a0818', '#151230', '#00f0ff', '#ff2e93'],
    tokens: {
      bgPrimary: '#0a0818',
      bgCard: 'rgba(20, 17, 44, 0.93)',
      bgElevated: 'rgba(29, 25, 62, 0.96)',
      bgSidebar: 'rgba(12, 10, 28, 0.97)',
      bgTopbar: 'rgba(13, 11, 31, 0.92)',
      accent: '#00f0ff',
      accentContrast: '#070615',
      accentSoft: 'rgba(255, 46, 147, 0.18)',
      textMain: '#f6f3ff',
      textMuted: '#c8b8ff',
      border: '#443280',
      fontDisplay: "'Outfit', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'tokyo-expresso',
    name: '11. Expresso Noturno Shinjuku',
    subtitle: 'Asfalto molhado e faróis carmesim',
    description: 'Índigo abissal com acentos em carmesim vibrante, branco lunar e rastros de faróis noturnos.',
    category: 'noturno',
    categoryLabel: 'Noturno & Neon',
    isPro: true,
    shaderIndex: 11,
    previewPattern: 'rain',
    fontLabel: 'Urbanist + JetBrains Mono',
    sampleText: 'CORUJÃO 01:40 · EXPRESSO METROPOLITANO',
    swatches: ['#0b0c18', '#15172b', '#ff3b6b', '#f8fafc'],
    tokens: {
      bgPrimary: '#0b0c18',
      bgCard: 'rgba(19, 21, 40, 0.94)',
      bgElevated: 'rgba(28, 31, 56, 0.97)',
      bgSidebar: 'rgba(12, 13, 26, 0.98)',
      bgTopbar: 'rgba(12, 14, 28, 0.92)',
      accent: '#ff3b6b',
      accentContrast: '#ffffff',
      accentSoft: 'rgba(255, 59, 107, 0.17)',
      textMain: '#f8fafc',
      textMuted: '#fda4af',
      border: '#3b2b4d',
      fontDisplay: "'Urbanist', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'aurora-boreal',
    name: '12. Aurora Boreal Polar',
    subtitle: 'Cortinas de luz esmeralda e violeta',
    description: 'Fundo verde-petróleo noturno com faixas fluidas de aurora boreal e leitura suave para turnos longos.',
    category: 'noturno',
    categoryLabel: 'Noturno & Neon',
    isPro: true,
    shaderIndex: 12,
    previewPattern: 'waves',
    fontLabel: 'Manrope + JetBrains Mono',
    sampleText: 'TURNO MADRUGADA · OPERAÇÃO SILENCIOSA',
    swatches: ['#041316', '#0a2228', '#34d399', '#a78bfa'],
    tokens: {
      bgPrimary: '#041316',
      bgCard: 'rgba(9, 29, 34, 0.94)',
      bgElevated: 'rgba(14, 41, 48, 0.97)',
      bgSidebar: 'rgba(6, 20, 24, 0.98)',
      bgTopbar: 'rgba(5, 18, 22, 0.92)',
      accent: '#34d399',
      accentContrast: '#032016',
      accentSoft: 'rgba(167, 139, 250, 0.16)',
      textMain: '#ecfdf5',
      textMuted: '#a7f3d0',
      border: '#1c4d54',
      fontDisplay: "'Manrope', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'meia-noite-amoled',
    name: '13. Preto AMOLED Economia',
    subtitle: 'Preto absoluto para monitores OLED',
    description: 'Preto puro #000000 com bordas discretas, branco nítido e brilho estelar minimalista.',
    category: 'noturno',
    categoryLabel: 'Noturno & Neon',
    isPro: true,
    shaderIndex: 13,
    previewPattern: 'minimal',
    fontLabel: 'DM Sans + JetBrains Mono',
    sampleText: 'MODO OLED · MÁXIMO CONTRASTE',
    swatches: ['#000000', '#0d0f14', '#60a5fa', '#ffffff'],
    tokens: {
      bgPrimary: '#000000',
      bgCard: 'rgba(12, 14, 18, 0.96)',
      bgElevated: 'rgba(20, 23, 30, 0.98)',
      bgSidebar: '#050608',
      bgTopbar: 'rgba(5, 6, 8, 0.94)',
      accent: '#60a5fa',
      accentContrast: '#031226',
      accentSoft: 'rgba(96, 165, 250, 0.16)',
      textMain: '#ffffff',
      textMuted: '#bfdbfe',
      border: '#262b36',
      fontDisplay: "'DM Sans', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'vapor-rodovia',
    name: '14. Sunset Rodovia 80s',
    subtitle: 'Horizonte retrô coral & violeta',
    description: 'Estética synthwave elegante em roxo escuro com sol segmentado dourado-coral em GLSL.',
    category: 'noturno',
    categoryLabel: 'Noturno & Neon',
    isPro: true,
    shaderIndex: 14,
    previewPattern: 'horizon',
    fontLabel: 'Outfit + JetBrains Mono',
    sampleText: 'RODOVIA DO SOL · VIAGEM 18:15',
    swatches: ['#140b24', '#22123c', '#ff7b54', '#f43f5e'],
    tokens: {
      bgPrimary: '#140b24',
      bgCard: 'rgba(30, 17, 52, 0.94)',
      bgElevated: 'rgba(42, 24, 72, 0.97)',
      bgSidebar: 'rgba(18, 9, 34, 0.98)',
      bgTopbar: 'rgba(20, 11, 36, 0.92)',
      accent: '#ff7b54',
      accentContrast: '#1f0802',
      accentSoft: 'rgba(244, 63, 94, 0.18)',
      textMain: '#fff4f0',
      textMuted: '#fdbba7',
      border: '#54307c',
      fontDisplay: "'Outfit', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'executivo-nordico',
    name: '15. Executivo Escandinavo',
    subtitle: 'Minimalismo limpo de sala de controle',
    description: 'Cinza-pedra suave com tipografia geométrica nítida e verde-pinho institucional de alto contraste.',
    category: 'claros',
    categoryLabel: 'Claro',
    isPro: true,
    shaderIndex: 15,
    previewPattern: 'minimal',
    fontLabel: 'Manrope + IBM Plex Mono',
    sampleText: 'QUADRO GERAL · PONTUALIDADE 98.4%',
    swatches: ['#f4f5f6', '#ffffff', '#15803d', '#18181b'],
    tokens: {
      bgPrimary: '#f4f5f6',
      bgCard: 'rgba(255, 255, 255, 0.96)',
      bgElevated: 'rgba(249, 250, 251, 0.99)',
      bgSidebar: '#18181b',
      bgTopbar: 'rgba(255, 255, 255, 0.92)',
      accent: '#15803d',
      accentContrast: '#ffffff',
      accentSoft: 'rgba(21, 128, 61, 0.12)',
      textMain: '#18181b',
      textMuted: '#52525b',
      border: '#d4d4d8',
      fontDisplay: "'Manrope', 'Segoe UI', sans-serif",
      fontMono: "'IBM Plex Mono', Consolas, monospace",
      colorScheme: 'light',
    },
  },
  {
    id: 'papel-jornal',
    name: '16. Diário de Bordo Editorial',
    subtitle: 'Papel creme & tinta carimbo',
    description: 'Inspirado nas antigas planilhas impressas de garagem, com serifa clássica e vermelho carimbo.',
    category: 'claros',
    categoryLabel: 'Claro',
    isPro: true,
    shaderIndex: 16,
    previewPattern: 'minimal',
    fontLabel: 'Playfair Display + DM Sans',
    sampleText: 'LIVRO DE OCORRÊNCIAS · FOLHA 042',
    swatches: ['#f7f3ea', '#fffdf8', '#b91c1c', '#1c1917'],
    tokens: {
      bgPrimary: '#f7f3ea',
      bgCard: 'rgba(255, 253, 248, 0.96)',
      bgElevated: 'rgba(249, 244, 234, 0.98)',
      bgSidebar: '#29211d',
      bgTopbar: 'rgba(252, 249, 242, 0.93)',
      accent: '#b91c1c',
      accentContrast: '#ffffff',
      accentSoft: 'rgba(185, 28, 28, 0.11)',
      textMain: '#1c1917',
      textMuted: '#57534e',
      border: '#dfd6c5',
      fontDisplay: "'DM Sans', 'Segoe UI', sans-serif",
      fontMono: "'IBM Plex Mono', Consolas, monospace",
      colorScheme: 'light',
    },
  },
  {
    id: 'azul-oceano-claro',
    name: '17. Marítimo Cristal',
    subtitle: 'Baía de Vitória sob luz do dia',
    description: 'Gelo cristalino com refrações aquáticas em GLSL e botões em turquesa profundo de alta nitidez.',
    category: 'claros',
    categoryLabel: 'Claro',
    isPro: true,
    shaderIndex: 17,
    previewPattern: 'waves',
    fontLabel: 'Plus Jakarta Sans',
    sampleText: '520 · T. CARAPINA / PRAIA DO SUÁ',
    swatches: ['#eff8fb', '#ffffff', '#0f766e', '#0369a1'],
    tokens: {
      bgPrimary: '#eff8fb',
      bgCard: 'rgba(255, 255, 255, 0.95)',
      bgElevated: 'rgba(240, 250, 253, 0.98)',
      bgSidebar: '#0c4a6e',
      bgTopbar: 'rgba(248, 253, 255, 0.92)',
      accent: '#0f766e',
      accentContrast: '#ffffff',
      accentSoft: 'rgba(15, 118, 110, 0.12)',
      textMain: '#0f2936',
      textMuted: '#3b6273',
      border: '#c2e1eb',
      fontDisplay: "'Plus Jakarta Sans', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'light',
    },
  },
  {
    id: 'garagem-diesel',
    name: '18. Garagem Diesel & Bronze',
    subtitle: 'Oficina pesada & cobre industrial',
    description: 'Ferro escuro aquecido com acentos em bronze, tipografia industrial e faíscas lentas em GLSL.',
    category: 'especiais',
    categoryLabel: 'Especiais & Retrô',
    isPro: true,
    shaderIndex: 18,
    previewPattern: 'led',
    fontLabel: 'Barlow Condensed + IBM Plex Mono',
    sampleText: 'GARAGEM CARAPINA · BOX 04 MANUTENÇÃO',
    swatches: ['#14100d', '#211a15', '#f59e0b', '#fbbf24'],
    tokens: {
      bgPrimary: '#14100d',
      bgCard: 'rgba(31, 24, 19, 0.94)',
      bgElevated: 'rgba(42, 33, 26, 0.97)',
      bgSidebar: 'rgba(18, 13, 10, 0.98)',
      bgTopbar: 'rgba(20, 16, 13, 0.92)',
      accent: '#f59e0b',
      accentContrast: '#1c1102',
      accentSoft: 'rgba(245, 158, 11, 0.17)',
      textMain: '#fef3c7',
      textMuted: '#f3c677',
      border: '#523b24',
      fontDisplay: "'Barlow Condensed', 'DM Sans', sans-serif",
      fontMono: "'IBM Plex Mono', monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'floresta-atlantico',
    name: '19. Mata Atlântica / Mestre Álvaro',
    subtitle: 'Verde serra capixaba & luz filtrada',
    description: 'Musgo profundo e descansado aos olhos com acentos verde-folha e partículas luminosas suaves.',
    category: 'especiais',
    categoryLabel: 'Especiais & Retrô',
    isPro: true,
    shaderIndex: 19,
    previewPattern: 'minimal',
    fontLabel: 'DM Sans + JetBrains Mono',
    sampleText: 'SERRA SEDE · MESTRE ÁLVARO',
    swatches: ['#08140e', '#10241a', '#4ade80', '#eab308'],
    tokens: {
      bgPrimary: '#08140e',
      bgCard: 'rgba(14, 33, 23, 0.94)',
      bgElevated: 'rgba(20, 46, 32, 0.97)',
      bgSidebar: 'rgba(7, 18, 12, 0.98)',
      bgTopbar: 'rgba(8, 20, 14, 0.92)',
      accent: '#4ade80',
      accentContrast: '#04210f',
      accentSoft: 'rgba(74, 222, 128, 0.16)',
      textMain: '#f0fdf4',
      textMuted: '#a7f3c0',
      border: '#25543a',
      fontDisplay: "'DM Sans', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'ouro-imperial',
    name: '20. Leito Executivo Ouro',
    subtitle: 'Acabamento VIP ônix & champanhe',
    description: 'Preto ônix sofisticado com reflexos dourados suaves, detalhes marfim e presença executiva.',
    category: 'especiais',
    categoryLabel: 'Especiais & Retrô',
    isPro: true,
    shaderIndex: 20,
    previewPattern: 'horizon',
    fontLabel: 'Cinzel + Manrope',
    sampleText: 'SERVIÇO LEITO VIP · DIRETORIA',
    swatches: ['#0c0b0e', '#18161c', '#e5b84b', '#fef9eb'],
    tokens: {
      bgPrimary: '#0c0b0e',
      bgCard: 'rgba(22, 20, 27, 0.94)',
      bgElevated: 'rgba(32, 29, 39, 0.97)',
      bgSidebar: 'rgba(10, 9, 12, 0.98)',
      bgTopbar: 'rgba(12, 11, 14, 0.93)',
      accent: '#e5b84b',
      accentContrast: '#171102',
      accentSoft: 'rgba(229, 184, 75, 0.17)',
      textMain: '#fef9eb',
      textMuted: '#edd494',
      border: '#524424',
      fontDisplay: "'Manrope', 'Cinzel', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
]

const VERTEX_SHADER_SOURCE = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const FRAGMENT_SHADER_SOURCE = `
precision mediump float;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_theme;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution.xy, vec2(1.0));
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = vec2(uv.x * aspect, uv.y);

  vec3 col = vec3(0.03, 0.035, 0.045);

  if (u_theme < 1.5) {
    // 1. Painel LED Terminal
    col = vec3(0.027, 0.031, 0.039);
    vec2 cell = fract(gl_FragCoord.xy / 10.0) - 0.5;
    float dotMask = smoothstep(0.32, 0.12, length(cell));
    float scanline = 0.5 + 0.5 * sin(gl_FragCoord.y * 0.45 - u_time * 1.4);
    float pulse = 0.5 + 0.5 * sin(uv.x * 3.0 + uv.y * 2.0 - u_time * 0.4);
    float cornerGlow = exp(-2.2 * length(uv - vec2(0.85, 0.85))) + 0.7 * exp(-2.5 * length(uv - vec2(0.15, 0.15)));
    vec3 amber = vec3(1.0, 0.62, 0.0);
    col += amber * dotMask * (0.02 + 0.018 * scanline + 0.025 * pulse);
    col += amber * cornerGlow * 0.08;
  } else if (u_theme < 2.5) {
    // 2. Cabine Noturna / Cockpit
    col = vec3(0.043, 0.051, 0.063);
    float breathe = 0.85 + 0.15 * sin(u_time * 0.45);
    float emeraldGlow = exp(-2.3 * length(uv - vec2(0.24, 0.22)));
    float redGlow = exp(-2.8 * length(uv - vec2(0.82, 0.78)));
    float grid = smoothstep(0.97, 1.0, abs(sin(p.x * 14.0))) + smoothstep(0.97, 1.0, abs(sin(p.y * 14.0)));
    col += vec3(0.06, 0.72, 0.50) * emeraldGlow * 0.11 * breathe;
    col += vec3(0.93, 0.27, 0.27) * redGlow * 0.075 * breathe;
    col += vec3(0.08, 0.18, 0.16) * grid * 0.045;
  } else if (u_theme < 3.5) {
    // 3. Painel Rodoviário Clássico
    col = vec3(0.071, 0.075, 0.086);
    float stripe1 = exp(-30.0 * abs(fract(p.x * 0.45 - p.y * 0.45 - u_time * 0.03) - 0.5));
    float stripe2 = exp(-36.0 * abs(fract(p.x * 0.45 - p.y * 0.45 - 0.18 - u_time * 0.03) - 0.5));
    float glow = exp(-2.2 * length(uv - vec2(0.82, 0.18)));
    col += vec3(0.98, 0.80, 0.08) * (stripe1 * 0.07 + glow * 0.08);
    col += vec3(0.80, 0.85, 0.90) * stripe2 * 0.035;
  } else if (u_theme < 4.5) {
    // 4. Telemetria & Tacógrafo
    col = vec3(0.027, 0.067, 0.102);
    float grid = smoothstep(0.96, 1.0, abs(sin(p.x * 18.0))) + smoothstep(0.96, 1.0, abs(sin(p.y * 18.0)));
    float wave1 = exp(-28.0 * abs(uv.y - (0.55 + 0.08 * sin(p.x * 4.5 - u_time * 1.1))));
    float wave2 = exp(-34.0 * abs(uv.y - (0.35 + 0.05 * cos(p.x * 6.0 + u_time * 0.8))));
    col += vec3(0.07, 0.22, 0.34) * grid * 0.055;
    col += vec3(0.22, 0.74, 0.97) * wave1 * 0.10;
    col += vec3(0.13, 0.77, 0.37) * wave2 * 0.08;
  } else if (u_theme < 5.5) {
    // 5. Clássico Transcol ES
    col = vec3(0.949, 0.969, 0.988);
    float w1 = sin(p.x * 2.8 + u_time * 0.35) * 0.12 + 0.62;
    float w2 = sin(p.x * 2.1 - u_time * 0.25 + 1.4) * 0.14 + 0.34;
    float band1 = exp(-16.0 * abs(uv.y - w1));
    float band2 = exp(-12.0 * abs(uv.y - w2));
    float fillBelow = smoothstep(w2 + 0.15, w2 - 0.25, uv.y) * 0.055;
    col = mix(col, vec3(0.0, 0.29, 0.68), band1 * 0.09 + fillBelow);
    col = mix(col, vec3(0.0, 0.66, 0.91), band2 * 0.08);
  } else if (u_theme < 6.5) {
    // 6. Frota Santa Zita / Praia Sol
    col = mix(vec3(0.035, 0.071, 0.094), vec3(0.059, 0.118, 0.149), uv.y);
    float lane1 = exp(-35.0 * abs(fract(p.x * 0.55 - p.y * 0.35 - u_time * 0.035) - 0.5));
    float lane2 = exp(-42.0 * abs(fract(p.x * 0.35 + p.y * 0.45 + u_time * 0.025) - 0.5));
    vec2 gId = floor(p * 7.5);
    vec2 gUv = fract(p * 7.5) - 0.5;
    float rnd = hash21(gId);
    float drift = sin(u_time * (0.4 + rnd) + rnd * 6.28) * 0.2;
    float spark = smoothstep(0.09, 0.01, length(gUv - vec2(drift, -drift))) * step(0.74, rnd);
    vec3 teal = vec3(0.078, 0.722, 0.651);
    vec3 gold = vec3(0.918, 0.702, 0.031);
    col += teal * lane1 * 0.09;
    col += gold * lane2 * 0.055;
    col += mix(teal, gold, rnd) * spark * 0.22;
  } else if (u_theme < 7.5) {
    // 7. Terceira Ponte Crepúsculo
    col = mix(vec3(0.047, 0.078, 0.157), vec3(0.094, 0.125, 0.235), uv.y);
    float sunset = exp(-2.3 * length(uv - vec2(0.78, 0.22)));
    float cable1 = exp(-40.0 * abs(uv.y - (0.85 - abs(uv.x - 0.35) * 0.9)));
    float cable2 = exp(-40.0 * abs(uv.y - (0.85 - abs(uv.x - 0.68) * 0.9)));
    float shimmer = 0.7 + 0.3 * sin(p.x * 10.0 + u_time * 0.8);
    col += vec3(0.98, 0.57, 0.24) * sunset * 0.13;
    col += vec3(0.38, 0.65, 0.98) * (cable1 + cable2) * 0.07 * shimmer;
  } else if (u_theme < 8.5) {
    // 8. Espírito Santo Bandeira
    col = vec3(0.965, 0.973, 0.984);
    float rib1 = exp(-14.0 * abs(uv.y - (0.68 + 0.08 * sin(p.x * 2.2 + u_time * 0.28))));
    float rib2 = exp(-14.0 * abs(uv.y - (0.34 + 0.08 * cos(p.x * 2.0 - u_time * 0.24))));
    col = mix(col, vec3(0.11, 0.44, 0.91), rib1 * 0.08);
    col = mix(col, vec3(0.88, 0.30, 0.53), rib2 * 0.075);
  } else if (u_theme < 9.5) {
    // 9. Brisa de Camburi
    col = vec3(0.969, 0.965, 0.945);
    float tide1 = exp(-15.0 * abs(uv.y - (0.30 + 0.06 * sin(p.x * 3.0 + u_time * 0.4))));
    float tide2 = exp(-18.0 * abs(uv.y - (0.18 + 0.05 * cos(p.x * 2.4 - u_time * 0.35))));
    float sun = exp(-2.5 * length(uv - vec2(0.84, 0.84)));
    col = mix(col, vec3(0.01, 0.52, 0.78), (tide1 + tide2) * 0.085);
    col = mix(col, vec3(0.92, 0.35, 0.05), sun * 0.055);
  } else if (u_theme < 10.5) {
    // 10. Cyberpunk Vitória Chuvoso
    col = mix(vec3(0.039, 0.031, 0.094), vec3(0.078, 0.055, 0.173), uv.y);
    float cyanBokeh = exp(-2.4 * length(uv - vec2(0.18 + 0.04 * sin(u_time * 0.2), 0.72)));
    float magentaBokeh = exp(-2.2 * length(uv - vec2(0.84, 0.28 + 0.04 * cos(u_time * 0.22))));
    col += vec3(0.0, 0.94, 1.0) * cyanBokeh * 0.11;
    col += vec3(1.0, 0.18, 0.58) * magentaBokeh * 0.11;
    vec2 rainCoord = vec2(p.x * 26.0 + p.y * 3.5, p.y * 4.5);
    vec2 rainId = floor(rainCoord);
    float rainRnd = hash21(rainId);
    float dropY = fract(uv.y * 3.2 + u_time * (0.35 + rainRnd * 0.45) + rainRnd * 5.0);
    float dropX = abs(fract(rainCoord.x) - 0.5);
    float streak = smoothstep(0.11, 0.0, dropX) * smoothstep(0.0, 0.25, dropY) * smoothstep(0.95, 0.4, dropY) * step(0.55, rainRnd);
    vec3 streakColor = mix(vec3(0.0, 0.94, 1.0), vec3(1.0, 0.18, 0.58), step(0.78, rainRnd));
    col += streakColor * streak * 0.14;
  } else if (u_theme < 11.5) {
    // 11. Expresso Noturno Shinjuku
    col = vec3(0.043, 0.047, 0.094);
    float streak1 = exp(-35.0 * abs(uv.y - 0.26)) * (0.5 + 0.5 * sin(p.x * 2.5 - u_time * 1.4));
    float streak2 = exp(-35.0 * abs(uv.y - 0.74)) * (0.5 + 0.5 * cos(p.x * 2.0 + u_time * 1.2));
    float crimsonGlow = exp(-2.5 * length(uv - vec2(0.22, 0.78)));
    col += vec3(1.0, 0.23, 0.42) * (streak1 * 0.10 + crimsonGlow * 0.10);
    col += vec3(0.92, 0.96, 1.0) * streak2 * 0.07;
  } else if (u_theme < 12.5) {
    // 12. Aurora Boreal Polar
    col = vec3(0.016, 0.075, 0.086);
    float curtain1 = exp(-12.0 * abs(uv.y - (0.62 + 0.15 * sin(p.x * 2.1 + u_time * 0.28))));
    float curtain2 = exp(-10.0 * abs(uv.y - (0.45 + 0.14 * cos(p.x * 1.7 - u_time * 0.22))));
    col += vec3(0.20, 0.83, 0.60) * curtain1 * 0.12;
    col += vec3(0.65, 0.55, 0.98) * curtain2 * 0.10;
  } else if (u_theme < 13.5) {
    // 13. Preto AMOLED Economia
    col = vec3(0.0, 0.0, 0.0);
    vec2 gId = floor(p * 11.0);
    vec2 gUv = fract(p * 11.0) - 0.5;
    float rnd = hash21(gId);
    float twinkle = 0.5 + 0.5 * sin(u_time * 0.7 + rnd * 10.0);
    float star = smoothstep(0.06, 0.01, length(gUv)) * step(0.84, rnd) * twinkle;
    col += vec3(0.38, 0.65, 0.98) * star * 0.16;
  } else if (u_theme < 14.5) {
    // 14. Sunset Rodovia 80s
    col = mix(vec3(0.078, 0.043, 0.141), vec3(0.141, 0.071, 0.235), uv.y);
    float sunDist = length(vec2((uv.x - 0.75) * aspect, uv.y - 0.55));
    float sun = smoothstep(0.26, 0.24, sunDist);
    float bars = step(0.30, fract(uv.y * 18.0 - u_time * 0.08));
    col += mix(vec3(1.0, 0.48, 0.33), vec3(0.96, 0.25, 0.37), uv.y) * sun * bars * 0.14;
  } else if (u_theme < 15.5) {
    // 15. Executivo Escandinavo
    col = vec3(0.957, 0.961, 0.965);
    float light1 = exp(-2.2 * length(uv - vec2(0.18, 0.82)));
    float light2 = exp(-2.4 * length(uv - vec2(0.86, 0.18)));
    col = mix(col, vec3(0.08, 0.50, 0.24), light1 * 0.045);
    col = mix(col, vec3(0.85, 0.88, 0.90), light2 * 0.20);
  } else if (u_theme < 16.5) {
    // 16. Diário de Bordo Editorial
    col = vec3(0.969, 0.953, 0.918);
    float grain = (hash21(floor(gl_FragCoord.xy * 0.5)) - 0.5) * 0.015;
    float edge = length(uv - 0.5);
    col += grain;
    col = mix(col, vec3(0.91, 0.87, 0.79), smoothstep(0.35, 0.85, edge) * 0.35);
  } else if (u_theme < 17.5) {
    // 17. Marítimo Cristal
    col = vec3(0.937, 0.973, 0.984);
    float c1 = 0.5 + 0.5 * sin(p.x * 5.0 + u_time * 0.45 + sin(p.y * 4.0));
    float c2 = 0.5 + 0.5 * cos(p.y * 5.5 - u_time * 0.38 + cos(p.x * 3.5));
    float caustic = pow(c1 * c2, 2.0);
    col = mix(col, vec3(0.06, 0.46, 0.43), caustic * 0.08);
  } else if (u_theme < 18.5) {
    // 18. Garagem Diesel & Bronze
    col = mix(vec3(0.078, 0.063, 0.051), vec3(0.125, 0.094, 0.071), uv.y);
    vec2 emberCoord = vec2(p.x * 10.0, p.y * 6.0 - u_time * 0.22);
    vec2 eId = floor(emberCoord);
    vec2 eUv = fract(emberCoord) - 0.5;
    float rnd = hash21(eId);
    float ember = smoothstep(0.14, 0.02, length(eUv)) * step(0.76, rnd);
    float furnace = exp(-2.4 * length(uv - vec2(0.5, 0.05)));
    col += vec3(0.96, 0.62, 0.04) * (ember * 0.16 + furnace * 0.10);
  } else if (u_theme < 19.5) {
    // 19. Mata Atlântica / Mestre Álvaro
    col = mix(vec3(0.031, 0.078, 0.055), vec3(0.055, 0.129, 0.090), uv.y);
    vec2 fId = floor(p * 6.5);
    vec2 fUv = fract(p * 6.5) - 0.5;
    float rnd = hash21(fId);
    vec2 offset = vec2(sin(u_time * 0.35 + rnd * 6.28), cos(u_time * 0.3 + rnd * 6.28)) * 0.22;
    float glow = smoothstep(0.16, 0.01, length(fUv - offset)) * step(0.70, rnd);
    col += mix(vec3(0.29, 0.87, 0.50), vec3(0.92, 0.70, 0.03), rnd) * glow * 0.14;
  } else {
    // 20. Leito Executivo Ouro
    col = vec3(0.047, 0.043, 0.055);
    float sheen = exp(-14.0 * abs((uv.x * 0.7 + uv.y * 0.5) - (0.55 + 0.14 * sin(u_time * 0.22))));
    float corner = exp(-2.4 * length(uv - vec2(0.85, 0.85)));
    col += vec3(0.90, 0.72, 0.29) * (sheen * 0.07 + corner * 0.09);
  }

  gl_FragColor = vec4(col, 1.0);
}
`

class WebGLShaderBackground {
  private canvas: HTMLCanvasElement
  private gl: WebGLRenderingContext | null = null
  private program: WebGLProgram | null = null
  private resolutionLocation: WebGLUniformLocation | null = null
  private timeLocation: WebGLUniformLocation | null = null
  private themeLocation: WebGLUniformLocation | null = null
  private rafId: number | null = null
  private startTime = performance.now()
  private currentThemeIndex = 0
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.initContext()
    window.addEventListener('resize', () => {
      if (this.currentThemeIndex > 0) {
        this.resize()
        this.drawFrame(performance.now())
      }
    })
  }

  private initContext() {
    const gl =
      this.canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }) ??
      (this.canvas.getContext('experimental-webgl') as WebGLRenderingContext | null)
    if (!gl) return

    const vertexShader = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
    const fragmentShader = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
    if (!vertexShader || !fragmentShader) return

    const program = gl.createProgram()
    if (!program) return
    gl.attachShader(program, vertexShader)
    gl.attachShader(program, fragmentShader)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      return
    }

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)

    const positionLocation = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(positionLocation)
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0)

    this.gl = gl
    this.program = program
    this.resolutionLocation = gl.getUniformLocation(program, 'u_resolution')
    this.timeLocation = gl.getUniformLocation(program, 'u_time')
    this.themeLocation = gl.getUniformLocation(program, 'u_theme')
  }

  private compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader)
      return null
    }
    return shader
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    const width = Math.max(1, Math.floor(window.innerWidth * dpr))
    const height = Math.max(1, Math.floor(window.innerHeight * dpr))
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    if (this.gl) {
      this.gl.viewport(0, 0, width, height)
    }
  }

  private drawFrame(now: number) {
    if (!this.gl || !this.program || this.currentThemeIndex <= 0) return
    this.gl.useProgram(this.program)
    this.gl.uniform2f(this.resolutionLocation, this.canvas.width, this.canvas.height)
    this.gl.uniform1f(this.timeLocation, (now - this.startTime) * 0.001)
    this.gl.uniform1f(this.themeLocation, this.currentThemeIndex)
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6)
  }

  setTheme(shaderIndex: number) {
    this.currentThemeIndex = shaderIndex
    if (shaderIndex <= 0) {
      this.canvas.classList.remove('is-active')
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId)
        this.rafId = null
      }
      return
    }

    this.canvas.classList.add('is-active')
    this.resize()
    this.drawFrame(performance.now())

    if (this.reducedMotion || !this.gl) return
    if (this.rafId !== null) return

    const tick = (now: number) => {
      if (this.currentThemeIndex <= 0) {
        this.rafId = null
        return
      }
      this.drawFrame(now)
      this.rafId = window.requestAnimationFrame(tick)
    }
    this.rafId = window.requestAnimationFrame(tick)
  }
}

function getThemeById(themeId: string | null | undefined): VisualProTheme {
  return VISUAL_PRO_THEMES.find((theme) => theme.id === themeId) ?? VISUAL_PRO_THEMES[0]
}

function ensureGoogleFontsLoaded(active: boolean) {
  const existing = document.querySelector<HTMLLinkElement>('#visual-pro-fonts')
  if (!active || existing) return
  const link = document.createElement('link')
  link.id = 'visual-pro-fonts'
  link.rel = 'stylesheet'
  link.href = GOOGLE_FONTS_HREF
  document.head.appendChild(link)
}

function applyThemeCssVariables(theme: VisualProTheme) {
  const rootStyle = document.documentElement.style
  if (theme.id === 'padrao') {
    document.body.removeAttribute('data-pro-theme')
    document.body.removeAttribute('data-pro-scheme')
    const props = [
      '--bg-primary',
      '--bg-card',
      '--bg-elevated',
      '--bg-sidebar',
      '--bg-topbar',
      '--accent',
      '--accent-contrast',
      '--accent-soft',
      '--text-main',
      '--text-muted',
      '--border',
      '--font-display',
      '--font-mono',
      '--pro-color-scheme',
    ]
    for (const prop of props) rootStyle.removeProperty(prop)
    return
  }

  ensureGoogleFontsLoaded(true)
  document.body.dataset.proTheme = theme.id
  document.body.dataset.proScheme = theme.tokens.colorScheme
  rootStyle.setProperty('--bg-primary', theme.tokens.bgPrimary)
  rootStyle.setProperty('--bg-card', theme.tokens.bgCard)
  rootStyle.setProperty('--bg-elevated', theme.tokens.bgElevated)
  rootStyle.setProperty('--bg-sidebar', theme.tokens.bgSidebar)
  rootStyle.setProperty('--bg-topbar', theme.tokens.bgTopbar)
  rootStyle.setProperty('--accent', theme.tokens.accent)
  rootStyle.setProperty('--accent-contrast', theme.tokens.accentContrast)
  rootStyle.setProperty('--accent-soft', theme.tokens.accentSoft)
  rootStyle.setProperty('--text-main', theme.tokens.textMain)
  rootStyle.setProperty('--text-muted', theme.tokens.textMuted)
  rootStyle.setProperty('--border', theme.tokens.border)
  rootStyle.setProperty('--font-display', theme.tokens.fontDisplay)
  rootStyle.setProperty('--font-mono', theme.tokens.fontMono)
  rootStyle.setProperty('--pro-color-scheme', theme.tokens.colorScheme)
}

export interface VisualProController {
  renderPage: () => void
  resetToDefaultIfPro: () => void
  syncSession: (uid: string | null, isDeveloper: boolean) => Promise<void>
}

export function initializeVisualPro(showToast: (message: string) => void): VisualProController {
  const canvas = document.querySelector<HTMLCanvasElement>('#visual-pro-canvas')
  const shaderBg = canvas ? new WebGLShaderBackground(canvas) : null

  let currentUid: string | null = null
  let isDeveloperUser = false
  let developerSimulateLocked = false
  let localPaidUnlocked = false
  let cloudPaidUnlocked = false
  let savedThemeId: VisualProThemeId = 'padrao'
  let previewThemeId: VisualProThemeId | null = null
  let previewSecondsLeft = 0
  let previewIntervalId: number | null = null
  let justUnlockedFromStripe = false
  let activeCategory: VisualProCategory = 'all'

  function hasProAccess(): boolean {
    if (isDeveloperUser && !developerSimulateLocked) return true
    return localPaidUnlocked || cloudPaidUnlocked
  }

  function readLocalPaidState(): boolean {
    try {
      return localStorage.getItem(VISUAL_PRO_STORAGE_KEY) === 'true'
    } catch {
      return false
    }
  }

  function readSavedTheme(): VisualProThemeId {
    try {
      const stored = localStorage.getItem(ACTIVE_THEME_STORAGE_KEY)
      const matched = getThemeById(stored)
      if (matched.isPro && !hasProAccess()) return 'padrao'
      return matched.id
    } catch {
      return 'padrao'
    }
  }

  function writeSavedTheme(themeId: VisualProThemeId) {
    savedThemeId = themeId
    try {
      localStorage.setItem(ACTIVE_THEME_STORAGE_KEY, themeId)
    } catch (error) {
      console.warn('Não foi possível salvar o tema ativo.', error)
    }
  }

  async function persistCloudEntitlement(themeId: VisualProThemeId) {
    if (!currentUid) return
    const isDevGrant = isDeveloperUser
    if (!isDevGrant && !localPaidUnlocked && !cloudPaidUnlocked) return

    try {
      await setDoc(doc(firestore, 'visualProAccess', currentUid), {
        uid: currentUid,
        plan: isDevGrant ? 'developer' : 'lifetime',
        unlocked: true,
        activeTheme: themeId,
        source: isDevGrant ? 'developer-rule' : 'stripe-checkout',
        updatedAt: serverTimestamp(),
      }, { merge: true })
    } catch (error) {
      console.warn('Não foi possível sincronizar o Visual Pro no Firestore.', error)
    }
  }

  function updateSidebarBadge() {
    const badge = document.querySelector<HTMLElement>('#visual-pro-nav-badge')
    if (!badge) return
    const unlocked = hasProAccess()
    badge.textContent = isDeveloperUser && !developerSimulateLocked ? 'DEV' : unlocked ? '20' : 'PRO'
    badge.classList.toggle('is-unlocked', unlocked)
  }

  function applyVisualTheme(themeId: VisualProThemeId) {
    const theme = getThemeById(themeId)
    applyThemeCssVariables(theme)
    shaderBg?.setTheme(theme.shaderIndex)
  }

  function stopPreview(restoreSaved = true) {
    if (previewIntervalId !== null) {
      window.clearInterval(previewIntervalId)
      previewIntervalId = null
    }
    const wasPreviewing = previewThemeId !== null
    previewThemeId = null
    previewSecondsLeft = 0
    if (restoreSaved && wasPreviewing) {
      applyVisualTheme(savedThemeId)
    }
  }

  function startPreview(themeId: VisualProThemeId) {
    const theme = getThemeById(themeId)
    stopPreview(false)
    previewThemeId = theme.id
    previewSecondsLeft = 10
    applyVisualTheme(theme.id)
    renderPage()
    showToast(`Prévia de 10s iniciada: ${theme.name}`)

    previewIntervalId = window.setInterval(() => {
      previewSecondsLeft -= 1
      if (previewSecondsLeft <= 0) {
        stopPreview(true)
        renderPage()
        showToast('Prévia de 10 segundos encerrada. Adquira o Visual Pro para acesso vitalício.')
        return
      }
      const counter = document.querySelector<HTMLElement>('#visual-pro-countdown')
      if (counter) {
        counter.textContent = `${previewSecondsLeft}s`
      } else {
        renderPage()
      }
    }, 1000)
  }

  function selectPermanentTheme(themeId: VisualProThemeId) {
    const theme = getThemeById(themeId)
    if (theme.isPro && !hasProAccess()) {
      showToast('Este tema é exclusivo do Visual Pro. Teste por 10s ou adquira o acesso vitalício.')
      return
    }
    stopPreview(false)
    writeSavedTheme(theme.id)
    applyVisualTheme(theme.id)
    void persistCloudEntitlement(theme.id)
    renderPage()
    showToast(`Tema aplicado: ${theme.name}`)
  }

  // Verificar retorno do pagamento em produção (?pagamento=sucesso)
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.get('pagamento') === 'sucesso') {
      localStorage.setItem(VISUAL_PRO_STORAGE_KEY, 'true')
      justUnlockedFromStripe = true
      params.delete('pagamento')
      const remainingQuery = params.toString()
      const cleanUrl = `${window.location.pathname}${remainingQuery ? `?${remainingQuery}` : ''}${window.location.hash}`
      window.history.replaceState({}, document.title, cleanUrl || '/')
      window.setTimeout(() => {
        showToast('Pagamento confirmado! Os 20 temas do Visual Pro foram liberados.')
      }, 350)
    }
  } catch (error) {
    console.warn('Não foi possível validar o retorno do pagamento.', error)
  }

  localPaidUnlocked = readLocalPaidState()
  savedThemeId = readSavedTheme()
  applyVisualTheme(savedThemeId)
  updateSidebarBadge()

  async function syncSession(uid: string | null, isDeveloper: boolean) {
    currentUid = uid
    isDeveloperUser = isDeveloper
    developerSimulateLocked = false

    if (!uid) {
      cloudPaidUnlocked = false
      if (!hasProAccess() && getThemeById(savedThemeId).isPro) {
        savedThemeId = 'padrao'
        applyVisualTheme('padrao')
      }
      updateSidebarBadge()
      renderPage()
      return
    }

    try {
      const snap = await getDoc(doc(firestore, 'visualProAccess', uid))
      if (snap.exists()) {
        const data = snap.data()
        const validPlan = data.plan === 'lifetime' || (isDeveloper && data.plan === 'developer')
        if (data.unlocked === true && validPlan) {
          cloudPaidUnlocked = data.plan === 'lifetime'
          if (typeof data.activeTheme === 'string') {
            const matched = getThemeById(data.activeTheme)
            if (!matched.isPro || hasProAccess()) {
              writeSavedTheme(matched.id)
              applyVisualTheme(matched.id)
            }
          }
        }
      }
    } catch (error) {
      console.warn('Não foi possível ler o status do Visual Pro no Firestore.', error)
    }

    if (isDeveloper || localPaidUnlocked) {
      const preferred = readSavedTheme()
      savedThemeId = preferred
      applyVisualTheme(preferred)
      void persistCloudEntitlement(preferred)
    }

    updateSidebarBadge()
    renderPage()
  }

  function renderPage() {
    const root = document.querySelector<HTMLDivElement>('#visual-pro-root')
    if (!root) return

    ensureGoogleFontsLoaded(true)
    const isUnlocked = hasProAccess()
    const activeDisplayThemeId = previewThemeId ?? savedThemeId
    const previewTheme = previewThemeId ? getThemeById(previewThemeId) : null
    const proThemesCount = VISUAL_PRO_THEMES.filter((t) => t.isPro).length

    const filteredThemes = activeCategory === 'all'
      ? VISUAL_PRO_THEMES
      : VISUAL_PRO_THEMES.filter((theme) => theme.category === activeCategory)

    const categoryTabsHtml = CATEGORY_TABS.map((tab) => {
      const count = tab.id === 'all'
        ? VISUAL_PRO_THEMES.length
        : VISUAL_PRO_THEMES.filter((theme) => theme.category === tab.id).length
      return `
        <button
          type="button"
          class="visual-pro-filter-tab ${activeCategory === tab.id ? 'active' : ''}"
          data-pro-category="${escapeHtml(tab.id)}"
          aria-pressed="${activeCategory === tab.id}"
        >
          ${escapeHtml(tab.label)} <span>${count}</span>
        </button>
      `
    }).join('')

    const cardsHtml = filteredThemes.map((theme) => {
      const locked = theme.isPro && !isUnlocked
      const isApplied = savedThemeId === theme.id && !previewThemeId
      const isPreviewingThis = previewThemeId === theme.id

      const swatchesHtml = theme.swatches
        .map((hex) => `<span class="visual-pro-swatch" style="background:${escapeHtml(hex)}" title="${escapeHtml(hex)}"></span>`)
        .join('')

      const statusText = !theme.isPro
        ? 'Grátis'
        : isUnlocked
          ? (isDeveloperUser && !developerSimulateLocked ? 'Dev Liberado' : 'Pro Liberado')
          : 'Bloqueado'

      const statusClass = !theme.isPro ? 'is-free' : isUnlocked ? 'is-unlocked' : 'is-locked'

      const actionHtml = isPreviewingThis
        ? `<button type="button" class="secondary-button visual-pro-card-btn" data-stop-preview>Encerrar prévia (${previewSecondsLeft}s)</button>`
        : locked
          ? `<button type="button" class="primary-button visual-pro-card-btn" data-preview-theme="${escapeHtml(theme.id)}">Testar por 10 segundos</button>`
          : isApplied
            ? '<button type="button" class="secondary-button visual-pro-card-btn is-active" disabled>Tema ativo</button>'
            : `<button type="button" class="primary-button visual-pro-card-btn" data-apply-theme="${escapeHtml(theme.id)}">Aplicar tema</button>`

      const previewVars = [
        `--vp-bg:${theme.tokens.bgPrimary}`,
        `--vp-card:${theme.tokens.bgCard}`,
        `--vp-accent:${theme.tokens.accent}`,
        `--vp-text:${theme.tokens.textMain}`,
        `--vp-muted:${theme.tokens.textMuted}`,
        `--vp-border:${theme.tokens.border}`,
        `--vp-soft:${theme.tokens.accentSoft}`,
      ].join(';')

      return `
        <article class="visual-pro-card ${activeDisplayThemeId === theme.id ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}">
          <div class="visual-pro-mini-preview" data-preview-pattern="${escapeHtml(theme.previewPattern)}" style="${escapeHtml(previewVars)}" aria-hidden="true">
            <div class="mini-topbar">
              <span class="mini-dot"></span>
              <span class="mini-dot"></span>
              <span class="mini-pill">${escapeHtml(theme.isPro ? `GLSL #${theme.shaderIndex}` : 'CLÁSSICO')}</span>
            </div>
            <div class="mini-specimen" style="font-family:${escapeHtml(theme.tokens.fontDisplay)}">
              <strong>${escapeHtml(theme.sampleText)}</strong>
              <small>${escapeHtml(theme.fontLabel)}</small>
            </div>
            <div class="mini-bars">
              <span></span><span></span><span></span>
            </div>
          </div>

          <div class="visual-pro-card-body">
            <div class="visual-pro-card-head">
              <div>
                <h3>${escapeHtml(theme.name)}</h3>
                <p class="visual-pro-card-subtitle">${escapeHtml(theme.subtitle)}</p>
              </div>
              <span class="visual-pro-status-pill ${statusClass}">
                ${locked ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg> ' : ''}${escapeHtml(statusText)}
              </span>
            </div>
            <p class="visual-pro-card-desc">${escapeHtml(theme.description)}</p>
            <div class="visual-pro-palette-row">
              <div class="visual-pro-swatches">${swatchesHtml}</div>
              <span class="visual-pro-font-tag">${escapeHtml(theme.categoryLabel)} · ${escapeHtml(theme.fontLabel)}</span>
            </div>
            <div class="visual-pro-card-actions">
              ${actionHtml}
            </div>
          </div>
        </article>
      `
    }).join('')

    const accessPillLabel = isDeveloperUser && !developerSimulateLocked
      ? `Desenvolvedor · ${proThemesCount} Temas Grátis`
      : isUnlocked
        ? `Acesso Vitalício · ${proThemesCount} Temas Pro`
        : 'Plano Gratuito'

    const heroHtml = isDeveloperUser && !developerSimulateLocked
      ? `<section class="visual-pro-hero is-unlocked" aria-label="Acesso de desenvolvedor">
          <div class="visual-pro-hero-copy">
            <span class="section-kicker">REGRA OFICIAL DE DESENVOLVEDOR ATIVA</span>
            <h2>Todos os ${proThemesCount} Temas Pro liberados gratuitamente para você</h2>
            <p>Sua conta possui permissão direta nas regras do Firestore (<code>plan: developer</code>), dispensando pagamento para testar e usar toda a coleção em produção.</p>
          </div>
        </section>`
      : !isUnlocked
        ? `<section class="visual-pro-hero" aria-label="Desbloquear Visual Pro">
            <div class="visual-pro-hero-copy">
              <span class="section-kicker">PACOTE COMPLETO · ${proThemesCount} TEMAS EXCLUSIVOS</span>
              <h2>Desbloqueie os ${proThemesCount} Temas Pro + Shaders WebGL</h2>
              <p>Coleção completa para o Expresso Horizonte: 4 painéis de cabine e LED, 5 temas do Espírito Santo e frota Transcol, 5 modos noturnos e neon, 3 estilos claros executivos e 3 edições especiais com fontes e shaders GLSL exclusivos.</p>
              <div class="visual-pro-cta-row">
                <a class="primary-button visual-pro-stripe-link" href="${STRIPE_PAYMENT_LINK}" target="_blank" rel="noopener noreferrer">
                  Desbloquear Todos os ${proThemesCount} Temas Pro — R$ 10,00 (Acesso Vitalício)
                </a>
              </div>
              <p class="visual-pro-stripe-note">Pagamento único em produção via Stripe. Liberação instantânea dos ${proThemesCount} temas após a confirmação.</p>
            </div>
          </section>`
        : `<section class="visual-pro-hero is-unlocked" aria-label="Status Visual Pro">
            <div class="visual-pro-hero-copy">
              <span class="section-kicker">ACESSO VITALÍCIO ATIVO</span>
              <h2>Todos os ${proThemesCount} Temas Pro + Padrão estão liberados</h2>
              <p>Sua assinatura vitalícia foi confirmada. Alterne à vontade entre os temas claros, noturnos, LED e da frota capixaba.</p>
            </div>
          </section>`

    root.innerHTML = `
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> PERSONALIZAÇÃO &amp; SHADERS GLSL</div>
          <h1>Visual Pro<span class="heading-period">.</span></h1>
          <p class="page-description">${proThemesCount} temas completos com fontes dedicadas, alto contraste para tabelas e planos de fundo animados em WebGL para sua operação no Mapa Transcol.</p>
        </div>
        <div class="visual-pro-access-pill ${isUnlocked ? 'is-unlocked' : 'is-locked'}">
          ${escapeHtml(accessPillLabel)}
        </div>
      </section>

      ${
        justUnlockedFromStripe
          ? `<div class="visual-pro-unlock-banner" role="status">
              <div>
                <strong>Desbloqueio concluído!</strong>
                <p>Seu acesso vitalício ao Visual Pro foi confirmado. Escolha qualquer um dos ${proThemesCount} temas Pro abaixo.</p>
              </div>
              <button type="button" class="secondary-button" id="dismiss-unlock-banner">Entendi</button>
            </div>`
          : ''
      }

      ${
        previewTheme
          ? `<div class="visual-pro-preview-bar" role="status" aria-live="polite">
              <div>
                <strong>Prévia temporária ativa: ${escapeHtml(previewTheme.name)}</strong>
                <span>Voltando automaticamente para o tema anterior em <b id="visual-pro-countdown">${previewSecondsLeft}s</b>.</span>
              </div>
              <button type="button" class="secondary-button" id="cancel-visual-preview">Voltar agora</button>
            </div>`
          : ''
      }

      ${heroHtml}

      <div class="visual-pro-toolbar" role="toolbar" aria-label="Filtrar temas por estilo">
        <div class="visual-pro-filter-tabs">
          ${categoryTabsHtml}
        </div>
        <span class="transit-result-count">${filteredThemes.length} ${filteredThemes.length === 1 ? 'tema' : 'temas'}</span>
      </div>

      <section class="visual-pro-grid" aria-label="Galeria de temas visuais">
        ${cardsHtml}
      </section>

      ${
        isDeveloperUser
          ? `<div class="visual-pro-footer-tools">
              <button type="button" class="visual-pro-reset-btn" id="visual-pro-dev-preview-toggle">
                ${developerSimulateLocked ? 'Voltar ao Acesso Gratuito de Desenvolvedor' : 'Visualizar página como cliente (Dev)'}
              </button>
            </div>`
          : ''
      }
      <footer class="page-footer"><span>VISUAL PRO</span><span>${proThemesCount} temas exclusivos com contraste garantido para escalas e horários.</span></footer>
    `

    root.querySelector<HTMLButtonElement>('#dismiss-unlock-banner')?.addEventListener('click', () => {
      justUnlockedFromStripe = false
      renderPage()
    })

    root.querySelector<HTMLButtonElement>('#cancel-visual-preview')?.addEventListener('click', () => {
      stopPreview(true)
      renderPage()
      showToast('Prévia encerrada.')
    })

    root.querySelectorAll<HTMLButtonElement>('[data-pro-category]').forEach((button) => {
      button.addEventListener('click', () => {
        const category = button.dataset.proCategory as VisualProCategory | undefined
        if (!category || category === activeCategory) return
        activeCategory = category
        renderPage()
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-preview-theme]').forEach((button) => {
      button.addEventListener('click', () => {
        const themeId = button.dataset.previewTheme as VisualProThemeId | undefined
        if (themeId) startPreview(themeId)
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-stop-preview]').forEach((button) => {
      button.addEventListener('click', () => {
        stopPreview(true)
        renderPage()
        showToast('Prévia encerrada.')
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-apply-theme]').forEach((button) => {
      button.addEventListener('click', () => {
        const themeId = button.dataset.applyTheme as VisualProThemeId | undefined
        if (themeId) selectPermanentTheme(themeId)
      })
    })

    root.querySelector<HTMLButtonElement>('#visual-pro-dev-preview-toggle')?.addEventListener('click', () => {
      stopPreview(false)
      developerSimulateLocked = !developerSimulateLocked
      if (developerSimulateLocked && getThemeById(savedThemeId).isPro) {
        savedThemeId = 'padrao'
        applyVisualTheme('padrao')
      } else if (!developerSimulateLocked) {
        const stored = readSavedTheme()
        savedThemeId = stored
        applyVisualTheme(stored)
      }
      updateSidebarBadge()
      renderPage()
    })
  }

  return {
    renderPage,
    resetToDefaultIfPro: () => {
      if (savedThemeId !== 'padrao' || previewThemeId !== null) {
        stopPreview(false)
        writeSavedTheme('padrao')
        applyVisualTheme('padrao')
        void persistCloudEntitlement('padrao')
        renderPage()
      }
    },
    syncSession,
  }
}
