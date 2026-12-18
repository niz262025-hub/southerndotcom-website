import PropTypes from 'prop-types';
import { AccountPreview } from './AccountPreview';
import { AuthPortal } from './AuthPortal';
import { AuthNav, SessionProvider } from './session';
import { PublicProductAction, PublicProductStatus, PublicTrialNotice } from './PublicCommercial';
import { PUBLIC_SUBSCRIPTION_NOTICE } from './publicAvailability';
import { FoundersPromo } from './FoundersPromo';
import { AdminAudit } from './AdminAudit';
import { useEffect, useState } from 'react';
import {
  AcceptableUsePage,
  CookiePolicyPage,
  PrivacyPolicyPage,
  RefundCancellationPage,
  TermsOfServicePage,
} from './legalPages';

const companyDetails = {
  brand: 'MYOPS',
  legalEntity: 'Southern Dotcom Enterprise',
  registration: '202303050959 (003472425-X)',
  phone: '012-271 9377',
  phoneHref: 'tel:+60122719377',
  website: 'https://www.myops.com.my',
  supportEmail: 'southerndotcom8@gmail.com',
};

const products = [
  {
    slug: 'opsfinance',
    name: 'OpsFinance',
    tag: ['Accounting &', 'Financial Management'],
    icon: 'FX',
    accent: 'purple',
    art: 'opsfinance',
    href: '/solutions/opsfinance',
    summary: 'Keep accounting, cash flow and accountability aligned.',
  },
  {
    slug: 'opsflow',
    name: 'OpsFlow',
    tag: ['Retail POS &', 'Inventory Management'],
    icon: 'FL',
    accent: 'blue',
    art: 'opsflow',
    href: '/solutions/opsflow',
    summary: 'Manage retail sales, purchases, stock and cash flow.',
  },
  {
    slug: 'opsp',
    name: 'OpsPS',
    tag: ['Personal Shopper', 'Operations'],
    icon: 'PS',
    accent: 'pink',
    art: 'opsps',
    href: '/solutions/opsp',
    summary: 'Manage products, trips, orders and customers in one workflow.',
  },
  {
    slug: 'opshr',
    name: 'OpsHR',
    tag: ['Human Resources', 'Management'],
    icon: 'HR',
    accent: 'teal',
    art: 'opshr',
    href: '/solutions/opshr',
    badgeFormat: 'svg',
    summary: 'Employee records and HR workflows (commercial release pending).',
  },
  {
    "slug": "opsrental",
    "name": "OpsRental",
    "tag": [
      "Property & Tenancy",
      "Management"
    ],
    "icon": "RN",
    "accent": "purple",
    "art": "opsrental",
    "href": "/solutions/opsrental",
    "summary": "Manage rentals, agreements, payments and maintenance tickets."
  },
  {
    slug: 'opswms',
    name: 'OpsWMS',
    tag: ['Warehouse', 'Management System'],
    icon: 'WM',
    accent: 'teal',
    art: 'opswms',
    comingSoon: true,
    summary: 'Track warehouse stock, locations and movements.',
  },
  {
    "slug": "opssmarthome",
    "name": "OpsSmartHome",
    "tag": [
      "Smart Home",
      "Management & Automation"
    ],
    "icon": "SH",
    "accent": "purple",
    "art": "opssmarthome",
    "comingSoon": true,
    "summary": "Manage connected home devices and routines."
  },
  {
    "slug": "opsclinic",
    "name": "OpsClinic",
    "tag": [
      "Clinic Management",
      "System"
    ],
    "icon": "CL",
    "accent": "pink",
    "art": "opsclinic",
    "comingSoon": true,
    "summary": "Plan clinic workflows, visits and patient operations."
  },
  {
    "slug": "opslife",
    "name": "OpsLife",
    "tag": [
      "Your Personal",
      "Life Manager"
    ],
    "icon": "LF",
    "accent": "pink",
    "art": "opslife",
    "comingSoon": true,
    "summary": "Keep personal finances, tasks, shopping and events organized."
  },
];

const topNavItems = [
  { label: 'Solutions', href: '/solutions' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'About', href: '/about' },
  { label: 'Resources', href: '/resources' },
  { label: 'FAQ', href: '/faq' },
  { label: 'Contact', href: '/contact' },
];

const digitalDevelopmentScope = [
  'Company Website Development',
  'E-commerce Website',
  'Business Web Application',
  'Customer Portal',
  'Internal Management System',
  'Booking & Appointment System',
  'Business Dashboard',
  'Database & Business Automation',
  'Mobile-Responsive Applications',
  'Custom API & System Integration',
  'Custom Business Software',
];

const faqItems = [
  {
    q: 'What is MYOPS?',
    a: 'MYOPS is a connected business operations ecosystem that helps teams coordinate products, services, workflows and business operations from one operating layer.',
  },
  {
    q: 'Can I explore each solution separately?',
    a: 'Yes. Each MYOPS solution has its own product page and can be explored independently while remaining connected through the wider ecosystem.',
  },
  {
    q: 'Does MYOPS support operating teams in Malaysia?',
    a: 'MYOPS is positioned for businesses operating in the Malaysian market and supports workflow, marketplace and financial operations in a single platform ecosystem.',
  },
  {
    q: 'Can I start a free trial now?',
    a: 'Free trials are not open on the public MYOPS website yet. When an eligible trial opens, it runs for 168 hours (7 days) from activation, with 30 counted operations per application. Account registration does not activate a trial.',
  },
  {
    q: 'Can I buy a subscription now?',
    a: PUBLIC_SUBSCRIPTION_NOTICE,
  },
  {
    q: 'How do I access an available application?',
    a: 'Sign in to your central MYOPS account and use its authorized application launch. Coming Soon applications cannot be opened or purchased.',
  },
  {
    q: 'How do I contact the team?',
    a: 'Use the contact page, email southerndotcom8@gmail.com or call 012-271 9377 for direct support and business enquiries.',
  },
];

const resources = [
  { title: 'Website privacy overview', href: '/privacy', type: 'Policy' },
  { title: 'Terms of service', href: '/terms', type: 'Policy' },
  { title: 'Cookie notice', href: '/cookies', type: 'Policy' },
  { title: 'Refund and cancellation', href: '/refund-cancellation', type: 'Policy' },
  { title: 'Acceptable use policy', href: '/acceptable-use', type: 'Policy' },
  { title: 'PDPA notice', href: '/pdpa', type: 'Policy' },
];

const buildMode = import.meta.env?.MODE ?? 'production';
const customerAuthEnabled = ['preview-auth', 'production-auth'].includes(buildMode);
const portal = (mode) => customerAuthEnabled
  ? <AuthPortal mode={mode} production={buildMode === 'production-auth'} />
  : <AccountPreview mode={['dashboard', 'login', 'register'].includes(mode) ? mode : 'login'} />;

const routes = {
  '/': MyOpsHomePage,
  '/login': () => <PageShell>{portal('login')}</PageShell>,
  '/register': () => <PageShell>{portal('register')}</PageShell>,
  '/verify-email': () => <PageShell>{portal('verify')}</PageShell>,
  '/forgot-password': () => <PageShell>{portal('forgot')}</PageShell>,
  '/account/update-password': () => <PageShell>{portal('reset')}</PageShell>,
  '/auth/callback': () => <PageShell>{portal('callback')}</PageShell>,
  '/account': () => <PageShell>{portal('dashboard')}</PageShell>,
  '/admin/audit': () => <PageShell>{customerAuthEnabled ? <AdminAudit /> : portal('login')}</PageShell>,
  '/solutions': SolutionsPage,
  '/solutions/opsp': SolutionPage,
  '/solutions/opsfinance': SolutionPage,
  '/solutions/opsflow': SolutionPage,
  '/solutions/opshr': SolutionPage,
  '/solutions/opsrental': SolutionPage,
  '/solutions/business-website-application-development': BusinessWebsiteDevelopmentPage,
  '/services/web-and-business-applications': BusinessWebsiteDevelopmentPage,
  '/pricing': PricingPage,
  '/about': AboutPage,
  '/contact': ContactPage,
  '/faq': FaqPage,
  '/resources': ResourcesPage,
  '/privacy': PrivacyPolicyPage,
  '/terms': TermsOfServicePage,
  '/cookies': CookiePolicyPage,
  '/refund-cancellation': RefundCancellationPage,
  '/acceptable-use': AcceptableUsePage,
  '/pdpa': PDPAPage,
};

const siteBaseUrl = 'https://www.myops.com.my';

const pageMeta = {
  '/': {
    title: 'MYOPS | Business Operations Software Malaysia',
    description: 'MYOPS brings together business operations software, workflow coordination, and service management tools for modern businesses in Malaysia.',
    ogTitle: 'MYOPS | Business Operations Software Malaysia',
    ogDescription: 'Connected business operations software, service coordination, and management tools for growing businesses in Malaysia.',
  },
  '/solutions': {
    title: 'Solutions | MYOPS',
    description: 'Explore the MYOPS ecosystem of operations, commerce, finance and workflow tools.',
    ogTitle: 'MYOPS Solutions',
    ogDescription: 'Connected operational solutions for commerce, service workflows, finance and business automation.',
  },
  '/solutions/opsp': {
    title: 'OpsPS | MYOPS',
    description: 'OpsPS supports product, trip, order and customer operations in one streamlined operational workflow.',
    ogTitle: 'OpsPS | MYOPS',
    ogDescription: 'Operations support for trips, products, orders and customer coordination.',
  },
  '/solutions/opsfinance': {
    title: 'OpsFinance | MYOPS',
    description: 'OpsFinance helps organisations bring accounting and financial visibility into their operating workflows.',
    ogTitle: 'OpsFinance | MYOPS',
    ogDescription: 'Financial management and accountability across the operations ecosystem.',
  },
  '/solutions/opsflow': {
    title: 'OpsFlow | MYOPS',
    description: 'OpsFlow helps retailers manage point-of-sale transactions, purchases, inventory and daily cash flow.',
    ogTitle: 'OpsFlow | MYOPS',
    ogDescription: 'Retail POS, inventory and purchasing in one MYOPS application.',
  },
  '/solutions/opshr': {
    title: 'OpsHR | MYOPS', description: 'Explore planned employee records and HR workflows.',
    ogTitle: 'OpsHR | MYOPS', ogDescription: 'Employee management and HR workflows in MYOPS.'
  },
  '/solutions/opsrental': {
    title: 'OpsRental | MYOPS', description: 'Explore planned property and tenancy management workflows.',
    ogTitle: 'OpsRental | MYOPS', ogDescription: 'Property and tenancy management in MYOPS.'
  },
  '/solutions/business-website-application-development': {
    title: 'Business Website & Application Development | MYOPS',
    description: 'Southern Dotcom builds professional websites and custom business applications for businesses, including company websites, customer portals, dashboards, internal systems and business automation.',
    ogTitle: 'Business Website & Application Development | MYOPS',
    ogDescription: 'Professional websites and custom business applications from Southern Dotcom.',
  },
  '/services/web-and-business-applications': {
    title: 'Website & Business Application Development | Southern Dotcom',
    description: 'Southern Dotcom builds professional websites and custom business applications for businesses, including company websites, customer portals, dashboards, internal systems and business automation.',
    ogTitle: 'Website & Business Application Development | Southern Dotcom',
    ogDescription: 'Southern Dotcom helps businesses build websites, customer portals, dashboards and integrated digital systems.',
  },
  '/pricing': {
    title: 'Pricing | MYOPS',
    description: 'Review MYOPS product options and operational pricing for growing business ecosystems.',
    ogTitle: 'MYOPS Pricing',
    ogDescription: 'Flexible product choices for business operations, marketplace and workflow management.',
  },
  '/about': {
    title: 'About MYOPS | Southern Dotcom Enterprise',
    description: 'Learn about MYOPS and Southern Dotcom Enterprise, the company behind the MYOPS ecosystem.',
    ogTitle: 'About MYOPS',
    ogDescription: 'MYOPS by Southern Dotcom Enterprise: business operations ecosystem for modern teams.',
  },
  '/contact': {
    title: 'Contact MYOPS',
    description: 'Contact MYOPS for product enquiries, support, and business discussions.',
    ogTitle: 'Contact MYOPS',
    ogDescription: 'Speak with MYOPS for support, product enquiries, and business discussions.',
  },
  '/faq': {
    title: 'FAQ | MYOPS',
    description: 'Find answers to common MYOPS questions about solutions, support and operations.',
    ogTitle: 'MYOPS FAQ',
    ogDescription: 'Frequently asked questions about MYOPS business operations solutions.',
  },
  '/resources': {
    title: 'Resources | MYOPS',
    description: 'Explore MYOPS policies, resources and operational information for businesses and users.',
    ogTitle: 'MYOPS Resources',
    ogDescription: 'Policies, resources and operational information from MYOPS.',
  },
  '/privacy': {
    title: 'MYOPS Privacy Policy',
    description: 'Read the MYOPS privacy policy covering website use, data handling and operational services.',
    ogTitle: 'MYOPS Privacy Policy',
    ogDescription: 'Privacy policy for MYOPS and the business operations ecosystem.',
  },
  '/terms': {
    title: 'MYOPS Terms of Service',
    description: 'Review the MYOPS terms of service for business operations and operational services.',
    ogTitle: 'MYOPS Terms of Service',
    ogDescription: 'Terms of service for MYOPS and the ecosystem of operational solutions.',
  },
  '/cookies': {
    title: 'MYOPS Cookie Policy',
    description: 'Learn how MYOPS uses cookies on its website and related operational systems.',
    ogTitle: 'MYOPS Cookie Policy',
    ogDescription: 'Cookie policy for the MYOPS website and operational ecosystem.',
  },
  '/refund-cancellation': {
    title: 'MYOPS Refund & Cancellation Policy',
    description: 'Review the MYOPS refund and cancellation policy for service requests and support.',
    ogTitle: 'MYOPS Refund & Cancellation Policy',
    ogDescription: 'Refund and cancellation policy for operational services and support arrangements.',
  },
  '/acceptable-use': {
    title: 'MYOPS Acceptable Use Policy',
    description: 'Read the MYOPS acceptable use policy covering responsible use of the platform ecosystem.',
    ogTitle: 'MYOPS Acceptable Use Policy',
    ogDescription: 'MYOPS acceptable use policy for operational platforms and services.',
  },
  '/pdpa': {
    title: 'MYOPS PDPA Notice',
    description: 'Read the MYOPS PDPA notice covering personal data handling for the website and ecosystem.',
    ogTitle: 'MYOPS PDPA Notice',
    ogDescription: 'Personal Data Protection Act notice for MYOPS business operations ecosystem.',
  },
};

function normalizePath(pathname) {
  const filtered = pathname.split('?')[0].split('#')[0];
  const cleaned = filtered === '' ? '/' : filtered.replace(/\/+$/, '') || '/';
  return cleaned;
}

function LogoMark({ compact = false }) {
  return (
    <svg
      viewBox="0 0 120 120"
      className={compact ? 'brand-mark-svg compact' : 'brand-mark-svg'}
      role="img"
      aria-label="MYOPS logo"
    >
      <defs>
        <linearGradient id="myopsBrandGradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#EC167A" />
          <stop offset="45%" stopColor="#F0187A" />
          <stop offset="78%" stopColor="#FF8A00" />
          <stop offset="100%" stopColor="#8B3DFF" />
        </linearGradient>
      </defs>
      <path d="M25 92L60 22L95 92H82L60 52L38 92H25Z" fill="url(#myopsBrandGradient)" opacity="0.96" />
      <path d="M18 96L60 15L102 96H86L60 46L34 96H18Z" fill="none" stroke="#071B49" strokeWidth="6" strokeLinejoin="round" opacity="0.9" />
      <path d="M31 84V35H45L60 58L75 35H89V84H75V54L60 79L45 54V84H31Z" fill="#071B49" />
    </svg>
  );
}

LogoMark.propTypes = {
  compact: PropTypes.bool,
};

function updateSeoMeta(pathname) {
  const routeMeta = pageMeta[pathname] || pageMeta['/'];
  const pageUrl = `${siteBaseUrl}${pathname === '/' ? '/' : pathname}`;

  document.title = routeMeta.title;

  const metaDescription = document.querySelector('meta[name="description"]');
  if (metaDescription) {
    metaDescription.setAttribute('content', routeMeta.description);
  }

  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) {
    canonical.setAttribute('href', pageUrl);
  }

  const ogUrl = document.querySelector('meta[property="og:url"]');
  if (ogUrl) {
    ogUrl.setAttribute('content', pageUrl);
  }

  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) {
    ogTitle.setAttribute('content', routeMeta.ogTitle);
  }

  const ogDescription = document.querySelector('meta[property="og:description"]');
  if (ogDescription) {
    ogDescription.setAttribute('content', routeMeta.ogDescription);
  }
}

function SiteHeader() {
  return (
    <header className="topbar">
      <div className="container nav">
        <a href="/" className="brand" aria-label="MYOPS home">
          <span className="brand-mark">
            <LogoMark compact />
          </span>
          <span className="brand-wordmark">MYOPS</span>
        </a>

        <nav className="nav-links" aria-label="Main navigation">
          {topNavItems.map((item) => (
            <a key={item.href} href={item.href}>
              {item.label}
            </a>
          ))}
        </nav>
        <AuthNav />
      </div>
    </header>
  );
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-brand-block">
          <a href="/" className="brand" aria-label="MYOPS home">
            <span className="brand-mark">
              <LogoMark compact />
            </span>
            <span className="brand-wordmark">MYOPS</span>
          </a>
          <p>
            MYOPS brings together operations, marketplace, finance and workflow capabilities into one business technology ecosystem.
          </p>
          <div className="footer-contact-list">
            <a href={`mailto:${companyDetails.supportEmail}`}>{companyDetails.supportEmail}</a>
            <a href={companyDetails.phoneHref}>{companyDetails.phone}</a>
            <a href={companyDetails.website}>{companyDetails.website.replace('https://', '')}</a>
          </div>
        </div>

        <div className="footer-column">
          <h3>Solutions</h3>
          <a href="/solutions">Overview</a>
          <a href="/solutions/opsp">OpsPS</a>
          <a href="/solutions/opsfinance">OpsFinance</a>
          <a href="/solutions/opsflow">OpsFlow</a>
        </div>

        <div className="footer-column">
          <h3>Company</h3>
          <a href="/about">About</a>
          <a href="/pricing">Pricing</a>
          <a href="/resources">Resources</a>
          <a href="/contact">Contact</a>
        </div>

        <div className="footer-column">
          <h3>Legal</h3>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Terms</a>
          <a href="/cookies">Cookies</a>
          <a href="/refund-cancellation">Refund &amp; Cancellation</a>
          <a href="/acceptable-use">Acceptable Use</a>
          <a href="/pdpa">PDPA</a>
        </div>
      </div>

      <div className="container footer-bottom">
        <span>{companyDetails.legalEntity}</span>
        <span>Registration No. {companyDetails.registration}</span>
        <span>© 2026 MYOPS</span>
      </div>
    </footer>
  );
}

function PageShell({ children, pageClass = '' }) {
  return (
    <div className={`page-shell ${pageClass}`}>
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}

export function MyOpsHomePage() {
  return <LandingPage />;
}

PageShell.propTypes = {
  children: PropTypes.node.isRequired,
  pageClass: PropTypes.string,
};

function SectionIntro({ label, title, text }) {
  return (
    <div className="section-intro">
      <span className="eyebrow">{label}</span>
      <h2>{title}</h2>
      {text ? <p>{text}</p> : null}
    </div>
  );
}

SectionIntro.propTypes = {
  label: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  text: PropTypes.string,
};

function LandingPage() {
  return (
    <PageShell pageClass="landing-shell">
      <section className="hero">
        <div className="hero-assembly container">
          <div className="hero-content-layer">
            <a href="/" className="hero-logo" aria-label="MYOPS home">
              <img src="/images/myops-logo-wordmark.png" alt="MYOPS" width="397" height="102" />
            </a>
            <h1>
              Digital Solutions
              <br />
              for the Way
              <br />
              You Work
            </h1>
            <p>
              Practical business technology to manage, sell, operate and grow — in one ecosystem.
            </p>
            <div className="hero-actions">
              <a href="/solutions" className="btn btn-primary hero-cta">
                Explore Solutions <span aria-hidden="true">→</span>
              </a>
            </div>
          </div>

          <div className="hero-scene" aria-label="MYOPS platform overview">
            <img
              src="/images/myops-hero-bg.webp"
              alt="Two MYOPS characters looking at a laptop in front of the MYOPS orders dashboard"
              width="1536"
              height="617"
            />
          </div>
        </div>
      </section>

      <section className="content-section apps-section" id="applications">
        <div className="container">
          <SectionIntro label="Our Applications" title="Built for the way modern teams operate" />

          <div className="product-grid">
            {products.map((product) => (
              <article className={`product-card ${product.accent}`} key={product.name} data-application={product.slug}>
                <div className="product-art">
                  <img
                    src={`/images/approved/${product.art}-art.png`}
                    alt={`${product.name} illustration`}
                    width="322"
                    height="210"
                  />
                </div>
                <h3>{product.name}</h3>
                <p className="product-tagline">
                  {product.tag.map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </p>
                <p className="product-desc">
                  {product.summary}
                </p>
                <PublicProductAction product={product} />
              </article>
            ))}
          </div>
        </div>
      </section>

      <FoundersPromo production={buildMode === 'production-auth'} />

      <section className="content-section alt-panel home-benefits">
        <div className="container">
          <div>
            <SectionIntro
              label="Ecosystem"
              title="One ecosystem. A clearer way to work."
              text="Connect your daily operations, workflows and finances with tools built around your business."
            />
          </div>
          <div className="feature-stack home-benefit-grid">
            <div className="feature-card">
              <span>01</span>
              <h3>Market visibility</h3>
              <p>Manage product, marketplace and customer touchpoints with operational clarity.</p>
            </div>
            <div className="feature-card">
              <span>02</span>
              <h3>Workflow control</h3>
              <p>Reduce task friction and keep operational handoffs moving.</p>
            </div>
            <div className="feature-card">
              <span>03</span>
              <h3>Financial oversight</h3>
              <p>Bring finance, transactions and decisions into one connected view.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="content-section home-services">
        <div className="container home-service-layout">
          <div>
            <SectionIntro
              label="Southern Dotcom Service"
              title="Website & Business Application Development"
              text="Need something tailored to your business? We build websites, portals and applications around the way you work."
            />
            <div className="inline-actions">
              <a href="/contact" className="btn btn-primary">Get a Quote</a>
              <a href="/solutions/business-website-application-development" className="btn btn-secondary">Explore Services</a>
            </div>
          </div>
          <div className="home-service-panel">
            <h3>What we can build for you</h3>
            <ul className="home-service-list">
              {digitalDevelopmentScope.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        </div>
      </section>

      <section className="content-section alt-panel home-company">
        <div className="container company-summary-grid">
          <div>
            <SectionIntro label="About" title="Built by Southern Dotcom Enterprise" text="MYOPS is a business technology ecosystem focused on operational clarity and execution for modern teams." />
          </div>
          <div className="company-details">
            <p><strong>Legal entity:</strong> {companyDetails.legalEntity}</p>
            <p><strong>Registration:</strong> {companyDetails.registration}</p>
            <p><strong>Email:</strong> <a href={`mailto:${companyDetails.supportEmail}`}>{companyDetails.supportEmail}</a></p>
            <p><strong>Phone:</strong> <a href={companyDetails.phoneHref}>{companyDetails.phone}</a></p>
            <p><strong>Website:</strong> <a href={companyDetails.website}>{companyDetails.website}</a></p>
          </div>
        </div>
      </section>

      <section className="content-section home-faq">
        <div className="container faq-preview">
          <SectionIntro label="FAQ" title="Common questions" />
          <div className="faq-list compact">
            {faqItems.slice(0, 3).map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </PageShell>
  );
}

export function SolutionsPage() {
  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container solutions-showcase">
          <div className="solutions-intro">
            <div className="section-intro">
              <span className="eyebrow">Solutions</span>
              <h1>A connected ecosystem for modern business operations</h1>
              <p>Each MYOPS product supports a distinct operating need. Southern Dotcom also offers bespoke web and application development.</p>
            </div>
            <div className="inline-actions">
              <a href="/contact" className="btn btn-primary">Get a Quote</a>
              <a href="/solutions/business-website-application-development" className="btn btn-secondary">Explore Services</a>
            </div>
          </div>

          <div className="solution-tile-grid">
            {products.map((product) => (
              <article className={`solution-tile ${product.accent}`} key={product.name}>
                <div className="solution-tile-head">
                  <span className="solution-pill">{product.name}</span>
                  <span className="solution-symbol">{product.icon}</span>
                </div>
                <h3>{product.name}</h3>
                <p>{product.summary}</p>
                <PublicProductStatus product={product} />
                {product.href && <a href={product.href} className="text-link" aria-label={'Learn more about ' + product.name}>Learn more →</a>}
              </article>
            ))}
            <article className="solution-tile service-tile">
              <div className="solution-tile-head">
                <span className="solution-pill">Southern Dotcom</span>
                <span className="solution-symbol">SD</span>
              </div>
              <h3>Website &amp; Business Application Development</h3>
              <p>Custom websites, customer portals, internal systems and business applications built for the way your business operates.</p>
              <a href="/solutions/business-website-application-development" className="text-link">Learn more →</a>
            </article>
          </div>
        </div>
      </section>
    </PageShell>
  );
}

function ProductDetailPage({ product, name, accent, summary, bullets }) {
  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container product-detail-wrap">
          <div className="detail-copy">
            <span className="eyebrow">{name}</span>
            <h1>{name}</h1>
            <p>{summary}</p>
            <div className="inline-actions">
              <PublicProductAction product={product} />
              <a href="/solutions" className="btn btn-secondary">Back to solutions</a>
            </div>
          </div>
          <div className="detail-panel">
            <div className={`product-mini ${accent}`}>
              <span className="mini-icon">{name.slice(0, 2).toUpperCase()}</span>
            </div>
            <ul>
              {bullets.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </PageShell>
  );
}

ProductDetailPage.propTypes = {
  name: PropTypes.string.isRequired,
  accent: PropTypes.string.isRequired,
  summary: PropTypes.string.isRequired,
  bullets: PropTypes.arrayOf(PropTypes.string).isRequired,
  product: PropTypes.shape({slug: PropTypes.string.isRequired, comingSoon: PropTypes.bool}).isRequired,
};

export function SolutionPage({ route }) {
  const product = products.find((item) => item.href === route || item.slug === route.replace('/solutions/', '')) || products[0];

  const solutionMeta = {
    opshr: {
      name: 'OpsHR',
      accent: 'teal',
      summary: 'Employee management and HR workflows are being prepared for commercial release. Attendance, leave, payroll, documents and reporting are in development.',
      bullets: ['Create and update employee profiles', 'Department, designation and employment status', 'Central MYOPS login and subscription access', 'Personal and company data isolation'],
    },
    opsp: {
      name: 'OpsPS',
      accent: 'pink',
      summary: 'OpsPS supports product, trip, order and customer operations with clear operational execution and service coordination.',
      bullets: ['Orders and product coordination', 'Customer and trip workflow visibility', 'Service operations oversight', 'Operational reporting and simple follow-up'],
    },
    opsfinance: {
      name: 'OpsFinance',
      accent: 'purple',
      summary: 'OpsFinance helps teams bring financial clarity into day-to-day business operations and accountability.',
      bullets: ['Accounting and financial visibility', 'Expense and control tracking', 'Operational accountability', 'Reporting aligned to business activity'],
    },
    opsrental: {
      name: 'OpsRental',
      accent: 'purple',
      summary: 'OpsRental is being prepared to support property and tenancy management in MYOPS.',
      bullets: ['Property and tenancy records', 'Rental agreements', 'Payment tracking', 'Maintenance requests'],
    },
    opsflow: {
      name: 'OpsFlow',
      accent: 'blue',
      summary: 'OpsFlow helps retailers manage sales, purchases, inventory and cash flow in one application.',
      bullets: ['Retail point of sale', 'Purchases and supplier orders', 'Stock and inventory tracking', 'Sales and cash flow reporting'],
    },
  };

  const current = solutionMeta[product.slug] || solutionMeta.opsp;
  return <ProductDetailPage product={product} {...current} />;
}

SolutionPage.propTypes = {
  route: PropTypes.string.isRequired,
};

function BusinessWebsiteDevelopmentPage() {
  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container service-showcase-grid">
          <div className="service-intro">
            <SectionIntro
              label="Southern Dotcom Service"
              title="Website & Business Application Development"
              text="We design and build professional websites and custom business applications tailored to your business needs — from company websites and customer portals to internal management systems and complete digital solutions."
            />
            <div className="inline-actions">
              <a href="/contact" className="btn btn-primary">Get a Quote</a>
              <a href="/contact" className="btn btn-secondary">Discuss Your Project</a>
            </div>
          </div>

          <div className="service-tile-grid">
            {digitalDevelopmentScope.map((item, index) => (
              <article className="service-tile" key={item}>
                <div className="solution-tile-head">
                  <span className="solution-pill">Scope</span>
                  <span className="solution-symbol">0{index + 1}</span>
                </div>
                <h3>{item}</h3>
                <p>Business-focused delivery designed for practical operational outcomes.</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </PageShell>
  );
}

const routePageMap = {
  '/solutions/opsp': () => <SolutionPage route="/solutions/opsp" />,
  '/solutions/opsfinance': () => <SolutionPage route="/solutions/opsfinance" />,
  '/solutions/opsflow': () => <SolutionPage route="/solutions/opsflow" />,
  '/solutions/opshr': () => <SolutionPage route="/solutions/opshr" />,
  '/solutions/opsrental': () => <SolutionPage route="/solutions/opsrental" />,
  '/solutions/business-website-application-development': () => <BusinessWebsiteDevelopmentPage />,
  '/services/web-and-business-applications': () => <BusinessWebsiteDevelopmentPage />,
};

export function PricingPage() {
  const plans = [
    { name: 'Single App', price: 'RM19.90', period: '/month', tag: 'One application', summary: 'Planned access to one eligible released application.', features: ['One selected app', 'MYOPS central account', 'Activation not yet open'] },
    { name: 'Duo', price: 'RM29.90', period: '/month', tag: 'Two applications', summary: 'Planned access to two eligible released applications.', features: ['Two selected apps', 'MYOPS central account', 'Activation not yet open'] },
    { name: 'Triple', price: 'RM39.90', period: '/month', tag: 'Three applications', summary: 'Planned access to three eligible released applications.', features: ['Three selected apps', 'MYOPS central account', 'Activation not yet open'] },
    { name: 'All Apps', price: 'RM49.90', period: '/month', tag: 'All eligible apps', summary: 'Access all eligible MYOPS applications as they become available. OpsHub excluded.', highlight: true, features: ['All eligible available MYOPS apps', 'MYOPS central account', 'Activation not yet open'] },
  ];

  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container">
          <div className="section-intro">
            <span className="eyebrow">Pricing</span>
            <h1>MYOPS pricing</h1>
            <p>{PUBLIC_SUBSCRIPTION_NOTICE} Prices are in MYR.</p>
          </div>
          <div className="pricing-trial-feature"><PublicTrialNotice /></div>
          <h3>Application availability</h3>
          <ul className="pricing-app-availability">{products.map(product => <li key={product.slug}><span>{product.name}</span> <PublicProductStatus product={product} /></li>)}</ul>
          <div className="pricing-grid pricing-grid-refined pricing-grid-four">
            {plans.map((plan) => (
              <article key={plan.name} className={`pricing-card${plan.highlight ? ' highlight' : ''}`}>
                <span className="pricing-tag">{plan.tag}</span>
                <h3>{plan.name}</h3>
                <p className="pricing-summary">{plan.summary}</p>
                <div className="price-line">
                  <strong>{plan.price}</strong>
                  <span>{plan.period}</span>
                </div>
                <ul>
                  {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
                </ul>
                <button type="button" disabled className="btn btn-secondary">Checkout opening soon</button>
              </article>
            ))}
          </div>
        </div>
      </section>
    </PageShell>
  );
}

function AboutPage() {
  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container narrow-content">
          <SectionIntro label="About" title="Southern Dotcom Enterprise and the MYOPS ecosystem" text="MYOPS is a connected business operations ecosystem built to help modern organisations coordinate key operational functions with clarity." />
          <div className="about-grid">
            <div className="info-plain">
              <p>
                MYOPS brings together marketplace, operations, workflow and finance capabilities in one professional business ecosystem.
              </p>
              <p>
                The company behind the ecosystem is Southern Dotcom Enterprise, registered as 202303050959 (003472425-X).
              </p>
            </div>
            <div className="info-plain">
              <p><strong>Brand:</strong> MYOPS</p>
              <p><strong>Company:</strong> Southern Dotcom Enterprise</p>
              <p><strong>Registration:</strong> 202303050959 (003472425-X)</p>
              <p><strong>Email:</strong> <a href={`mailto:${companyDetails.supportEmail}`}>{companyDetails.supportEmail}</a></p>
              <p><strong>Phone:</strong> <a href={companyDetails.phoneHref}>{companyDetails.phone}</a></p>
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
}

function ContactPage() {
  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container narrow-content">
          <SectionIntro label="Contact" title="Speak with the MYOPS team" text="Use the details below for product enquiries, support and project discussions." />
          <div className="contact-panel">
            <div className="contact-card">
              <h3>Email</h3>
              <a href={`mailto:${companyDetails.supportEmail}`}>{companyDetails.supportEmail}</a>
            </div>
            <div className="contact-card">
              <h3>Phone / WhatsApp</h3>
              <a href={companyDetails.phoneHref}>{companyDetails.phone}</a>
            </div>
            <div className="contact-card">
              <h3>Website</h3>
              <a href={companyDetails.website}>{companyDetails.website}</a>
            </div>
          </div>
          <form className="contact-form" action={`mailto:${companyDetails.supportEmail}`} method="post" encType="text/plain">
            <label>
              Name
              <input type="text" name="name" placeholder="Your name" required />
            </label>
            <label>
              Company
              <input type="text" name="company" placeholder="Business name" />
            </label>
            <label>
              Email
              <input type="email" name="email" placeholder="name@example.com" required />
            </label>
            <label>
              Phone
              <input type="tel" name="phone" placeholder="012-271 9377" />
            </label>
            <label>
              What do you need?
              <select name="interest" defaultValue="">
                <option value="" disabled>Select an option</option>
                <option value="MYOPS Product">MYOPS Product</option>
                <option value="Business Website">Business Website</option>
                <option value="Business Application">Business Application</option>
                <option value="Mobile Application">Mobile Application</option>
                <option value="Business System">Business System</option>
                <option value="Integration">Integration</option>
                <option value="Other">Other</option>
              </select>
            </label>
            <label>
              Message
              <textarea name="message" rows="5" placeholder="Tell us what your business needs." required />
            </label>
            <button type="submit" className="btn btn-primary">Send enquiry</button>
          </form>
        </div>
      </section>
    </PageShell>
  );
}

function FaqPage() {
  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container narrow-content">
          <div className="section-intro"><span className="eyebrow">FAQ</span><h1>Frequently asked questions</h1><p>Answers to common questions about MYOPS, our solutions and support paths.</p></div>
          <div className="faq-list">
            {faqItems.map((item) => (
              <details key={item.q} open>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </PageShell>
  );
}

function ResourcesPage() {
  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container narrow-content">
          <SectionIntro label="Resources" title="MYOPS information and policies" text="Useful product and legal resources for businesses, partners and users operating within the MYOPS ecosystem." />
          <div className="cards-grid resource-grid">
            {resources.map((resource) => (
              <article key={resource.href} className="resource-card">
                <span>{resource.type}</span>
                <h3>{resource.title}</h3>
                <a href={resource.href}>Open resource →</a>
              </article>
            ))}
          </div>
        </div>
      </section>
    </PageShell>
  );
}

function PDPAPage() {
  return (
    <PageShell pageClass="page-shell-plain">
      <section className="page-hero">
        <div className="container narrow-content legal-copy">
          <div className="section-intro"><span className="eyebrow">PDPA</span><h1>Personal Data Protection Notice / Notis Perlindungan Data Peribadi</h1></div>
          <div className="legal-body">
            <section lang="en" aria-labelledby="pdpa-en">
              <h2 id="pdpa-en">English</h2>
              <p>Southern Dotcom Enterprise operates MYOPS. We may process personal information supplied by you during registration, account use, enquiries and support, and technical information from website and security logs.</p>
              <p>Registration information includes your name, email, phone number, address and account type. Business accounts require company details, SSM registration number, company email and person-in-charge details. Required fields are necessary to process the account registration; an optional company logo is not required.</p>
              <p>We use information to administer accounts, provide available services and support, maintain security and meet applicable legal obligations. Connected services and hosting or technical service providers may process information as needed for these purposes. See the <a href="/privacy">Privacy Policy</a> for further details.</p>
              <p>Personal data is retained as necessary for its purpose and applicable obligations. You may request access, correction or information about processing, and withdrawal of consent where applicable, by contacting <a href="mailto:southerndotcom8@gmail.com">southerndotcom8@gmail.com</a> or <a href="tel:+60122719377">012-271 9377</a>.</p>
            </section>
            <section lang="ms" aria-labelledby="pdpa-ms">
              <h2 id="pdpa-ms">Bahasa Melayu</h2>
              <p>Southern Dotcom Enterprise mengendalikan MYOPS. Kami mungkin memproses maklumat peribadi yang anda berikan semasa pendaftaran, penggunaan akaun, pertanyaan dan permintaan sokongan, serta maklumat teknikal daripada log laman web dan keselamatan.</p>
              <p>Maklumat pendaftaran termasuk nama, e-mel, nombor telefon, alamat dan jenis akaun. Akaun perniagaan memerlukan butiran syarikat, nombor pendaftaran SSM, e-mel syarikat dan butiran orang yang bertanggungjawab. Medan wajib diperlukan untuk memproses pendaftaran akaun; logo syarikat adalah pilihan.</p>
              <p>Kami menggunakan maklumat untuk mentadbir akaun, menyediakan perkhidmatan yang tersedia dan sokongan, menjaga keselamatan serta memenuhi kewajipan undang-undang yang terpakai. Perkhidmatan yang disambungkan dan penyedia perkhidmatan pengehosan atau teknikal boleh memproses maklumat sebagaimana diperlukan untuk tujuan tersebut. Lihat <a href="/privacy" lang="en">Privacy Policy</a> untuk maklumat lanjut.</p>
              <p>Data peribadi disimpan sebagaimana yang diperlukan untuk tujuannya dan kewajipan yang terpakai. Anda boleh memohon akses, pembetulan atau maklumat tentang pemprosesan, serta menarik balik persetujuan jika berkenaan, dengan menghubungi <a href="mailto:southerndotcom8@gmail.com">southerndotcom8@gmail.com</a> atau <a href="tel:+60122719377">012-271 9377</a>.</p>
            </section>
          </div>
        </div>
      </section>
    </PageShell>
  );
}

export default function App() {
  const [pathname, setPathname] = useState(() => {
    if (typeof window === 'undefined') {
      return '/';
    }
    return normalizePath(window.location.pathname);
  });

  useEffect(() => {
    const handleLocationChange = () => {
      setPathname(normalizePath(window.location.pathname));
    };

    window.addEventListener('popstate', handleLocationChange);
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  useEffect(() => {
    updateSeoMeta(pathname);
  }, [pathname]);

  const PageComponent = routes[pathname] || LandingPage;

  let page = <PageComponent />;
  if (
    pathname === '/solutions/opsp' ||
    pathname === '/solutions/opsfinance' ||
    pathname === '/solutions/opsflow' ||
    pathname === '/solutions/opshr' ||
    pathname === '/solutions/opsrental' ||
    pathname === '/solutions/business-website-application-development' ||
    pathname === '/services/web-and-business-applications'
  ) {
    page = routePageMap[pathname] ? routePageMap[pathname]() : <PageComponent />;
  }

  return <SessionProvider enabled={customerAuthEnabled}>{page}</SessionProvider>;
}
