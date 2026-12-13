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
  | 'transcol-classico'
  | 'cockpit-noturno'
  | 'frota-es'
  | 'cyberpunk-vitoria'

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
  isPro: boolean
  shaderIndex: number
  fontLabel: string
  sampleText: string
  swatches: [string, string, string, string]
  tokens: ThemeCssTokens
}

export const VISUAL_PRO_STORAGE_KEY = 'expresso_visual_pro'
export const ACTIVE_THEME_STORAGE_KEY = 'expresso_tema_ativo'
export const STRIPE_PAYMENT_LINK = 'https://buy.stripe.com/00wbJ30KtcVwbp769Q5gc00'

const GOOGLE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Rajdhani:wght@600;700&family=Share+Tech+Mono&family=Space+Grotesk:wght@500;600;700&display=swap'

export const VISUAL_PRO_THEMES: readonly VisualProTheme[] = [
  {
    id: 'padrao',
    name: 'Padrão',
    subtitle: 'Visual clássico limpo',
    description: 'Interface original do Expresso Horizonte com alternância de modo claro e escuro.',
    isPro: false,
    shaderIndex: 0,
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
      textMuted: '#687f89',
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
    isPro: true,
    shaderIndex: 1,
    fontLabel: 'Share Tech Mono + JetBrains Mono',
    sampleText: 'LINHA 501 · JACARAIPE VIA CARAPINA',
    swatches: ['#07080a', '#111418', '#ff9e00', '#fef3c7'],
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
    id: 'transcol-classico',
    name: '2. Clássico Transcol ES',
    subtitle: 'Identidade visual oficial da frota',
    description: 'Azul institucional, branco gelo e ciano sobre ondas geométricas fluidas em baixa opacidade.',
    isPro: true,
    shaderIndex: 2,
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
    id: 'cockpit-noturno',
    name: '3. Cabine Noturna / Cockpit',
    subtitle: 'Conforto visual no OMSI 2 à noite',
    description: 'Preto fosco antirreflexo com indicadores em esmeralda suave e vermelho painel.',
    isPro: true,
    shaderIndex: 3,
    fontLabel: 'Space Grotesk + JetBrains Mono',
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
      fontDisplay: "'Space Grotesk', 'Segoe UI', sans-serif",
      fontMono: "'JetBrains Mono', Consolas, monospace",
      colorScheme: 'dark',
    },
  },
  {
    id: 'frota-es',
    name: '4. Frota Santa Zita / Praia Sol',
    subtitle: 'Pintura metálica das operadoras ES',
    description: 'Gradiente metálico escuro com acentos em turquesa e dourado e linhas de rota animadas.',
    isPro: true,
    shaderIndex: 4,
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
    id: 'cyberpunk-vitoria',
    name: '5. Cyberpunk Vitória / Noturno Chuvoso',
    subtitle: 'Neon urbano & chuva no para-brisa',
    description: 'Roxo-azulado noturno, bordas luminosas em ciano e magenta e reflexos de chuva em GLSL.',
    isPro: true,
    shaderIndex: 5,
    fontLabel: 'Space Grotesk + JetBrains Mono',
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
      fontDisplay: "'Space Grotesk', 'Segoe UI', sans-serif",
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
    col = vec3(0.949, 0.969, 0.988);
    float w1 = sin(p.x * 2.8 + u_time * 0.35) * 0.12 + 0.62;
    float w2 = sin(p.x * 2.1 - u_time * 0.25 + 1.4) * 0.14 + 0.34;
    float band1 = exp(-16.0 * abs(uv.y - w1));
    float band2 = exp(-12.0 * abs(uv.y - w2));
    float fillBelow = smoothstep(w2 + 0.15, w2 - 0.25, uv.y) * 0.055;
    vec3 transcolBlue = vec3(0.0, 0.29, 0.68);
    vec3 transcolCyan = vec3(0.0, 0.66, 0.91);
    col = mix(col, transcolBlue, band1 * 0.09 + fillBelow);
    col = mix(col, transcolCyan, band2 * 0.08);
  } else if (u_theme < 3.5) {
    col = vec3(0.043, 0.051, 0.063);
    float breathe = 0.85 + 0.15 * sin(u_time * 0.45);
    float emeraldGlow = exp(-2.3 * length(uv - vec2(0.24, 0.22)));
    float redGlow = exp(-2.8 * length(uv - vec2(0.82, 0.78)));
    float grid = smoothstep(0.97, 1.0, abs(sin(p.x * 14.0))) + smoothstep(0.97, 1.0, abs(sin(p.y * 14.0)));
    col += vec3(0.06, 0.72, 0.50) * emeraldGlow * 0.11 * breathe;
    col += vec3(0.93, 0.27, 0.27) * redGlow * 0.075 * breathe;
    col += vec3(0.08, 0.18, 0.16) * grid * 0.045;
  } else if (u_theme < 4.5) {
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
  } else {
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
      console.error('Não foi possível salvar o tema ativo.', error)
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
    badge.textContent = isDeveloperUser && !developerSimulateLocked ? 'DEV' : unlocked ? 'ATIVO' : 'PRO'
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
        showToast('Pagamento confirmado! Visual Pro vitalício desbloqueado com sucesso.')
      }, 350)
    }
  } catch (error) {
    console.error('Não foi possível validar o retorno do pagamento.', error)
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

    const isUnlocked = hasProAccess()
    const activeDisplayThemeId = previewThemeId ?? savedThemeId
    const previewTheme = previewThemeId ? getThemeById(previewThemeId) : null

    const cardsHtml = VISUAL_PRO_THEMES.map((theme) => {
      const locked = theme.isPro && !isUnlocked
      const isApplied = savedThemeId === theme.id && !previewThemeId
      const isPreviewingThis = previewThemeId === theme.id

      const swatchesHtml = theme.swatches
        .map((hex) => `<span class="visual-pro-swatch" style="background:${escapeHtml(hex)}" title="${escapeHtml(hex)}"></span>`)
        .join('')

      const statusBadge = !theme.isPro
        ? '<span class="visual-pro-status-pill is-free">GRÁTIS</span>'
        : isUnlocked
          ? `<span class="visual-pro-status-pill is-unlocked">${isDeveloperUser && !developerSimulateLocked ? 'DEV LIBERADO' : 'PRO LIBERADO'}</span>`
          : '<span class="visual-pro-status-pill is-locked"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg> BLOQUEADO</span>'

      const actionHtml = isPreviewingThis
        ? `<button type="button" class="secondary-button visual-pro-card-btn" data-stop-preview>Encerrar prévia (${previewSecondsLeft}s)</button>`
        : locked
          ? `<button type="button" class="primary-button visual-pro-card-btn" data-preview-theme="${escapeHtml(theme.id)}">Testar por 10 segundos</button>`
          : isApplied
            ? '<button type="button" class="secondary-button visual-pro-card-btn is-active" disabled>Tema ativo</button>'
            : `<button type="button" class="primary-button visual-pro-card-btn" data-apply-theme="${escapeHtml(theme.id)}">Aplicar tema</button>`

      return `
        <article class="visual-pro-card ${activeDisplayThemeId === theme.id ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}">
          <div class="visual-pro-mini-preview preview-${escapeHtml(theme.id)}" aria-hidden="true">
            <div class="mini-topbar">
              <span class="mini-dot"></span>
              <span class="mini-dot"></span>
              <span class="mini-pill">${escapeHtml(theme.isPro ? 'SHADER GLSL' : 'CLÁSSICO')}</span>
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
              ${statusBadge}
            </div>
            <p class="visual-pro-card-desc">${escapeHtml(theme.description)}</p>
            <div class="visual-pro-palette-row">
              <div class="visual-pro-swatches">${swatchesHtml}</div>
              <span class="visual-pro-font-tag">${escapeHtml(theme.fontLabel)}</span>
            </div>
            <div class="visual-pro-card-actions">
              ${actionHtml}
            </div>
          </div>
        </article>
      `
    }).join('')

    const accessPillLabel = isDeveloperUser && !developerSimulateLocked
      ? '⚡ Desenvolvedor · Grátis'
      : isUnlocked
        ? '✓ Acesso Vitalício Liberado'
        : '🔒 Plano Gratuito'

    const heroHtml = isDeveloperUser && !developerSimulateLocked
      ? `<section class="visual-pro-hero is-unlocked" aria-label="Acesso de desenvolvedor">
          <div class="visual-pro-hero-copy">
            <span class="section-kicker">REGRA OFICIAL DE DESENVOLVEDOR ATIVA</span>
            <h2>Acesso gratuito liberado para a conta de desenvolvimento</h2>
            <p>Sua conta possui permissão direta nas regras do Firestore (<code>plan: developer</code>), dispensando pagamento para testar e usar todos os 6 temas e shaders WebGL em produção.</p>
          </div>
        </section>`
      : !isUnlocked
        ? `<section class="visual-pro-hero" aria-label="Desbloquear Visual Pro">
            <div class="visual-pro-hero-copy">
              <span class="section-kicker">MODO PRODUÇÃO ATIVO · OMSI 2 TRANSCOL</span>
              <h2>Desbloqueie os 5 Temas Pro + Shaders WebGL</h2>
              <p>Transforme o Expresso Horizonte no Painel LED Mobitec, Frota Clássica Transcol, Cabine Noturna para dirigir à noite, Frota Santa Zita / Praia Sol ou Cyberpunk Vitória.</p>
              <div class="visual-pro-cta-row">
                <a class="primary-button visual-pro-stripe-link" href="${STRIPE_PAYMENT_LINK}" target="_blank" rel="noopener noreferrer">
                  Desbloquear Todos os Temas Pro — R$ 10,00 (Acesso Vitalício)
                </a>
              </div>
              <p class="visual-pro-stripe-note">Pagamento oficial em ambiente de produção via Stripe. Liberação instantânea vinculada à sua conta após a confirmação.</p>
            </div>
          </section>`
        : `<section class="visual-pro-hero is-unlocked" aria-label="Status Visual Pro">
            <div class="visual-pro-hero-copy">
              <span class="section-kicker">ACESSO VITALÍCIO ATIVO</span>
              <h2>Todos os 6 visuais estão liberados para sua conta</h2>
              <p>Sua assinatura vitalícia foi confirmada e o tema escolhido permanece salvo automaticamente.</p>
            </div>
          </section>`

    root.innerHTML = `
      <section class="welcome-row">
        <div>
          <div class="eyebrow"><span class="eyebrow-line"></span> PERSONALIZAÇÃO &amp; SHADERS GLSL</div>
          <h1>Visual Pro<span class="heading-period">.</span></h1>
          <p class="page-description">Temas completos com fontes dedicadas, alto contraste para tabelas e planos de fundo animados em WebGL para sua operação no Mapa Transcol.</p>
        </div>
        <div class="visual-pro-access-pill ${isUnlocked ? 'is-unlocked' : 'is-locked'}">
          ${accessPillLabel}
        </div>
      </section>

      ${
        justUnlockedFromStripe
          ? `<div class="visual-pro-unlock-banner" role="status">
              <div>
                <strong>Desbloqueio concluído!</strong>
                <p>Seu acesso vitalício ao Visual Pro foi confirmado. Escolha qualquer um dos 5 temas Pro abaixo.</p>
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
      <footer class="page-footer"><span>VISUAL PRO</span><span>Temas dinâmicos com contraste garantido para escalas e horários.</span></footer>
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
