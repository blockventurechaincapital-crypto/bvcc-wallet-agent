'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useI18n } from '@/lib/i18n/I18nContext'
import LanguageSwitcher from '@/components/LanguageSwitcher'

/* ────────────────────────────────────────────────────────────────────────────
   BVCC Wallet — Marketing landing
   Brand system (blockventurechaincapital.com): deep black + antique gold.
   bg #06080f · surface #0d1117 · accent #d4af37 → #ecc84a · green #22c55e · Inter
   ──────────────────────────────────────────────────────────────────────────── */

interface MarketingLandingProps {
  onCreate: () => void
  onAccess: () => void
  onRecover: () => void
  onDirectAccess: () => void
  walletExists: boolean
  loading: boolean
  error?: string | null
}

const NETWORKS = [
  { name: 'Ethereum', logo: '/networks/ethereum.png' },
  { name: 'Arbitrum', logo: '/networks/arbitrum.png' },
  { name: 'Base', logo: '/networks/base.png' },
  { name: 'BNB Chain', logo: '/networks/bsc.png' },
  { name: 'Polygon', logo: '/networks/polygon.png' },
  { name: 'Arbitrum Sepolia', logo: '/networks/arbitrum.png' },
]

// MCP directories where @bvcc/agent-mcp is listed (public discovery).
const CATALOGS = [
  { name: 'MCP Registry', url: 'https://registry.modelcontextprotocol.io' },
  { name: 'Glama', url: 'https://glama.ai/mcp/servers/blockventurechaincapital-crypto/bvcc-agent-mcp' },
  { name: 'mcp.so', url: 'https://mcp.so/server/bvcc-agent-wallet/blockventurechaincapital-crypto' },
  { name: 'TensorBlock', url: 'https://www.tensorblock.co/mcp/servers/github-blockventurechaincapital-crypto-bvcc-agent-mcp-5e72b45a' },
]

/** How long each hero slide stays: [BVCC Agent Wallet, BVCC Quantum Wallet]. The Quantum slide's
 *  four boards (two of each model) share its time, 2.5 s each (see .hero-board). */
const HERO_SLIDE_MS = [3000, 10000] as const

export default function MarketingLanding({
  onCreate,
  onAccess,
  onRecover,
  onDirectAccess,
  walletExists,
  loading,
  error,
}: MarketingLandingProps) {
  const { t } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)

  // Hero: BVCC Agent Wallet (3 s) and BVCC Quantum Wallet (10 s) take turns (HERO_SLIDE_MS). The rotation stops
  // while the pointer or the keyboard focus is in the hero, for good once the visitor picks
  // one, and never starts with "reduce motion".
  const [heroSlide, setHeroSlide] = useState(0)
  const [heroHold, setHeroHold] = useState(false)
  const [heroPicked, setHeroPicked] = useState(false)
  useEffect(() => {
    if (heroHold || heroPicked) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setTimeout(() => setHeroSlide((n) => (n + 1) % 2), HERO_SLIDE_MS[heroSlide])
    return () => window.clearTimeout(id)
  }, [heroSlide, heroHold, heroPicked])
  const pickHeroSlide = (n: number) => {
    setHeroPicked(true)
    setHeroSlide(n)
  }

  useEffect(() => {
    const els = rootRef.current?.querySelectorAll('[data-reveal]')
    if (!els) return
    const io = new IntersectionObserver(
      entries => {
        entries.forEach(e => {
          if (e.isIntersecting) {
            e.target.classList.add('is-in')
            io.unobserve(e.target)
          }
        })
      },
      { threshold: 0.16, rootMargin: '0px 0px -8% 0px' },
    )
    els.forEach(el => io.observe(el))
    return () => io.disconnect()
  }, [])

  const CAPABILITIES = [
    {
      n: '01',
      title: t('marketing.cap01Title'),
      body: t('marketing.cap01Body'),
      tag: t('marketing.cap01Tag'),
    },
    {
      n: '02',
      title: t('marketing.cap02Title'),
      body: t('marketing.cap02Body'),
      tag: t('marketing.cap02Tag'),
    },
    {
      n: '03',
      title: t('marketing.cap03Title'),
      body: t('marketing.cap03Body'),
      tag: t('marketing.cap03Tag'),
    },
    {
      n: '04',
      title: t('marketing.cap04Title'),
      body: t('marketing.cap04Body'),
      tag: t('marketing.cap04Tag'),
    },
  ]

  const STEPS = [
    { k: '01', title: t('marketing.step01Title'), desc: t('marketing.step01Body') },
    { k: '02', title: t('marketing.step02Title'), desc: t('marketing.step02Body') },
    { k: '03', title: t('marketing.step03Title'), desc: t('marketing.step03Body') },
    { k: '04', title: t('marketing.step04Title'), desc: t('marketing.step04Body') },
  ]

  const AGENT_FEATURES = [
    [t('marketing.agentFeature1Title'), t('marketing.agentFeature1Body')],
    [t('marketing.agentFeature2Title'), t('marketing.agentFeature2Body')],
    [t('marketing.agentFeature3Title'), t('marketing.agentFeature3Body')],
    [t('marketing.agentFeature4Title'), t('marketing.agentFeature4Body')],
  ]

  const QUANTUM_FEATURES = [
    [t('marketing.quantumFeature1Title'), t('marketing.quantumFeature1Body')],
    [t('marketing.quantumFeature2Title'), t('marketing.quantumFeature2Body')],
    [t('marketing.quantumFeature3Title'), t('marketing.quantumFeature3Body')],
    [t('marketing.quantumFeature4Title'), t('marketing.quantumFeature4Body')],
  ]

  // Two of each supported board: the ESP32-2432S028 (2.8") and the ESP32-S3 (3.5"), alternating.
  const QUANTUM_BOARDS: [string, number, number][] = [
    ['/quantum-device/board-logo.webp', 1100, 558],
    ['/quantum-device/s3-logo.webp', 1100, 721],
    ['/quantum-device/board-approve.webp', 1100, 646],
    ['/quantum-device/s3-device-ready.webp', 1100, 724],
  ]

  // Real photos of the ESP32-S3 3.5" board (the 2.8" board's photos are in /docs/quantum).
  const QUANTUM_SHOTS = [
    ['/quantum-device/s3-photo-splash.webp', t('marketing.qShotS3Splash')],
    ['/quantum-device/s3-photo-pin.webp', t('marketing.qShotS3Pin')],
    ['/quantum-device/s3-photo-ready.webp', t('marketing.qShotS3Ready')],
    ['/quantum-device/s3-photo-security.webp', t('marketing.qShotS3Security')],
  ]

  const CONNECT_POINTS = [
    [t('marketing.connectPoint1Title'), t('marketing.connectPoint1Body')],
    [t('marketing.connectPoint2Title'), t('marketing.connectPoint2Body')],
    [t('marketing.connectPoint3Title'), t('marketing.connectPoint3Body')],
  ]

  const SEC_STATS = [
    [t('marketing.secStat1Title'), t('marketing.secStat1Body')],
    [t('marketing.secStat2Title'), t('marketing.secStat2Body')],
    [t('marketing.secStat3Title'), t('marketing.secStat3Body')],
    [t('marketing.secStat4Title'), t('marketing.secStat4Body')],
  ]

  const FAQS = [
    [t('marketing.faqQ1'), t('marketing.faqA1')],
    [t('marketing.faqQ2'), t('marketing.faqA2')],
    [t('marketing.faqQ3'), t('marketing.faqA3')],
    [t('marketing.faqQ4'), t('marketing.faqA4')],
    [t('marketing.faqQ5'), t('marketing.faqA5')],
    [t('marketing.faqQ6'), t('marketing.faqA6')],
    [t('marketing.faqQ7'), t('marketing.faqA7')],
    [t('marketing.faqQ8'), t('marketing.faqA8')],
  ]

  return (
    <div ref={rootRef} className="bvcc-mk">
      <style>{styles}</style>

      {/* ── Nav ─────────────────────────────────────────────── */}
      <header className="nav">
        <div className="nav-inner">
          <a className="brand" href="#top" aria-label="BVCC Wallet">
            <img className="nav-logo" src="/bvcc_w.png" alt="BVCC Wallet" width={96} height={96} />
          </a>
          {/* Four links, not eight. Seven of the eight were anchors into this same page,
              taking 57% of the bar's width to index a page you are already scrolling —
              and competing with the one button that matters. Philosophy, Open Source,
              Networks and About moved to an Explore column in the footer. */}
          <nav className="nav-links">
            <a href="#agentes">{t('marketing.navAgents')}</a>
            <a href="#quantum">{t('marketing.navQuantum')}</a>
            <a href="#connect">{t('marketing.navConnect')}</a>
            <a href="#faq">{t('marketing.navFaq')}</a>
            <a href="/docs">Docs</a>
          </nav>
          <div className="nav-cta">
            <LanguageSwitcher className="nav-lang" compact />
            <a
              className="icon-btn"
              href="https://github.com/blockventurechaincapital-crypto/bvcc-wallet-agent"
              target="_blank"
              rel="noreferrer"
              title={t('marketing.navGithub')}
              aria-label={t('marketing.navGithub')}
            >
              <svg width="17" height="17" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-2.92-.89-2.92-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 2 -.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.15 3.75-2.93 3.95.3.26.56.76.56 1.54 0 1.11-.01 2.01-.01 2.29 0 .21.15.46.55.38A7.99 7.99 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/>
              </svg>
            </a>
            {walletExists ? (
              <button className="link-btn" onClick={onDirectAccess}>
                {t('marketing.navEnter')}
              </button>
            ) : (
              <button className="link-btn" onClick={onAccess}>
                {t('marketing.navAccess')}
              </button>
            )}
            <button className="btn-gold" onClick={onCreate} disabled={loading}>
              {loading ? t('marketing.waitingBiometrics') : t('marketing.navCreateWallet')}
            </button>
          </div>
        </div>
      </header>

      {/* ── Hero ────────────────────────────────────────────── */}
      <section className="hero" id="top">
        <div className="hero-glow" aria-hidden />
        <div className="hero-grid-tex" aria-hidden />
        <div
          className={'hero-grid' + (heroSlide === 1 ? ' is-quantum' : '')}
          onMouseEnter={() => setHeroHold(true)}
          onMouseLeave={() => setHeroHold(false)}
          onFocus={() => setHeroHold(true)}
          onBlur={() => setHeroHold(false)}
          onTouchStart={() => setHeroPicked(true)}
        >
          {/* Keyed by slide: each change mounts the copy again and replays its entrance. */}
          <div className="hero-copy" key={'copy' + heroSlide} aria-live={heroPicked ? 'polite' : 'off'}>
            <div className="hero-tabs load" role="group" aria-label={t('marketing.heroTabsLabel')} style={{ animationDelay: '0s' }}>
              {[t('marketing.heroTabAgent'), t('marketing.heroTabQuantum')].map((label, n) => (
                <button
                  key={label}
                  type="button"
                  className={'hero-tab' + (heroSlide === n ? ' is-on' : '')}
                  aria-pressed={heroSlide === n}
                  onClick={() => pickHeroSlide(n)}
                >
                  {label}
                </button>
              ))}
            </div>
            {heroSlide === 0 ? (
              <>
              <p className="eyebrow load" style={{ animationDelay: '.05s' }}>
                <span className="eyebrow-dot" /> {t('marketing.eyebrow')}
              </p>
              <h1 className="display">
                <span className="load" style={{ animationDelay: '.12s' }}>{t('marketing.heroLine1')}</span>
                <span className="load" style={{ animationDelay: '.20s' }}>{t('marketing.heroLine2')}</span>
                <span className="load" style={{ animationDelay: '.28s' }}>
                  {t('marketing.heroLine3Part1')} <span className="gold-text">{t('marketing.heroLine3Gold')}</span>{t('marketing.heroLine3Part2')}
                </span>
              </h1>
              <p className="lede load" style={{ animationDelay: '.40s' }}>
                {t('marketing.lede')}
              </p>
              <div className="hero-actions load" style={{ animationDelay: '.50s' }}>
                <button className="btn-gold lg" onClick={onCreate} disabled={loading}>
                  {loading ? t('marketing.waitingBiometrics') : t('marketing.heroCreateBtn')}
                  <span className="btn-arrow">→</span>
                </button>
                <button className="btn-quiet lg" onClick={onAccess}>
                  {t('marketing.heroIHaveOne')}
                </button>
              </div>
              <p className="recover-line load" style={{ animationDelay: '.58s' }}>
                {t('marketing.recoverLine')}{' '}
                <button className="underline-btn" onClick={onRecover}>
                  {t('marketing.recoverCta')}
                </button>
              </p>
              <p
                className="load"
                style={{
                  animationDelay: '.62s',
                  color: 'var(--dim)',
                  fontSize: '12px',
                  lineHeight: 1.5,
                  maxWidth: '440px',
                  marginTop: '14px',
                }}
              >
                {t('marketing.heroRiskNotice')}
              </p>
              </>
            ) : (
              <>
              <p className="eyebrow load" style={{ animationDelay: '.05s' }}>
                <span className="eyebrow-dot" /> {t('marketing.qEyebrow')}
              </p>
              <h1 className="display">
                <span className="load" style={{ animationDelay: '.12s' }}>{t('marketing.qHeroLine1')}</span>
                <span className="load" style={{ animationDelay: '.28s' }}>
                  <span className="gold-text">{t('marketing.qHeroGold')}</span>
                </span>
              </h1>
              <p className="lede load" style={{ animationDelay: '.40s' }}>
                {t('marketing.qLede')}
              </p>
              <div className="hero-actions load" style={{ animationDelay: '.50s' }}>
                <a className="btn-gold lg" href="/quantum" style={{ textDecoration: 'none' }}>
                  {t('marketing.qHeroOpenBtn')}
                  <span className="btn-arrow">→</span>
                </a>
                <Link className="btn-quiet lg" href="/docs/quantum" style={{ textDecoration: 'none' }}>
                  {t('marketing.qHeroDocsBtn')}
                </Link>
              </div>
              <p
                className="load"
                style={{
                  animationDelay: '.62s',
                  color: 'var(--dim)',
                  fontSize: '12px',
                  lineHeight: 1.5,
                  maxWidth: '440px',
                  marginTop: '14px',
                }}
              >
                {t('marketing.qHeroNotice')}
              </p>
              </>
            )}
          </div>

          {/* Card: the agent wallet's permissions, or the quantum wallet's device */}
          {heroSlide === 0 ? (
            <div key="aside0" style={{ display: 'contents' }}>
            <aside className="hero-aside load" style={{ animationDelay: '.34s' }}>
              <div className="card-glow" aria-hidden />
              <div className="acct">
                <div className="acct-top">
                  <img className="acct-logo" src="/bvcc_wallet.png" alt="BVCC Wallet" width={56} height={56} />
                  <span className="acct-chip">{t('marketing.cardChip')}</span>
                </div>
                <p className="acct-kicker">{t('marketing.cardKicker')}</p>
                <div className="perm-budget">
                  <div className="perm-budget-head">
                    <span>{t('marketing.cardBudgetLabel')}</span>
                    <span className="mono">1.2 / 5 ETH</span>
                  </div>
                  <div className="perm-bar"><span style={{ width: '24%' }} /></div>
                </div>
                <div className="acct-rule" />
                <dl className="acct-rows">
                  <div><dt>{t('marketing.cardRecipients')}</dt><dd>{t('marketing.cardRecipientsValue')}</dd></div>
                  <div><dt>{t('marketing.cardRenewal')}</dt><dd className="mono">{t('marketing.cardRenewalValue')}</dd></div>
                  <div><dt>{t('marketing.cardStatus')}</dt><dd className="perm-live">{t('marketing.cardStatusValue')}</dd></div>
                </dl>
                <div className="acct-seal">
                  <span className="seal-ring"><span className="seal-glyph">⌖</span></span>
                  <span className="seal-text" style={{ whiteSpace: 'pre-line' }}>{t('marketing.cardSealText')}</span>
                </div>
              </div>
            </aside>
            </div>
          ) : (
            <div key="aside1" style={{ display: 'contents' }}>
            <aside className="hero-aside hero-aside-banner load" style={{ animationDelay: '.34s' }}>
              <div className="card-glow" aria-hidden />
              {/* The four boards take turns within one hero slide (CSS only, a quarter each);
                  with "reduce motion", only the first. */}
              <div className="hero-boards" role="img" aria-label={t('marketing.qBoardsAlt')}>
                {QUANTUM_BOARDS.map(([src, w, h], i) => (
                  <Image
                    key={src}
                    className="hero-board"
                    src={src}
                    alt=""
                    width={w}
                    height={h}
                    sizes="(max-width: 1000px) 90vw, 520px"
                    style={{
                      animationDuration: `${HERO_SLIDE_MS[1] / 1000}s`,
                      animationDelay: `${(i * HERO_SLIDE_MS[1]) / (1000 * QUANTUM_BOARDS.length)}s`,
                    }}
                  />
                ))}
              </div>
            </aside>
            </div>
          )}
        </div>
      </section>

      {/* ── Network ticker ──────────────────────────────────── */}
      <div className="ticker" aria-hidden>
        <div className="ticker-track">
          {[...NETWORKS, ...NETWORKS, ...NETWORKS].map((n, i) => (
            <span key={i} className="ticker-item">
              <img className="ticker-logo" src={n.logo} alt="" width={18} height={18} loading="lazy" />
              {n.name} <span className="ticker-dot">◆</span>
            </span>
          ))}
        </div>
      </div>

      {/* ── Agents (differentiator) ─────────────────────────── */}
      <section className="agents" id="agentes">
        <div className="agents-grid">
          <div className="agents-copy" data-reveal>
            <p className="section-index">{t('marketing.sectionAgents')}</p>
            <h2 className="h2">
              {t('marketing.agentsH2Part1')} <span className="gold-text">{t('marketing.agentsH2Gold')}</span> {t('marketing.agentsH2Part2')}
            </h2>
            <p className="agents-lede">
              {t('marketing.agentsLede')}
            </p>
            <button className="btn-gold" onClick={onCreate} disabled={loading}>
              {t('marketing.agentsCreateBtn')} <span className="btn-arrow">→</span>
            </button>
          </div>
          <ul className="agents-list" data-reveal>
            {AGENT_FEATURES.map(([title, desc]) => (
              <li key={title}>
                <span className="agent-tick">✦</span>
                <div>
                  <h4>{title}</h4>
                  <p>{desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── BVCC Quantum Wallet (post-quantum, USB hardware) ── */}
      <section className="agents" id="quantum">
        <div className="agents-grid">
          <div className="agents-copy" data-reveal>
            <p className="section-index">{t('marketing.sectionQuantum')}</p>
            <h2 className="h2">
              {t('marketing.quantumH2Part1')} <span className="gold-text">{t('marketing.quantumH2Gold')}</span> {t('marketing.quantumH2Part2')}
            </h2>
            <p className="agents-lede">
              {t('marketing.quantumLede')}
            </p>
            <p className="agents-lede">
              {t('marketing.quantumDiy')}
            </p>
            <a className="btn-gold" href="/quantum" style={{ textDecoration: 'none', display: 'inline-flex' }}>
              {t('marketing.quantumCta')} <span className="btn-arrow">→</span>
            </a>
            <p style={{ color: 'var(--dim)', fontSize: '12px', lineHeight: 1.5, maxWidth: '440px', marginTop: '14px' }}>
              {t('marketing.quantumStatus')}
            </p>
          </div>
          <ul className="agents-list" data-reveal>
            {QUANTUM_FEATURES.map(([title, desc]) => (
              <li key={title}>
                <span className="agent-tick">✦</span>
                <div>
                  <h4>{title}</h4>
                  <p>{desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        {/* The real device (photos cropped; screens untouched) */}
        <p className="quantum-shots-label" data-reveal>
          <span className="eyebrow-dot" aria-hidden />
          {t('marketing.qShotsLabel')}
        </p>
        <div className="quantum-shots" data-reveal>
          {QUANTUM_SHOTS.map(([src, caption]) => (
            <figure key={src}>
              <Image src={src} alt={caption} width={960} height={720} sizes="(max-width: 900px) 45vw, 280px" />
              <figcaption>{caption}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* ── Connect your AI assistant (MCP) ─────────────────── */}
      <section className="connect" id="connect">
        <div className="connect-grid">
          <div className="connect-copy" data-reveal>
            <p className="section-index">{t('marketing.sectionConnect')}</p>
            <h2 className="h2">
              {t('marketing.connectH2Part1')} <span className="gold-text">{t('marketing.connectH2Gold')}</span>{t('marketing.connectH2Part2')}
            </h2>
            <p className="connect-lede">{t('marketing.connectLede')}</p>
            <p className="connect-clients-label mono">{t('marketing.connectClientsLabel')}</p>
            <div className="connect-clients">
              {['Hermes', 'Claude', 'Cursor', 'LM Studio'].map(c => (
                <span className="client-chip" key={c}>{c}</span>
              ))}
            </div>
            <Link className="btn-gold" href="/docs/connect-ai">
              {t('marketing.connectDocsBtn')} <span className="btn-arrow">→</span>
            </Link>
            <ul className="connect-points">
              {CONNECT_POINTS.map(([title, desc]) => (
                <li key={title}>
                  <span className="connect-tick">✦</span>
                  <div>
                    <h4>{title}</h4>
                    <p>{desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="oss-term" data-reveal>
            <div className="term-head">
              <span className="term-dot" /><span className="term-dot" /><span className="term-dot" />
              <span className="term-title mono">{t('marketing.connectTermTitle')}</span>
            </div>
            <div className="term-body mono">
              <p className="t-line"><span className="t-prompt">$</span> npx -y @bvcc/agent-mcp@latest</p>
              <p className="t-line t-ok">{t('marketing.connectTerm1')}</p>
              <p className="t-line t-ok">{t('marketing.connectTerm2')}</p>
              <p className="t-line"><span className="t-prompt">$</span> npm i @bvcc/agent-sdk</p>
              <p className="t-line t-ok">{t('marketing.connectTerm3')}</p>
            </div>
          </div>
        </div>
        <div className="connect-catalogs" data-reveal>
          <span className="connect-clients-label mono">{t('marketing.connectListedOn')}</span>
          <div className="catalog-row">
            {CATALOGS.map(c => (
              <a className="catalog-chip" key={c.name} href={c.url} target="_blank" rel="noreferrer">
                {c.name}<span className="catalog-ext">↗</span>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* ── Manifesto ───────────────────────────────────────── */}
      <section className="manifesto" id="manifiesto">
        <p className="section-index" data-reveal>{t('marketing.sectionPhilosophy')}</p>
        <blockquote className="quote" data-reveal>
          {t('marketing.quoteText')}{' '}
          <span className="gold-text">{t('marketing.quoteGold')}</span>{t('marketing.quoteEnd')}
        </blockquote>
        <p className="quote-by mono" data-reveal>{t('marketing.quoteBy')}</p>
      </section>

      {/* ── Capabilities ────────────────────────────────────── */}
      <section className="caps" id="capacidades">
        <header className="caps-head">
          <p className="section-index" data-reveal>{t('marketing.sectionCaps')}</p>
          <h2 className="h2" data-reveal>
            {t('marketing.capsH2Part1')} <span className="gold-text">{t('marketing.capsH2Gold')}</span>{t('marketing.capsH2Part2')}
          </h2>
        </header>
        <ol className="caps-list">
          {CAPABILITIES.map((c, i) => (
            <li className="cap" key={c.n} data-reveal style={{ transitionDelay: `${i * 60}ms` }}>
              <span className="cap-n">{c.n}</span>
              <div className="cap-body">
                <h3 className="cap-title">{c.title}</h3>
                <p className="cap-text">{c.body}</p>
                <span className="cap-tag mono">{c.tag}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ── How it works ────────────────────────────────────── */}
      <section className="how">
        <div className="how-inner">
          <p className="section-index" data-reveal>{t('marketing.sectionHow')}</p>
          <div className="how-grid">
            {STEPS.map((s, i) => (
              <div className="step" key={s.k} data-reveal style={{ transitionDelay: `${i * 70}ms` }}>
                <span className="step-k mono">{s.k}</span>
                <h3 className="step-t">{s.title}</h3>
                <p className="step-d">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Security ─────────────────────────────────────────── */}
      <section className="security">
        <div className="sec-glow" aria-hidden />
        <div className="sec-inner">
          <div className="sec-copy" data-reveal>
            <p className="section-index">{t('marketing.sectionSecurity')}</p>
            <h2 className="h2">
              {t('marketing.secH2Part1')} <span className="gold-text">{t('marketing.secH2Gold')}</span>{t('marketing.secH2Part2')}
            </h2>
            <p className="sec-lede">
              {t('marketing.secLede')}
            </p>
          </div>
          <dl className="sec-stats" data-reveal>
            {SEC_STATS.map(([title, desc]) => (
              <div className="sec-stat" key={title}>
                <span className="sec-check">✓</span>
                <div>
                  <dt className="mono">{title}</dt>
                  <dd>{desc}</dd>
                </div>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ── Open source ─────────────────────────────────────── */}
      <section className="oss" id="codigo">
        <div className="oss-grid">
          <div className="oss-copy" data-reveal>
            <p className="section-index">{t('marketing.sectionOss')}</p>
            <h2 className="h2">
              {t('marketing.ossH2Part1')} <span className="gold-text">{t('marketing.ossH2Gold')}</span>{t('marketing.ossH2Part2')}
            </h2>
            <p className="oss-lede">
              {t('marketing.ossLede')}
            </p>
            <a
              className="btn-gold"
              href="https://github.com/blockventurechaincapital-crypto/bvcc-wallet-agent"
              target="_blank"
              rel="noreferrer"
            >
              {t('marketing.ossGithubBtn')} <span className="btn-arrow">→</span>
            </a>
          </div>
          <div className="oss-term" data-reveal>
            <div className="term-head">
              <span className="term-dot" /><span className="term-dot" /><span className="term-dot" />
              <span className="term-title mono">bvcc-wallet-agent — local</span>
            </div>
            <div className="term-body mono">
              <p className="t-line"><span className="t-prompt">$</span> git clone github.com/blockventurechaincapital-crypto/bvcc-wallet-agent</p>
              <p className="t-line"><span className="t-prompt">$</span> cd bvcc-wallet-agent && npm install</p>
              <p className="t-line"><span className="t-prompt">$</span> npm run dev</p>
              <p className="t-line t-ok">{t('marketing.termLocalDashboard')}</p>
              <p className="t-line t-ok">{t('marketing.termKeysNote')}</p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Fees + Networks ─────────────────────────────────── */}
      <section className="ledger" id="redes">
        <div className="ledger-grid">
          <div className="fees" data-reveal>
            <p className="section-index">{t('marketing.sectionFees')}</p>
            <div className="fee-row">
              <span className="fee-pct gold-text">0.05%</span>
              <span className="fee-label">
                <strong>Smart Wallet</strong>
                <span>{t('marketing.feePerTx')}</span>
              </span>
            </div>
            <div className="fee-row">
              <span className="fee-pct gold-text">0.15%</span>
              <span className="fee-label">
                <strong>Agent Wallet</strong>
                <span>{t('marketing.feePerTx')}</span>
              </span>
            </div>
            <div className="fee-row">
              <span className="fee-pct gold-text">0.15%</span>
              <span className="fee-label">
                <strong>Quantum Wallet</strong>
                <span>{t('marketing.feePerTx')}</span>
              </span>
            </div>
            <p className="fees-note">
              {t('marketing.feesNote')}
            </p>
          </div>
          <div className="nets" data-reveal>
            <p className="section-index">{t('marketing.sectionDeployed')}</p>
            <ul className="net-list">
              {NETWORKS.slice(0, 5).map((n, i) => (
                <li key={n.name}>
                  <span className="net-n mono">{String(i + 1).padStart(2, '0')}</span>
                  <img className="net-logo" src={n.logo} alt="" width={26} height={26} loading="lazy" />
                  {n.name}
                </li>
              ))}
            </ul>
            <p className="net-testnet mono">{t('marketing.testnetActive')}</p>
          </div>
        </div>
      </section>

      {/* ── FAQ ─────────────────────────────────────────────── */}
      <section className="faq" id="faq">
        <p className="section-index" data-reveal>{t('marketing.sectionFaq')}</p>
        <h2 className="h2" data-reveal>
          {t('marketing.faqH2Part1')} <span className="gold-text">{t('marketing.faqH2Gold')}</span>
        </h2>
        <div className="faq-list">
          {FAQS.map(([q, a], i) => (
            <div className="faq-item" key={i} data-reveal>
              <h3 className="faq-q">{q}</h3>
              <p className="faq-a">{a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── About / Makers ──────────────────────────────────── */}
      <section className="about" id="about">
        <p className="section-index" data-reveal>{t('marketing.sectionAbout')}</p>
        <h2 className="h2" data-reveal>
          {t('marketing.aboutH2Part1')} <span className="gold-text">{t('marketing.aboutH2Gold')}</span>
        </h2>
        <div className="faq-list">
          <div className="faq-item" data-reveal>
            <h3 className="faq-q">{t('marketing.aboutP1Title')}</h3>
            <p className="faq-a">{t('marketing.aboutP1Body')}</p>
          </div>
          <div className="faq-item" data-reveal>
            <h3 className="faq-q">{t('marketing.aboutP2Title')}</h3>
            <p className="faq-a">{t('marketing.aboutP2Body')}</p>
          </div>
          <div className="faq-item" data-reveal>
            <h3 className="faq-q">{t('marketing.aboutP3Title')}</h3>
            <p className="faq-a">{t('marketing.aboutP3Body')}</p>
          </div>
          <div className="faq-item" data-reveal>
            <h3 className="faq-q">{t('marketing.aboutP4Title')}</h3>
            <p className="faq-a">{t('marketing.aboutP4Body')}</p>
          </div>
        </div>
        <div className="about-connect" data-reveal>
          <span className="about-connect-label mono">{t('marketing.aboutConnect')}</span>
          <div className="about-social">
            <a href="https://x.com/BLOCVENCHAINCAP" target="_blank" rel="noreferrer">X / Twitter ↗</a>
            <a href="https://www.linkedin.com/company/blockventure-chain-capital" target="_blank" rel="noreferrer">LinkedIn ↗</a>
            <a href="https://github.com/blockventurechaincapital-crypto" target="_blank" rel="noreferrer">GitHub ↗</a>
          </div>
          <span className="about-updated mono">{t('marketing.aboutUpdated')}</span>
        </div>
      </section>

      {/* ── Final CTA ───────────────────────────────────────── */}
      <section className="cta">
        <div className="cta-glow" aria-hidden />
        <img className="cta-logo" src="/bvcc_wallet.png" alt="" width={72} height={72} data-reveal />
        <h2 className="cta-title" data-reveal>
          {t('marketing.ctaTitle1')} <span className="gold-text">{t('marketing.ctaTitle2Gold')}</span>
        </h2>
        <div className="cta-actions" data-reveal>
          <button className="btn-gold lg" onClick={onCreate} disabled={loading}>
            {loading ? t('marketing.waitingBiometrics') : t('marketing.heroCreateBtn')}
            <span className="btn-arrow">→</span>
          </button>
          <button className="btn-quiet lg" onClick={onAccess}>{t('marketing.ctaAccessBtn')}</button>
        </div>
        {error && <p className="cta-error mono">{error}</p>}
      </section>

      {/* ── Footer ──────────────────────────────────────────── */}
      <footer className="footer">
        <div className="footer-grid">
          <div className="footer-brand">
            <img className="footer-logo" src="/bvcc_w.png" alt="BVCC Wallet" width={64} height={64} />
            <p className="footer-tag">
              {t('marketing.footerTagline')}
            </p>
          </div>
          <nav className="footer-col">
            <span className="footer-h">{t('marketing.footerProduct')}</span>
            <button className="footer-link" onClick={onCreate}>{t('marketing.footerCreateWallet')}</button>
            <button className="footer-link" onClick={onAccess}>{t('marketing.footerAccess')}</button>
            <button className="footer-link" onClick={onRecover}>{t('marketing.footerRecover')}</button>
          </nav>
          <nav className="footer-col">
            <span className="footer-h">{t('marketing.footerBvcc')}</span>
            <a className="footer-link" href="https://blockventurechaincapital.com" target="_blank" rel="noreferrer">{t('marketing.footerMainSite')}</a>
            <a className="footer-link" href="https://analytics.blockventurechaincapital.com" target="_blank" rel="noreferrer">{t('marketing.footerAnalytics')}</a>
            <a className="footer-link" href="https://github.com/blockventurechaincapital-crypto/bvcc-wallet-agent" target="_blank" rel="noreferrer">GitHub ↗</a>
            <Link className="footer-link" href="/docs">Developer Docs</Link>
          </nav>
          {/* Home for the anchors dropped from the header. Without this they would only
              be reachable by scrolling, which is not the same as being navigable. */}
          <nav className="footer-col">
            <span className="footer-h">{t('marketing.footerExplore')}</span>
            <a className="footer-link" href="#manifiesto">{t('marketing.navPhilosophy')}</a>
            <a className="footer-link" href="#codigo">{t('marketing.navOpenSource')}</a>
            <a className="footer-link" href="#redes">{t('marketing.navNetworks')}</a>
            <a className="footer-link" href="#about">{t('marketing.navAbout')}</a>
          </nav>
          <nav className="footer-col">
            <span className="footer-h">{t('marketing.footerStandards')}</span>
            <span className="footer-static mono">ERC-4337</span>
            <span className="footer-static mono">ERC-7821</span>
            <span className="footer-static mono">WebAuthn P256</span>
          </nav>
        </div>
        <div className="footer-legal">
          <span className="footer-legal-h">{t('legal.footerHeading')}</span>
          <Link className="footer-link" href="/legal/terms">{t('legal.nav.terms')}</Link>
          <Link className="footer-link" href="/legal/risk-disclosure">{t('legal.nav.risk')}</Link>
          <Link className="footer-link" href="/legal/non-custodial">{t('legal.nav.nonCustodial')}</Link>
          <Link className="footer-link" href="/legal/agent-wallet">{t('legal.nav.agent')}</Link>
          <Link className="footer-link" href="/legal/swap-fast">{t('legal.nav.swap')}</Link>
          <Link className="footer-link" href="/legal/fees">{t('legal.nav.fees')}</Link>
          <Link className="footer-link" href="/legal/privacy">{t('legal.nav.privacy')}</Link>
        </div>
        <div className="footer-base">
          <span className="mono">© {new Date().getFullYear()} BlockVenture Chain Capital</span>
          <span className="mono">{t('marketing.footerEthereum')}</span>
        </div>
      </footer>
    </div>
  )
}

/* ────────────────────────────────────────────────────────────────────────────
   Styles — brand: deep black + antique gold
   ──────────────────────────────────────────────────────────────────────────── */
const styles = `
.bvcc-mk {
  --bg:#06080f; --surface:#0d1117; --surface-2:#0b0e16;
  --line:rgba(255,255,255,.07); --line-hi:rgba(212,175,55,.22);
  --text:#f0f4f8; --dim:#8892a4; --muted:#4a5568;
  --gold:#d4af37; --gold-hi:#ecc84a; --gold-soft:#f5d76e;
  --gold-dim:rgba(212,175,55,.12); --gold-glow:rgba(212,175,55,.28);
  --green:#22c55e;
  --maxw:1200px; --ease:cubic-bezier(.22,1,.36,1);
  --grad-gold:linear-gradient(115deg,#f5d76e,#d4af37 55%,#ecc84a);
  background:var(--bg); color:var(--text);
  font-family:var(--font-inter), system-ui, -apple-system, sans-serif;
  min-height:100vh; width:100%; -webkit-font-smoothing:antialiased;
  letter-spacing:-0.011em; overflow-x:hidden;
  zoom:1.1;
}
.bvcc-mk *, .bvcc-mk *::before, .bvcc-mk *::after { box-sizing:border-box; }
.bvcc-mk button { font-family:inherit; cursor:pointer; }
.bvcc-mk img { display:block; }
.bvcc-mk .mono { font-family:var(--font-plex-mono),monospace; }
.bvcc-mk .gold-text {
  background:var(--grad-gold); -webkit-background-clip:text; background-clip:text;
  color:transparent; -webkit-text-fill-color:transparent;
}

/* ── motion ── */
@keyframes mkRise { from{opacity:0;transform:translateY(20px);} to{opacity:1;transform:none;} }
.bvcc-mk .load { opacity:0; animation:mkRise .9s var(--ease) forwards; }
.bvcc-mk [data-reveal]{ opacity:0; transform:translateY(24px); transition:opacity .8s var(--ease), transform .8s var(--ease); }
.bvcc-mk [data-reveal].is-in{ opacity:1; transform:none; }
@media (prefers-reduced-motion:reduce){
  .bvcc-mk .load,.bvcc-mk [data-reveal]{ animation:none!important; opacity:1!important; transform:none!important; transition:none!important; }
  .bvcc-mk .ticker-track{ animation:none!important; }
}

/* ── buttons ── */
.bvcc-mk .btn-gold {
  background:var(--grad-gold); color:#1a1505; border:none;
  padding:11px 20px; border-radius:10px; font-size:14px; font-weight:700;
  display:inline-flex; align-items:center; gap:9px; letter-spacing:-0.01em;
  box-shadow:0 6px 22px -8px var(--gold-glow); position:relative;
  transition:transform .3s var(--ease), box-shadow .3s var(--ease), filter .3s;
}
.bvcc-mk .btn-gold:hover { transform:translateY(-2px); box-shadow:0 12px 34px -8px var(--gold-glow); filter:brightness(1.06); }
.bvcc-mk .btn-gold:disabled { opacity:.6; cursor:wait; transform:none; box-shadow:none; }
.bvcc-mk .btn-quiet {
  background:rgba(255,255,255,.02); color:var(--text); border:1px solid var(--line);
  padding:11px 20px; border-radius:10px; font-size:14px; font-weight:500;
  transition:border-color .3s, background .3s, color .3s;
}
.bvcc-mk .btn-quiet:hover { border-color:var(--line-hi); color:#fff; background:rgba(212,175,55,.05); }
.bvcc-mk .lg { padding:14px 26px; font-size:15px; }
.bvcc-mk .btn-arrow { transition:transform .3s var(--ease); }
.bvcc-mk .btn-gold:hover .btn-arrow { transform:translateX(4px); }
.bvcc-mk .link-btn { background:none; border:none; color:var(--dim); font-size:14px; font-weight:500; padding:6px 4px; transition:color .2s; }
.bvcc-mk .link-btn:hover { color:var(--text); }
/* GitHub as a mark, not a word: the label bought nothing and cost ~70px in a bar
   that was already 89% full. Title + aria-label keep it named for assistive tech. */
.bvcc-mk .icon-btn { display:inline-flex; align-items:center; justify-content:center; width:30px; height:30px; border-radius:8px; color:var(--dim); border:1px solid transparent; transition:color .2s, background .2s, border-color .2s; }
.bvcc-mk .icon-btn:hover { color:var(--text); background:rgba(255,255,255,.05); border-color:var(--line); }
.bvcc-mk .underline-btn { background:none; border:none; color:var(--gold); font:inherit; padding:0; text-decoration:underline; text-underline-offset:3px; }
.bvcc-mk .underline-btn:hover { color:var(--gold-hi); }

/* ── brand mark ── */
.bvcc-mk .brand { display:flex; align-items:center; text-decoration:none; }
.bvcc-mk .nav-logo { height:120px; width:auto; object-fit:contain; display:block; margin:-22px 0; }
.bvcc-mk .footer-logo { height:120px; width:auto; object-fit:contain; display:block; margin-bottom:14px; }

/* ── nav ── */
.bvcc-mk .nav { position:sticky; top:0; z-index:50; background:rgba(6,8,15,.72); backdrop-filter:saturate(150%) blur(16px); border-bottom:1px solid var(--line); }
.bvcc-mk .nav-inner { max-width:var(--maxw); margin:0 auto; padding:4px 40px; display:flex; align-items:center; justify-content:space-between; gap:24px; }
.bvcc-mk .nav-links { display:flex; gap:30px; }
.bvcc-mk .nav-links a { color:var(--dim); text-decoration:none; font-size:14px; font-weight:500; position:relative; transition:color .2s; }
.bvcc-mk .nav-links a::after { content:''; position:absolute; left:0; bottom:-6px; width:0; height:1px; background:var(--gold); transition:width .3s var(--ease); }
.bvcc-mk .nav-links a:hover { color:var(--text); }
.bvcc-mk .nav-links a:hover::after { width:100%; }
.bvcc-mk .nav-cta { display:flex; align-items:center; gap:14px; }
.bvcc-mk .nav-lang { margin-right:2px; }

/* ── hero ── */
.bvcc-mk .hero { position:relative; max-width:var(--maxw); margin:0 auto; padding:88px 40px 64px; }
.bvcc-mk .hero-glow { position:absolute; inset:-120px 0 auto 0; height:560px; pointer-events:none;
  background:radial-gradient(ellipse 120% 60% at 50% 0%, rgba(212,175,55,.16), rgba(212,175,55,.04) 38%, transparent 66%); }
.bvcc-mk .hero-grid-tex { position:absolute; inset:0; opacity:.04; pointer-events:none;
  background-image:linear-gradient(rgba(212,175,55,.7) 1px,transparent 1px),linear-gradient(90deg,rgba(212,175,55,.7) 1px,transparent 1px);
  background-size:46px 46px; mask-image:radial-gradient(ellipse 80% 70% at 30% 30%, #000, transparent 75%); }
.bvcc-mk .hero-grid { position:relative; display:grid; grid-template-columns:1.18fr .82fr; gap:56px; align-items:center; }
.bvcc-mk .eyebrow { display:inline-flex; align-items:center; gap:10px; font-family:var(--font-plex-mono),monospace; font-size:11.5px; letter-spacing:.14em; text-transform:uppercase; color:var(--dim); margin:0 0 26px; }
.bvcc-mk .eyebrow-dot { width:7px; height:7px; border-radius:50%; background:var(--gold); box-shadow:0 0 0 4px rgba(212,175,55,.14),0 0 14px var(--gold-glow); }
.bvcc-mk .display { font-size:clamp(40px,6.2vw,82px); font-weight:800; line-height:1.02; letter-spacing:-0.035em; margin:0 0 26px; }
.bvcc-mk .display span { display:block; }
.bvcc-mk .display .gold-text { display:inline; }
.bvcc-mk .lede { font-size:clamp(15.5px,1.4vw,18px); line-height:1.62; color:var(--dim); max-width:38ch; margin:0 0 34px; }
.bvcc-mk .hero-actions { display:flex; flex-wrap:wrap; gap:14px; margin-bottom:20px; }
.bvcc-mk .recover-line { font-size:13.5px; color:var(--muted); margin:0; }

/* ── account card ── */
.bvcc-mk .hero-aside { position:relative; display:flex; justify-content:center; }
.bvcc-mk .card-glow { position:absolute; inset:-10%; background:radial-gradient(circle at 50% 40%, var(--gold-glow), transparent 62%); filter:blur(40px); opacity:.5; pointer-events:none; }
.bvcc-mk .acct {
  position:relative; width:100%; max-width:380px;
  background:linear-gradient(165deg,#11151f,#0a0d15); border:1px solid var(--line-hi);
  border-radius:20px; padding:26px 26px 22px;
  box-shadow:0 40px 80px -40px rgba(0,0,0,.85), inset 0 1px 0 rgba(255,255,255,.05);
  transition:transform .6s var(--ease);
}
.bvcc-mk .acct:hover { transform:translateY(-5px); }
.bvcc-mk .acct-top { display:flex; align-items:center; justify-content:space-between; margin-bottom:20px; }
.bvcc-mk .hero-tabs { display:inline-flex; gap:4px; padding:4px; margin:0 0 22px; border:1px solid var(--line-hi); border-radius:999px; background:rgba(255,255,255,.02); }
.bvcc-mk .hero-tab { font-family:var(--font-plex-mono),monospace; font-size:10.5px; letter-spacing:.12em; text-transform:uppercase; color:var(--dim); background:transparent; border:0; border-radius:999px; padding:7px 13px; cursor:pointer; transition:color .2s, background .2s; }
.bvcc-mk .hero-tab:hover { color:var(--text); }
.bvcc-mk .hero-tab.is-on { color:#0a0a0a; background:var(--grad-gold); }
.bvcc-mk .hero-tab:focus-visible { outline:2px solid var(--gold); outline-offset:2px; }
.bvcc-mk .hero-grid.is-quantum { grid-template-columns:1.25fr 1fr; gap:44px; }
.bvcc-mk .hero-boards { position:relative; width:100%; aspect-ratio:1100/646; }
.bvcc-mk .hero-board { position:absolute; inset:0; margin:auto; width:100%; height:100%; object-fit:contain; opacity:0;
  filter:drop-shadow(0 34px 40px rgba(0,0,0,.65)); animation:mkBoard 10s var(--ease) infinite; }
@keyframes mkBoard {
  0% { opacity:0; transform:translateY(10px) scale(.97); }
  4.5% { opacity:1; transform:none; }
  22.5% { opacity:1; transform:translateY(-4px); }
  27% { opacity:0; transform:translateY(-10px) scale(.99); }
  100% { opacity:0; transform:translateY(-10px) scale(.99); }
}
@media (prefers-reduced-motion:reduce){ .bvcc-mk .hero-board { animation:none; } .bvcc-mk .hero-board:first-child { opacity:1; } }
.bvcc-mk .quantum-shots-label { display:flex; align-items:center; gap:10px; margin:56px 0 16px; font-family:var(--font-plex-mono),monospace;
  font-size:11.5px; letter-spacing:.14em; text-transform:uppercase; color:var(--dim); }
.bvcc-mk .quantum-shots { display:grid; grid-template-columns:repeat(4,1fr); gap:16px; }
.bvcc-mk .quantum-shots figure { margin:0; }
.bvcc-mk .quantum-shots img { display:block; width:100%; height:auto; border-radius:12px; border:1px solid var(--line-hi); }
.bvcc-mk .quantum-shots figcaption { margin-top:9px; font-size:12.5px; line-height:1.5; color:var(--dim); }
@media (max-width:900px){ .bvcc-mk .quantum-shots { grid-template-columns:repeat(2,1fr); } .bvcc-mk .quantum-shots-label { margin-top:40px; } }
.bvcc-mk .acct-logo { width:120px; height:120px; border-radius:13px; border:1px solid var(--line-hi); background:#000; object-fit:cover; }
.bvcc-mk .acct-chip { font-family:var(--font-plex-mono),monospace; font-size:10px; letter-spacing:.12em; text-transform:uppercase; color:var(--gold); padding:6px 11px; border:1px solid var(--line-hi); border-radius:999px; background:var(--gold-dim); }
.bvcc-mk .acct-kicker { font-family:var(--font-plex-mono),monospace; font-size:10.5px; letter-spacing:.12em; text-transform:uppercase; color:var(--muted); margin:0 0 6px; }
.bvcc-mk .acct-addr { font-size:21px; font-weight:500; color:var(--text); margin:0 0 18px; letter-spacing:0.02em; }
.bvcc-mk .acct-rule { height:1px; background:linear-gradient(90deg,var(--line-hi),transparent); margin-bottom:16px; }
.bvcc-mk .acct-rows { margin:0 0 20px; display:flex; flex-direction:column; gap:11px; }
.bvcc-mk .acct-rows div { display:flex; justify-content:space-between; align-items:baseline; gap:14px; }
.bvcc-mk .acct-rows dt { font-size:12.5px; color:var(--dim); }
.bvcc-mk .acct-rows dd { margin:0; font-size:12.5px; color:var(--text); }
.bvcc-mk .acct-seal { display:flex; align-items:center; gap:13px; justify-content:flex-start; padding-top:16px; border-top:1px solid var(--line); }
.bvcc-mk .seal-ring { width:44px; height:44px; border-radius:50%; border:1.5px solid var(--gold); display:grid; place-items:center; color:var(--gold); position:relative; box-shadow:0 0 18px -4px var(--gold-glow); }
.bvcc-mk .seal-ring::after { content:''; position:absolute; inset:4px; border-radius:50%; border:1px dashed var(--line-hi); }
.bvcc-mk .seal-glyph { font-size:19px; }
.bvcc-mk .seal-text { font-family:var(--font-plex-mono),monospace; font-size:10px; letter-spacing:.1em; text-transform:uppercase; color:var(--dim); line-height:1.4; }
.bvcc-mk .perm-budget { margin-bottom:18px; }
.bvcc-mk .perm-budget-head { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:9px; }
.bvcc-mk .perm-budget-head span:first-child { font-size:12.5px; color:var(--dim); }
.bvcc-mk .perm-budget-head .mono { font-size:12.5px; color:var(--text); }
.bvcc-mk .perm-bar { height:7px; border-radius:99px; background:rgba(255,255,255,.06); overflow:hidden; }
.bvcc-mk .perm-bar span { display:block; height:100%; border-radius:99px; background:var(--grad-gold); box-shadow:0 0 12px -2px var(--gold-glow); }
.bvcc-mk .perm-live { color:var(--green); font-size:12.5px; }

/* ── ticker ── */
.bvcc-mk .ticker { border-top:1px solid var(--line); border-bottom:1px solid var(--line); overflow:hidden; padding:15px 0; background:var(--surface-2); }
.bvcc-mk .ticker-track { display:flex; white-space:nowrap; width:max-content; animation:mkScroll 36s linear infinite; }
.bvcc-mk .ticker-item { font-size:15px; font-weight:600; color:var(--dim); padding:0 24px; display:inline-flex; align-items:center; gap:11px; letter-spacing:.02em; }
.bvcc-mk .ticker-logo { width:18px; height:18px; border-radius:50%; object-fit:cover; background:#fff; flex-shrink:0; }
.bvcc-mk .ticker-dot { color:var(--gold); font-size:9px; align-self:center; margin-left:13px; }
@keyframes mkScroll { from{transform:translateX(0);} to{transform:translateX(-33.33%);} }

/* ── section index ── */
.bvcc-mk .section-index { font-family:var(--font-plex-mono),monospace; font-size:11.5px; letter-spacing:.16em; text-transform:uppercase; color:var(--gold); margin:0 0 22px; }

/* ── h2 ── */
.bvcc-mk .h2 { font-size:clamp(27px,3.4vw,44px); font-weight:800; line-height:1.1; letter-spacing:-0.03em; margin:0; max-width:20ch; }

/* FAQ */
.bvcc-mk .faq { max-width:var(--maxw); margin:0 auto; padding:16px 40px 110px; border-top:1px solid var(--line); }
.bvcc-mk .faq .section-index { margin-bottom:18px; }
.bvcc-mk .faq-list { margin-top:44px; max-width:840px; }
.bvcc-mk .faq-item { padding:26px 2px; border-top:1px solid var(--line); }
.bvcc-mk .faq-item:last-child { border-bottom:1px solid var(--line); }
.bvcc-mk .faq-q { font-size:clamp(17px,1.5vw,19px); font-weight:700; line-height:1.35; letter-spacing:-0.01em; color:var(--text); margin:0 0 10px; }
.bvcc-mk .faq-a { font-size:15.5px; line-height:1.66; color:var(--dim); margin:0; max-width:72ch; }
.bvcc-mk .h2 .gold-text { display:inline; }

.bvcc-mk .about { max-width:var(--maxw); margin:0 auto; padding:108px 40px; border-top:1px solid var(--line); }
.bvcc-mk .about-connect { margin-top:48px; display:flex; flex-wrap:wrap; align-items:center; gap:16px 26px; }
.bvcc-mk .about-connect-label { font-size:11.5px; letter-spacing:.16em; text-transform:uppercase; color:var(--gold); }
.bvcc-mk .about-social { display:flex; flex-wrap:wrap; gap:22px; }
.bvcc-mk .about-social a { color:var(--dim); font-size:14px; font-weight:500; transition:color .2s var(--ease); }
.bvcc-mk .about-social a:hover { color:var(--gold-hi); }
.bvcc-mk .about-updated { margin-left:auto; font-size:12px; color:var(--muted); }

/* ── manifesto ── */
.bvcc-mk .manifesto { max-width:1000px; margin:0 auto; padding:118px 40px 108px; text-align:center; }
.bvcc-mk .quote { font-size:clamp(25px,3.7vw,44px); font-weight:700; line-height:1.24; letter-spacing:-0.028em; margin:0 auto 24px; max-width:22ch; color:var(--text); }
.bvcc-mk .quote-by { font-size:11.5px; letter-spacing:.12em; text-transform:uppercase; color:var(--muted); }

/* ── capabilities ── */
.bvcc-mk .caps { max-width:var(--maxw); margin:0 auto; padding:0 40px 110px; }
.bvcc-mk .caps-head { max-width:780px; margin-bottom:56px; }
.bvcc-mk .caps-head .section-index { margin-bottom:18px; }
.bvcc-mk .caps-list { list-style:none; margin:0; padding:0; }
.bvcc-mk .cap { display:grid; grid-template-columns:110px 1fr; gap:30px; padding:38px 0; border-top:1px solid var(--line); transition:border-color .3s; }
.bvcc-mk .cap:last-child { border-bottom:1px solid var(--line); }
.bvcc-mk .cap:hover { border-top-color:var(--line-hi); }
.bvcc-mk .cap-n { font-size:50px; font-weight:800; line-height:.9; letter-spacing:-0.04em;
  background:var(--grad-gold); -webkit-background-clip:text; background-clip:text; color:transparent; -webkit-text-fill-color:transparent; }
.bvcc-mk .cap-body { max-width:64ch; }
.bvcc-mk .cap-title { font-size:23px; font-weight:700; margin:0 0 11px; letter-spacing:-0.02em; color:var(--text); }
.bvcc-mk .cap-text { font-size:15.5px; line-height:1.62; color:var(--dim); margin:0 0 16px; }
.bvcc-mk .cap-tag { font-size:10.5px; letter-spacing:.1em; text-transform:uppercase; color:var(--gold); padding:5px 12px; border:1px solid var(--line-hi); border-radius:999px; display:inline-block; background:var(--gold-dim); }

/* ── how ── */
.bvcc-mk .how { background:var(--surface-2); border-top:1px solid var(--line); border-bottom:1px solid var(--line); padding:90px 40px; }
.bvcc-mk .how-inner { max-width:1160px; margin:0 auto; }
.bvcc-mk .how-inner .section-index { margin-bottom:44px; }
.bvcc-mk .how-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:0; }
.bvcc-mk .step { padding:0 28px; border-left:1px solid var(--line); }
.bvcc-mk .step:first-child { padding-left:0; border-left:0; }
.bvcc-mk .step-k { font-size:13px; color:var(--gold); display:block; margin-bottom:16px; letter-spacing:.1em; }
.bvcc-mk .step-t { font-size:18px; font-weight:700; margin:0 0 9px; color:var(--text); letter-spacing:-0.02em; }
.bvcc-mk .step-d { font-size:14px; line-height:1.55; color:var(--muted); margin:0; }

/* ── security ── */
.bvcc-mk .security { position:relative; border-bottom:1px solid var(--line); padding:106px 40px; overflow:hidden; }
.bvcc-mk .sec-glow { position:absolute; inset:auto -10% -40% auto; width:60%; height:120%; background:radial-gradient(ellipse 50% 50% at 80% 100%, rgba(212,175,55,.08), transparent 70%); pointer-events:none; }
.bvcc-mk .sec-inner { position:relative; max-width:1160px; margin:0 auto; display:grid; grid-template-columns:1.05fr .95fr; gap:60px; align-items:start; }
.bvcc-mk .sec-lede { font-size:16px; line-height:1.64; color:var(--dim); margin:24px 0 0; max-width:44ch; }
.bvcc-mk .sec-stats { margin:0; display:grid; grid-template-columns:1fr 1fr; gap:22px; }
.bvcc-mk .sec-stat { display:flex; gap:13px; padding:20px 18px; background:var(--surface); border:1px solid var(--line); border-radius:14px; transition:border-color .3s, transform .3s var(--ease); }
.bvcc-mk .sec-stat:hover { border-color:var(--line-hi); transform:translateY(-3px); }
.bvcc-mk .sec-check { color:var(--green); font-size:14px; font-weight:700; margin-top:1px; }
.bvcc-mk .sec-stat dt { font-size:13.5px; color:var(--gold); margin-bottom:7px; letter-spacing:.02em; }
.bvcc-mk .sec-stat dd { margin:0; font-size:13.5px; line-height:1.5; color:var(--dim); }

/* ── agents ── */
.bvcc-mk .agents { max-width:var(--maxw); margin:0 auto; padding:108px 40px; }
.bvcc-mk .agents-grid { display:grid; grid-template-columns:.92fr 1.08fr; gap:60px; align-items:center; }
.bvcc-mk .agents-lede { font-size:16px; line-height:1.62; color:var(--dim); margin:22px 0 28px; max-width:40ch; }
.bvcc-mk .agents-list { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:1fr 1fr; gap:1px; background:var(--line); border:1px solid var(--line); border-radius:16px; overflow:hidden; }
.bvcc-mk .agents-list li { background:var(--surface); padding:24px 22px; display:flex; gap:13px; transition:background .3s; }
.bvcc-mk .agents-list li:hover { background:#11151f; }
.bvcc-mk .agent-tick { color:var(--gold); font-size:14px; line-height:1.5; }
.bvcc-mk .agents-list h4 { font-size:16px; font-weight:700; margin:0 0 6px; color:var(--text); letter-spacing:-0.01em; }
.bvcc-mk .agents-list p { font-size:13px; line-height:1.5; color:var(--muted); margin:0; }

/* ── connect (AI assistants / MCP) ── */
.bvcc-mk .connect { max-width:var(--maxw); margin:0 auto; padding:108px 40px; border-top:1px solid var(--line); }
.bvcc-mk .connect-grid { display:grid; grid-template-columns:1.05fr 1fr; gap:56px; align-items:center; }
.bvcc-mk .connect-lede { font-size:16px; line-height:1.64; color:var(--dim); margin:22px 0 24px; max-width:46ch; }
.bvcc-mk .connect-clients-label { font-size:10.5px; letter-spacing:.14em; text-transform:uppercase; color:var(--muted); margin:0 0 12px; }
.bvcc-mk .connect-clients { display:flex; flex-wrap:wrap; gap:10px; margin:0 0 28px; }
.bvcc-mk .client-chip { font-family:var(--font-plex-mono),monospace; font-size:12px; letter-spacing:.02em; color:var(--text); padding:8px 14px; border:1px solid var(--line-hi); border-radius:999px; background:var(--gold-dim); }
.bvcc-mk .connect-points { list-style:none; margin:30px 0 0; padding:0; display:grid; gap:16px; }
.bvcc-mk .connect-points li { display:flex; gap:13px; }
.bvcc-mk .connect-tick { color:var(--gold); font-size:14px; line-height:1.5; }
.bvcc-mk .connect-points h4 { font-size:15px; font-weight:700; margin:0 0 4px; color:var(--text); letter-spacing:-0.01em; }
.bvcc-mk .connect-points p { font-size:13.5px; line-height:1.5; color:var(--muted); margin:0; }
.bvcc-mk .connect-catalogs { margin-top:52px; padding-top:34px; border-top:1px solid var(--line); }
.bvcc-mk .catalog-row { display:flex; flex-wrap:wrap; gap:10px; margin-top:14px; }
.bvcc-mk .catalog-chip { display:inline-flex; align-items:center; gap:7px; font-family:var(--font-plex-mono),monospace; font-size:12px; letter-spacing:.02em; color:var(--dim); padding:9px 15px; border:1px solid var(--line-hi); border-radius:999px; background:var(--surface); transition:color .25s, border-color .25s, background .25s; }
.bvcc-mk .catalog-chip:hover { color:var(--text); border-color:var(--gold); background:var(--gold-dim); }
.bvcc-mk .catalog-ext { color:var(--gold); font-size:11px; }

/* ── open source ── */
.bvcc-mk .oss { max-width:var(--maxw); margin:0 auto; padding:6px 40px 108px; }
.bvcc-mk .oss-grid { display:grid; grid-template-columns:1fr 1.05fr; gap:56px; align-items:center; }
.bvcc-mk .oss-lede { font-size:16px; line-height:1.64; color:var(--dim); margin:22px 0 28px; max-width:46ch; }
.bvcc-mk .oss-term { background:#0a0d15; border:1px solid var(--line-hi); border-radius:16px; overflow:hidden; box-shadow:0 34px 74px -42px rgba(0,0,0,.9); }
.bvcc-mk .term-head { display:flex; align-items:center; gap:7px; padding:13px 16px; border-bottom:1px solid var(--line); background:rgba(255,255,255,.02); }
.bvcc-mk .term-dot { width:11px; height:11px; border-radius:50%; background:rgba(255,255,255,.13); }
.bvcc-mk .term-dot:first-child { background:rgba(212,175,55,.75); }
.bvcc-mk .term-title { margin-left:8px; font-size:11.5px; color:var(--muted); letter-spacing:.03em; }
.bvcc-mk .term-body { padding:20px 18px; font-size:12px; line-height:1.95; overflow:hidden; }
.bvcc-mk .t-line { margin:0; color:var(--dim); white-space:pre-wrap; word-break:break-word; padding-left:16px; text-indent:-16px; }
.bvcc-mk .t-prompt { color:var(--gold); margin-right:7px; }
.bvcc-mk .t-ok { color:var(--green); }

/* ── ledger ── */
.bvcc-mk .ledger { background:var(--surface-2); border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
.bvcc-mk .ledger-grid { max-width:1160px; margin:0 auto; display:grid; grid-template-columns:1fr 1fr; }
.bvcc-mk .fees { padding:88px 56px 88px 0; }
.bvcc-mk .nets { padding:88px 0 88px 56px; border-left:1px solid var(--line); }
.bvcc-mk .fee-row { display:flex; align-items:center; gap:20px; padding:18px 0; border-bottom:1px solid var(--line); }
.bvcc-mk .fee-pct { font-size:48px; font-weight:800; letter-spacing:-0.04em; line-height:1; min-width:140px; }
.bvcc-mk .fee-label { display:flex; flex-direction:column; gap:3px; }
.bvcc-mk .fee-label strong { font-size:15.5px; font-weight:700; color:var(--text); letter-spacing:-0.01em; }
.bvcc-mk .fee-label span { font-size:13px; color:var(--muted); }
.bvcc-mk .fees-note { font-size:14.5px; line-height:1.6; color:var(--dim); margin:24px 0 0; max-width:38ch; }
.bvcc-mk .net-list { list-style:none; margin:0 0 20px; padding:0; }
.bvcc-mk .net-list li { font-size:24px; font-weight:700; padding:13px 0; border-bottom:1px solid var(--line); display:flex; align-items:center; gap:16px; color:var(--text); letter-spacing:-0.02em; }
.bvcc-mk .net-n { font-size:12px; font-weight:500; color:var(--gold); align-self:center; }
.bvcc-mk .net-logo { width:26px; height:26px; border-radius:50%; object-fit:cover; background:#fff; flex-shrink:0; }
.bvcc-mk .net-testnet { font-size:12px; letter-spacing:.06em; color:var(--green); }

/* ── cta ── */
.bvcc-mk .cta { position:relative; text-align:center; padding:124px 40px; overflow:hidden; }
.bvcc-mk .cta-glow { position:absolute; inset:0; pointer-events:none; background:radial-gradient(ellipse 80% 70% at 50% 100%, rgba(212,175,55,.14), transparent 62%); }
.bvcc-mk .cta-logo { position:relative; width:120px; height:120px; border-radius:17px; border:1px solid var(--line-hi); background:#000; margin:0 auto 30px; object-fit:cover; box-shadow:0 0 40px -8px var(--gold-glow); }
.bvcc-mk .cta-title { position:relative; font-size:clamp(32px,5vw,62px); font-weight:800; line-height:1.06; letter-spacing:-0.035em; margin:0 0 38px; }
.bvcc-mk .cta-title .gold-text { display:inline; }
.bvcc-mk .cta-actions { position:relative; display:flex; gap:14px; justify-content:center; flex-wrap:wrap; }
.bvcc-mk .cta-error { position:relative; color:#fc8181; font-size:13px; margin:22px 0 0; }

/* ── footer ── */
.bvcc-mk .footer { background:var(--surface-2); padding:66px 40px 34px; border-top:1px solid var(--line); }
.bvcc-mk .footer-grid { max-width:1160px; margin:0 auto; display:grid; grid-template-columns:2fr 1fr 1fr 1fr; gap:40px; padding-bottom:46px; border-bottom:1px solid var(--line); }
.bvcc-mk .footer-brand .brand { margin-bottom:16px; }
.bvcc-mk .footer-tag { font-size:13.5px; line-height:1.6; color:var(--muted); margin:0; max-width:34ch; }
.bvcc-mk .footer-col { display:flex; flex-direction:column; gap:12px; align-items:flex-start; }
.bvcc-mk .footer-h { font-family:var(--font-plex-mono),monospace; font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:var(--gold); margin-bottom:4px; }
.bvcc-mk .footer-link { background:none; border:none; color:var(--dim); font-size:14px; text-decoration:none; padding:0; text-align:left; transition:color .2s; }
.bvcc-mk .footer-link:hover { color:var(--text); }
.bvcc-mk .footer-static { font-size:13px; color:var(--muted); }
.bvcc-mk .footer-legal { max-width:1160px; margin:22px auto 0; display:flex; flex-wrap:wrap; align-items:center; gap:10px 20px; }
.bvcc-mk .footer-legal-h { font-family:var(--font-plex-mono),monospace; font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:var(--gold); margin-right:4px; }
.bvcc-mk .footer-legal .footer-link { font-size:13px; }
.bvcc-mk .footer-base { max-width:1160px; margin:24px auto 0; display:flex; justify-content:space-between; gap:16px; }
.bvcc-mk .footer-base span { font-size:11px; letter-spacing:.04em; color:var(--muted); }

/* ── responsive ── */
@media (max-width:1000px){
  .bvcc-mk .hero-grid{ grid-template-columns:1fr; gap:48px; }
  .bvcc-mk .hero-grid.is-quantum{ grid-template-columns:1fr; gap:40px; }
  .bvcc-mk .hero-aside{ justify-content:flex-start; }
  .bvcc-mk .sec-inner,.bvcc-mk .agents-grid,.bvcc-mk .oss-grid,.bvcc-mk .connect-grid{ grid-template-columns:1fr; gap:40px; }
  .bvcc-mk .how-grid{ grid-template-columns:1fr 1fr; gap:36px 0; }
  .bvcc-mk .step{ padding:0 24px; }
  .bvcc-mk .step:nth-child(odd){ padding-left:0; border-left:0; }
}
@media (max-width:720px){
  .bvcc-mk .nav-links{ display:none; }
  .bvcc-mk .nav-cta .icon-btn{ display:none; }
  .bvcc-mk .oss{ padding-left:20px; padding-right:20px; }
  .bvcc-mk .faq{ padding-left:20px; padding-right:20px; }
  .bvcc-mk .term-body{ font-size:11px; }
  .bvcc-mk .nav-inner{ padding:13px 20px; }
  .bvcc-mk .hero{ padding:56px 20px 48px; }
  .bvcc-mk .manifesto{ padding:78px 20px; }
  .bvcc-mk .caps,.bvcc-mk .agents,.bvcc-mk .how,.bvcc-mk .security,.bvcc-mk .cta,.bvcc-mk .connect{ padding-left:20px; padding-right:20px; }
  .bvcc-mk .cap{ grid-template-columns:1fr; gap:12px; }
  .bvcc-mk .cap-n{ font-size:38px; }
  .bvcc-mk .how-grid{ grid-template-columns:1fr; }
  .bvcc-mk .step{ padding:22px 0 0; border-left:0; border-top:1px solid var(--line); }
  .bvcc-mk .step:first-child{ border-top:0; padding-top:0; }
  .bvcc-mk .sec-stats{ grid-template-columns:1fr; }
  .bvcc-mk .agents-list{ grid-template-columns:1fr; }
  .bvcc-mk .ledger-grid{ grid-template-columns:1fr; }
  .bvcc-mk .fees{ padding:56px 0 36px; }
  .bvcc-mk .nets{ padding:36px 0 56px; border-left:0; border-top:1px solid var(--line); }
  .bvcc-mk .footer-grid{ grid-template-columns:1fr 1fr; gap:30px; }
  .bvcc-mk .footer-base{ flex-direction:column; gap:8px; }
}
`
