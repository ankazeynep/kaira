import React, { useEffect, useMemo, useRef, useState } from "react";

/**
 * Kaira — Multi‑page React site (Tailwind CSS, hash routing)
 * ------------------------------------------------------------
 * - Brand + CMS tokens centralized below.
 * - Hash router (no deps): pages at #/, #/services, #/service/:slug, #/about, #/process, #/work, #/faq, #/contact
 * - Services dropdown on hover/click with links to each dedicated service page.
 * - Primary accent switched to #EE1C43 across the site.
 */

// === BRAND & CMS CONFIG ======================================================
const BRAND = {
  name: "Kaira",
  tagline: "The agency that works with you as if it was your co-founder.",
  colors: {
    primary: "#141414",
    accent: "#EE1C43", // 🔴 updated accent color
    bg: "#F6F6F6",
    muted: "#6B7280",
    ring: "#9CA3AF",
  },
  logo: { light: "", dark: "" },
  font: {
    heading:
      "Montserrat, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Inter, Helvetica, Arial",
    body:
      "Nunito, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Inter, Helvetica, Arial",
  },
};

// Services list with slugs for routing
const SERVICES = [
  { name: "Social Media Management", slug: "social-media-management" },
  { name: "Content Marketing", slug: "content-marketing" },
  { name: "Email Marketing", slug: "email-marketing" },
  { name: "Performance Marketing", slug: "performance-marketing" },
  { name: "Branding (Corporate)", slug: "branding-corporate" },
  { name: "Personal Branding", slug: "personal-branding" },
  { name: "Marketing Automation", slug: "marketing-automation" },
  { name: "Sales Funnel Conversion Rate Optimization", slug: "sf-cro" },
  { name: "Website Conversion Rate Optimization", slug: "website-cro" },
  { name: "Landing Page Conversion Rate Optimization", slug: "lp-cro" },
  { name: "PMO Set-Up", slug: "pmo-setup" },
  { name: "Sales Funnel & Customer Journey Building", slug: "funnel-journey" },
  { name: "Market Intelligence", slug: "market-intelligence" },
  { name: "Web Development", slug: "web-development" },
];

// Content pulled / adapted from Notion and expanded across all services
const SERVICE_COPY = {
  "social-media-management": {
    hero: {
      title: "Social Media That Actually Sells",
      desc:
        "Audience profiling → strategy → creative → iteration. Psychology‑backed content that turns attention into action.",
    },
    bullets: [
      "Conversion‑focused creative with clean packaging",
      "Weekly testing loops; hooks, angles, thumbnails",
      "Real‑time performance tracking; iterate by data",
    ],
    pricing: [
      { tier: "Starter", price: 1500, contains: ["12–16 posts/mo", "4–6 short clips", "Monthly reporting"] },
      { tier: "Growth", price: 2000, contains: ["16–24 posts/mo", "6–10 short clips", "A/B hooks + weekly iteration"] },
      { tier: "Custom", price: 2500, contains: ["Multi‑channel ops", "Creator/UGC integration", "Advanced reporting"] },
    ],
  },
  "email-marketing": {
    hero: {
      title: "Email Marketing That Feels Personal (And Scales)",
      desc:
        "Psychographic profiling + decision‑making psychology → campaigns and automations that lift opens, clicks, and revenue.",
    },
    bullets: [
      "Behavioral sequences (welcome, nurture, re‑activation)",
      "A/B testing on subject, framing, and CTA hierarchy",
      "Deep integration with site + paid for end‑to‑end ROI",
    ],
    pricing: [
      { tier: "Starter", price: 1200, contains: ["1 campaign/week", "Basic flows", "Monthly report"] },
      { tier: "Growth", price: 1800, contains: ["2–3 campaigns/week", "Full lifecycle flows", "Weekly optimization"] },
      { tier: "Custom", price: 2400, contains: ["Advanced segmentation", "Predictive send", "Attribution setup"] },
    ],
  },
  "content-marketing": {
    hero: {
      title: "Content That Ranks and Converts",
      desc:
        "Research → strategy → execution → distribution. Authoritative pieces that move pipeline, not just traffic.",
    },
    bullets: [
      "Customer & competitor research, POV development",
      "Editorial calendar and repurposing system",
      "Attribution and funnel integration",
    ],
    pricing: [
      { tier: "Starter", price: 1400, contains: ["2 long‑form pieces/mo", "On‑page SEO", "Distribution plan"] },
      { tier: "Growth", price: 2000, contains: ["4 long‑form pieces/mo", "Design support", "Repurposing kit"] },
      { tier: "Custom", price: 2600, contains: ["Thought leadership", "Original research", "PR outreach pack"] },
    ],
  },
};

// Default generator for services w/out bespoke copy yet
function generateDefaultServiceCopy(name) {
  return {
    hero: {
      title: name,
      desc:
        "Precision execution over spray‑and‑pray. We apply consumer psychology and first‑principles thinking to build systems that compound.",
    },
    bullets: [
      "Audit → strategy → build → iterate",
      "Measurement that ties to revenue",
      "Clear ownership, zero fluff",
    ],
    pricing: [
      { tier: "Starter", price: 1500, contains: ["Core scope", "Weekly async updates", "Monthly report"] },
      { tier: "Growth", price: 2000, contains: ["Expanded scope", "A/B testing", "Weekly review"] },
      { tier: "Custom", price: 2500, contains: ["Tailored program", "Cross‑team integration", "Advanced analytics"] },
    ],
  };
}

// Extend SERVICE_COPY with defaults for all missing services
for (const s of SERVICES) {
  if (!SERVICE_COPY[s.slug]) SERVICE_COPY[s.slug] = generateDefaultServiceCopy(s.name);
}

const CMS = {
  nav: [
    { label: "Home", href: "#/" },
    { label: "Services", href: "#/services" },
    { label: "Process", href: "#/process" },
    { label: "Work", href: "#/work" },
    { label: "About", href: "#/about" },
    { label: "FAQ", href: "#/faq" },
    { label: "Contact", href: "#/contact" },
  ],
  hero: {
    badge: "Science‑driven marketing",
    title: BRAND.tagline,
    subtitle:
      "Quality marketing strategies engineered for real growth. We combine data, psychology, and clean execution to turn attention into action.",
    primaryCTA: { label: "Get a free content audit", href: "#/contact" },
    secondaryCTA: { label: "See how we work", href: "#/process" },
  },
  socialProof: {
    heading: "What working with us feels like",
    bullets: [
      "No more chasing answers — talk to us instantly.",
      "Fresh ideas. Big impact. No fluff.",
      "Global vision with local execution.",
      "Authenticity over BS. Always.",
      "No shackles — simple, no‑nonsense pricing.",
    ],
  },
  // Removed pricing grid from Home per request
  services: {
    heading: "Services",
    subtitle: "Every capability has a dedicated page with process, pricing, and proof.",
    plans: [],
    footnote: "",
  },
  process: {
    heading: "How we work (co-founder style)",
    steps: [
      { title: "Diagnose", desc: "Deep-dive into your audience, category, constraints, and unfair advantages." },
      { title: "Design", desc: "Plan the content system: pillars, formats, cadence, and distribution map." },
      { title: "Develop", desc: "Create: scripts, posts, motion graphics, and short-form video." },
      { title: "Deploy", desc: "Ship on chosen channels with timing tuned to your audience habits." },
      { title: "Dial In", desc: "Weekly reviews; iterate on hooks, packaging, and topic selection by data." },
    ],
  },
  work: {
    heading: "Proof over promises",
    items: [
      {
        title: "B2B SaaS — LinkedIn growth system",
        metric: "+120% MoM qualified leads",
        desc: "Rebuilt messaging, POV, and content operations; replaced vanity metrics with SQL-driving content.",
      },
      {
        title: "SMB Services — TikTok/IG flywheel",
        metric: "From 0 → 100k/mo reach",
        desc: "Hook testing with principle-backed creative; repurposing system reduced production time by 40%.",
      },
      {
        title: "Founder Brand — POV-led LinkedIn",
        metric: "+3 to 5 inbound demos/week",
        desc: "Sharp takes + credible symbolism; talk to the buyers' logic, not their lizard brain.",
      },
    ],
  },
  about: {
    heading: "Why Kaira",
    body:
      "We build psychology‑backed growth systems for rational buyers. Brutally honest, science‑driven, and transparent. You get clear strategy, credible creative, and iteration loops tied to metrics that matter.",
    bullets: [
      "Structured strategy, then content",
      "Founder voice without the cringe",
      "Iteration by data, not vibes",
    ],
  },
  faq: [
    { q: "Do you do paid ads?", a: "Yes, inside Growth/Custom or as an add-on once organic fundamentals are in place." },
    { q: "What if we have zero assets?", a: "We’ll start with lightweight formats and a pragmatic cadence. Speed > perfection." },
    { q: "Can you do ghostwriting?", a: "Yes, under Custom or scoped separately." },
  ],
  contact: {
    heading: "We’re in this together",
    subtitle:
      "Tell us where you are now and where you want to go. We’ll come back with a clear plan (no fluff).",
    fields: [
      { name: "name", label: "Your name", type: "text", required: true },
      { name: "email", label: "Work email", type: "email", required: true },
      { name: "company", label: "Company", type: "text", required: false },
      { name: "context", label: "Context / Goals", type: "textarea", required: true },
    ],
    cta: { label: "Get my plan" },
    privacy:
      "By submitting, you agree to be contacted about your inquiry. No spam, no list‑dumps.",
  },
  footer: {
    left: "© " + new Date().getFullYear() + " " + BRAND.name + ". All rights reserved.",
    right: [
      { label: "Privacy", href: "#/privacy" },
      { label: "Terms", href: "#/terms" },
    ],
  },
};

// === DEV TESTS (runtime checks) ============================================
(function runDevTests() {
  if (typeof window === "undefined") return;
  const tests = [];
  const assert = (name, pass) => tests.push({ name, pass: !!pass });
  assert("Accent color updated", BRAND.colors.accent === "#EE1C43");
  assert("Services list count", SERVICES.length === 14);
  assert("Contact fields >=4", (CMS.contact?.fields?.length ?? 0) >= 4);
  assert("Home has no pricing plans", Array.isArray(CMS.services.plans) && CMS.services.plans.length === 0);
  assert("Nav points to hashes", CMS.nav.every(n => n.href.startsWith("#/")));
  try { console.table(tests); } catch {}
})();

// === UTILITIES ==============================================================
function classNames(...xs) { return xs.filter(Boolean).join(" "); }
const toServiceHref = (slug) => `#/service/${slug}`;

// Maintain dropdown open across small cursor gaps + clicks
function useHoverIntent() {
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const openNow = () => { if (timer.current) clearTimeout(timer.current); setOpen(true); };
  const closeSoon = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 150); };
  return { open, openNow, closeSoon, setOpen };
}

// === ROOT APP ===============================================================
export default function App() {
  const style = useMemo(() => ({
    "--brand-primary": BRAND.colors.primary,
    "--brand-accent": BRAND.colors.accent,
    "--brand-bg": BRAND.colors.bg,
    "--brand-muted": BRAND.colors.muted,
    "--brand-ring": BRAND.colors.ring,
  }), []);

  return (
    <div style={style} className="min-h-screen bg-[var(--brand-bg)] text-[var(--brand-primary)]">
      <Nav />
      <PageRouter />
      <Footer />
    </div>
  );
}

// === ROUTER (hash-based) ====================================================
function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || "#/");
  useEffect(() => {
    const onHash = () => setHash(window.location.hash || "#/");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return hash;
}

function PageRouter() {
  const hash = useHashRoute();
  if (hash === "#/" || hash === "#") return <HomePage />;
  if (hash.startsWith("#/service/")) {
    const slug = hash.replace("#/service/", "");
    return <ServicePage slug={slug} />;
  }
  switch (hash) {
    case "#/services": return <ServicesIndex />;
    case "#/process": return <ProcessPage />;
    case "#/work": return <WorkPage />;
    case "#/about": return <AboutPage />;
    case "#/faq": return <FAQPage />;
    case "#/contact": return <ContactPage />;
    default: return <NotFound />;
  }
}

// === NAV with hover/click dropdown =========================================
function Nav() {
  const [open, setOpen] = useState(false);
  const svc = useHoverIntent();
  return (
    <div className="sticky top-0 z-50 bg-[var(--brand-bg)]/90 backdrop-blur supports-[backdrop-filter]:bg-[var(--brand-bg)]/80 border-b">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <a href="#/" className="flex items-center gap-2 font-bold">
          {BRAND.logo.light ? (
            <img src={BRAND.logo.light} alt={BRAND.name} className="h-6" />
          ) : (
            <span>{BRAND.name}</span>
          )}
        </a>
        <nav className="hidden md:flex items-center gap-6 text-sm relative">
          {CMS.nav.map((item) => (
            item.label === "Services" ? (
              <div
                key={item.href}
                className="relative group"
                onMouseEnter={svc.openNow}
                onMouseLeave={svc.closeSoon}
              >
                <button
                  type="button"
                  onClick={() => svc.setOpen(v => !v)}
                  className="hover:opacity-80"
                  aria-haspopup="menu"
                  aria-expanded={svc.open}
                >
                  {item.label}
                </button>
                {svc.open && (
                  <div className="absolute left-0 top-full mt-2 w-[360px] rounded-2xl border bg-[var(--brand-bg)] shadow-lg p-2 pt-3 -mx-2"
                       onMouseEnter={svc.openNow} onMouseLeave={svc.closeSoon}>
                    <ul className="max-h-[70vh] overflow-auto">
                      {SERVICES.map(s => (
                        <li key={s.slug}>
                          <a
                            href={toServiceHref(s.slug)}
                            className="block px-3 py-2 rounded-lg hover:bg-[color:var(--brand-accent)]/10"
                          >
                            {s.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <a key={item.href} href={item.href} className="hover:opacity-80">{item.label}</a>
            )
          ))}
          <CTA href="#/contact">Work with us</CTA>
        </nav>
        <button className="md:hidden" onClick={() => setOpen(v => !v)} aria-label="Toggle menu">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="md:hidden border-t">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-3 flex flex-col gap-2">
            <a href="#/services" className="py-2">Services</a>
            <div className="grid grid-cols-1">
              {SERVICES.map(s => (
                <a key={s.slug} href={toServiceHref(s.slug)} className="px-2 py-1 text-[var(--brand-primary)]/90">
                  • {s.name}
                </a>
              ))}
            </div>
            <a href="#/process" className="py-2">Process</a>
            <a href="#/work" className="py-2">Work</a>
            <a href="#/about" className="py-2">About</a>
            <a href="#/faq" className="py-2">FAQ</a>
            <a href="#/contact" className="py-2">Contact</a>
          </div>
        </div>
      )}
    </div>
  );
}

// === SHARED UI ==============================================================
function Section({ id, className, children }) {
  return (
    <section id={id} className={classNames("w-full", className)}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">{children}</div>
    </section>
  );
}
function Badge({ children }) { return (
  <span className="inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium">{children}</span>
);} 
function Card({ children }) { return <div className="rounded-2xl border p-6 shadow-sm">{children}</div>; }
function CTA({ href, children, variant = "primary" }) {
  const base = "inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold transition hover:opacity-90 focus:outline-none focus:ring-2";
  const styles = { primary: `${base} text-white`, ghost: `${base} border` };
  return (
    <a href={href} className={styles[variant]} style={variant === "primary" ? { background: "var(--brand-accent)" } : undefined}>
      {children}
    </a>
  );
}

// Small table and list components for service pages
function ComparisonTable({ rows }) {
  return (
    <div className="overflow-hidden rounded-2xl border">
      <table className="w-full text-sm">
        <thead className="bg-[color:var(--brand-accent)]/10">
          <tr>
            <th className="text-left p-3">Criteria</th>
            <th className="text-left p-3">Kaira</th>
            <th className="text-left p-3">Common Agencies</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r,i) => (
            <tr key={i} className="border-t">
              <td className="p-3 align-top">{r.crit}</td>
              <td className="p-3 align-top">{r.us}</td>
              <td className="p-3 align-top text-[var(--brand-primary)]/70">{r.them}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function USPList({ items }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((x,i) => (
        <li key={i} className="rounded-xl border p-4 flex items-start gap-2">
          <span className="mt-1 inline-block h-2 w-2 rounded-full bg-[var(--brand-accent)]" />
          <span>{x}</span>
        </li>
      ))}
    </ul>
  );
}

function Pricing({ items, note }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((p, i) => (
        <Card key={i}>
          <div className="text-sm text-[var(--brand-muted)]">{p.tier}</div>
          <div className="mt-1 text-3xl font-extrabold">${p.price}/mo</div>
          <ul className="mt-4 grid gap-2">
            {p.contains.map((f, j) => (
              <li key={j} className="flex items-start gap-2">
                <span className="mt-2 inline-block h-1.5 w-1.5 rounded-full bg-[var(--brand-accent)]" />
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {note && <p className="sm:col-span-2 lg:col-span-3 text-xs text-[var(--brand-muted)]">{note}</p>}
    </div>
  );
}

// === PAGES ==================================================================
function HomePage() {
  const H = CMS.hero; const S = CMS.socialProof; const SV = CMS.services;
  return (
    <>
      <Section id="home" className="pt-16">
        <div className="py-16 sm:py-24">
          <div className="max-w-3xl">
            {H.badge && (
              <Badge>
                <span className="mr-2 inline-block h-2 w-2 rounded-full bg-[var(--brand-accent)]" />
                {H.badge}
              </Badge>
            )}
            <h1 className="mt-6 text-4xl font-extrabold tracking-tight sm:text-5xl">{H.title}</h1>
            <p className="mt-4 text-lg text-[var(--brand-muted)]">{H.subtitle}</p>
            <div className="mt-8 flex items-center gap-3">
              <CTA href={H.primaryCTA.href}>{H.primaryCTA.label}</CTA>
              <CTA href={H.secondaryCTA.href} variant="ghost">{H.secondaryCTA.label}</CTA>
            </div>
          </div>
        </div>
      </Section>

      <Section className="py-10">
        <div className="grid gap-6 sm:grid-cols-3">
          <h2 className="text-xl font-semibold sm:col-span-1">{S.heading}</h2>
          <ul className="sm:col-span-2 grid gap-3">
            {S.bullets.map((b, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="mt-1 inline-flex h-2.5 w-2.5 rounded-full bg-[var(--brand-accent)]" />
                <span className="text-[var(--brand-primary)]/90">{b}</span>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section id="services" className="py-16">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-bold">{SV.heading}</h2>
          <p className="mt-2 text-[var(--brand-muted)]">{SV.subtitle}</p>
        </div>
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SERVICES.map(s => (
            <a key={s.slug} href={toServiceHref(s.slug)} className="rounded-2xl border p-5 hover:bg-[color:var(--brand-accent)]/10">
              <div className="font-semibold">{s.name}</div>
              <div className="text-sm text-[var(--brand-muted)]">Open page →</div>
            </a>
          ))}
        </div>
      </Section>
    </>
  );
}

function ServicesIndex() {
  return (
    <Section className="pt-16 py-16">
      <h1 className="text-3xl font-bold">All Services</h1>
      <p className="mt-2 text-[var(--brand-muted)]">Choose a capability to learn how we run it end‑to‑end.</p>
      <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SERVICES.map(s => (
          <a key={s.slug} href={toServiceHref(s.slug)} className="rounded-2xl border p-5 hover:bg-[color:var(--brand-accent)]/10">
            <div className="font-semibold">{s.name}</div>
            <div className="text-sm text-[var(--brand-muted)]">Open page →</div>
          </a>
        ))}
      </div>
    </Section>
  );
}

function ServicePage({ slug }) {
  const svc = SERVICES.find(s => s.slug === slug);
  const cfg = SERVICE_COPY[slug];

  // Comparison defaults used across services
  const compare = [
    { crit: "Strategy depth", us: "Psychology‑backed, bespoke per ICP", them: "Generic playbooks, recycled templates" },
    { crit: "Validation", us: "A/B + cohort analysis", them: "Gut feel, vanity metrics" },
    { crit: "Execution", us: "Clear owners, SLAs, async updates", them: "Chaotic, slow approvals" },
    { crit: "Measurement", us: "Metrics tied to pipeline/revenue", them: "Reach/impressions theater" },
    { crit: "Transparency", us: "Weekly loom + dashboards", them: "Monthly slide decks" },
  ];

  const usps = [
    "Remote‑first: zero commute, faster cycles",
    "Dedicated account manager + founder access",
    "SLA: responses within 24 business hours",
    "Single source of truth dashboard",
    "No long‑term lock‑in; 30‑day notice",
    "Security‑minded; least‑privilege access",
    "Timezone‑friendly scheduling",
  ];

  return (
    <>
      <Section className="pt-16 py-12">
        <h1 className="text-3xl font-bold">{cfg.hero.title}</h1>
        <p className="mt-2 text-[var(--brand-muted)]">{cfg.hero.desc}</p>

        {/* Why this matters */}
        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          <Card>
            <h3 className="text-lg font-semibold">Why skipping this breaks growth</h3>
            <p className="mt-2 text-[var(--brand-primary)]/90">
              When {svc?.name || "this function"} is undercooked, you leak compounding advantages: message‑market fit gets fuzzy, acquisition cost climbs, and
              teams make decisions with bad feedback loops. Precision here safeguards cash and accelerates learning.
            </p>
          </Card>
          <Card>
            <h3 className="text-lg font-semibold">Psychological marketing, not duct‑tape</h3>
            <p className="mt-2 text-[var(--brand-primary)]/90">
              We ground strategy in human decision‑making: incentives, risk perception, social proof, and effort minimization. No slapped‑together tactics—
              every asset ties to a behavioral hypothesis we can test and iterate.
            </p>
          </Card>
        </div>

        {/* How we work (service‑specific) */}
        <div className="mt-10">
          <h3 className="text-lg font-semibold">How we run it</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card><div className="text-sm text-[var(--brand-muted)]">01 — Diagnose</div><div className="font-semibold mt-1">Audit & ICP</div><p className="mt-1 text-[var(--brand-primary)]/90">Research audience, history, constraints. Define the behavioral jobs‑to‑be‑done.</p></Card>
            <Card><div className="text-sm text-[var(--brand-muted)]">02 — Design</div><div className="font-semibold mt-1">Strategy</div><p className="mt-1 text-[var(--brand-primary)]/90">Plan the system: pillars, offers, channels, measurement. Write testable hypotheses.</p></Card>
            <Card><div className="text-sm text-[var(--brand-muted)]">03 — Develop</div><div className="font-semibold mt-1">Build & QA</div><p className="mt-1 text-[var(--brand-primary)]/90">Produce assets and automation with tight QA; set guardrails and approvals.</p></Card>
            <Card><div className="text-sm text-[var(--brand-muted)]">04 — Dial In</div><div className="font-semibold mt-1">Ship & Iterate</div><p className="mt-1 text-[var(--brand-primary)]/90">Ship to production, monitor leading indicators, run weekly iteration loops.</p></Card>
          </div>
        </div>

        {/* Comparison */}
        <div className="mt-10">
          <h3 className="text-lg font-semibold">Kaira vs common agencies</h3>
          <ComparisonTable rows={compare} />
        </div>

        {/* Remote + USPs */}
        <div className="mt-10">
          <h3 className="text-lg font-semibold">Why it's efficient to work with us</h3>
          <p className="mt-2 text-[var(--brand-primary)]/90">We work remotely, asynchronously by default—so you spend time on decisions, not status meetings.</p>
          <div className="mt-4"><USPList items={usps} /></div>
        </div>

        {/* Pricing */}
        <div className="mt-10">
          <h3 className="text-lg font-semibold">Transparent pricing</h3>
          <p className="mt-2 text-[var(--brand-muted)]">No BS. Scope and deliverables listed upfront. Cancel anytime with 30‑day notice.</p>
          <div className="mt-4"><Pricing items={cfg.pricing} note="Exact scope finalized after the kickoff audit." /></div>
          <div className="mt-6"><CTA href="#/contact">Start with a free audit</CTA></div>
        </div>
      </Section>
    </>
  );
}

function ProcessPage() {
  const P = CMS.process;
  return (
    <Section className="pt-16 py-16">
      <h1 className="text-3xl font-bold">{P.heading}</h1>
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
        {P.steps.map((s, i) => (
          <Card key={i}><div className="text-sm text-[var(--brand-muted)]">Step {i+1}</div><div className="font-semibold">{s.title}</div><p className="mt-1 text-[var(--brand-primary)]/90">{s.desc}</p></Card>
        ))}
      </div>
    </Section>
  );
}

function WorkPage() {
  const W = CMS.work;
  return (
    <Section className="pt-16 py-16">
      <h1 className="text-3xl font-bold">{W.heading}</h1>
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {W.items.map((it, i) => (
          <Card key={i}><div className="text-sm text-[var(--brand-muted)]">{it.metric}</div><div className="font-semibold">{it.title}</div><p className="mt-1 text-[var(--brand-primary)]/90">{it.desc}</p></Card>
        ))}
      </div>
    </Section>
  );
}

function AboutPage() {
  const A = CMS.about;
  return (
    <Section className="pt-16 py-16">
      <h1 className="text-3xl font-bold">{A.heading}</h1>
      <div className="mt-4 grid gap-8 lg:grid-cols-2">
        <div>
          <p className="text-[var(--brand-primary)]/90">{A.body}</p>
          <ul className="mt-6 grid gap-2">{A.bullets.map((b,i) => (<li key={i} className="flex items-start gap-2"><span className="mt-2 inline-block h-1.5 w-1.5 rounded-full bg-[var(--brand-accent)]" />{b}</li>))}</ul>
        </div>
        <div className="rounded-2xl border p-6">
          <h3 className="text-lg font-semibold">What we won't do</h3>
          <ul className="mt-3 grid gap-2 text-[var(--brand-primary)]/90"><li>✗ Vanity metrics theater</li><li>✗ Sleazy persuasion gimmicks</li><li>✗ Content for content's sake</li></ul>
          <p className="mt-4 text-[var(--brand-muted)] text-sm">Sharp, credible, and honest. Always.</p>
        </div>
      </div>
    </Section>
  );
}

function FAQPage() {
  return (
    <Section className="pt-16 py-16">
      <h1 className="text-3xl font-bold">Frequently asked</h1>
      <div className="mt-8 grid gap-6 sm:grid-cols-2">{CMS.faq.map((x,i)=>(<Card key={i}><div className="font-semibold">{x.q}</div><p className="mt-2 text-[var(--brand-primary)]/90">{x.a}</p></Card>))}</div>
    </Section>
  );
}

function ContactPage() { return <Contact />; }

function NotFound() {
  return (
    <Section className="pt-16 py-16">
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="mt-2 text-[var(--brand-muted)]">The page you're looking for doesn't exist.</p>
      <div className="mt-6"><CTA href="#/">Back home</CTA></div>
    </Section>
  );
}

// === CONTACT (shared) =======================================================
function Contact() {
  const C = CMS.contact;
  const [state, setState] = useState(Object.fromEntries(C.fields.map((f) => [f.name, ""])));
  const [sent, setSent] = useState(false);
  function onSubmit(e) { e.preventDefault(); setSent(true); }
  return (
    <Section id="contact" className="py-16">
      <div className="max-w-2xl">
        <h2 className="text-3xl font-bold">{C.heading}</h2>
        <p className="mt-2 text-[var(--brand-muted)]">{C.subtitle}</p>
      </div>
      <form onSubmit={onSubmit} className="mt-8 max-w-2xl grid gap-4">
        {C.fields.map((f) => (
          <label key={f.name} className="grid gap-1">
            <span className="text-sm font-medium">{f.label}{f.required && <span className="ml-1 text-red-500">*</span>}</span>
            {f.type === "textarea" ? (
              <textarea required={f.required} value={state[f.name]} onChange={(e) => setState({ ...state, [f.name]: e.target.value })} className="min-h-[120px] rounded-xl border px-3 py-2 outline-none focus:ring-2" />
            ) : (
              <input type={f.type} required={f.required} value={state[f.name]} onChange={(e) => setState({ ...state, [f.name]: e.target.value })} className="rounded-xl border px-3 py-2 outline-none focus:ring-2" />
            )}
          </label>
        ))}
        <div className="flex items-center gap-3">
          <button type="submit" className="inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 focus:outline-none focus:ring-2" style={{ background: "var(--brand-accent)" }}>
            {C.cta.label}
          </button>
          {sent && <span className="text-sm">Thanks — we'll come back with a clear plan.</span>}
        </div>
        <p className="text-xs text-[var(--brand-muted)]">{C.privacy}</p>
      </form>
    </Section>
  );
}

// === FOOTER =================================================================
function Footer() {
  const F = CMS.footer;
  return (
    <footer className="mt-20 border-t">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="text-sm text-[var(--brand-muted)]">{F.left}</div>
        <nav className="flex items-center gap-4 text-sm">
          {F.right.map((r) => (
            <a key={r.label} href={r.href} className="hover:opacity-80">{r.label}</a>
          ))}
        </nav>
      </div>
    </footer>
  );
}
