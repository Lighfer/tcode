// 资源目录构建脚本（build-catalog.mjs）使用的分类、排除、文案覆盖与宽度配置。
// 与 design-resources/ 文件名及元数据的同步由 test/catalog.test.ts 守护。
export const CONFIG = {
  defaults: { deck: "html-ppt-zhangzara-broadside", web: "web-prototype", app: "mobile-app" },

  // Skeletons kept on disk but never offered: their mandatory steps need the Open Design daemon, connectors or a
  // media runtime (OD_* wrappers, artifact registration, MP4 generation) that this host does not provide, so no
  // static workflow can follow them as written.
  excludeSkeletons: ["live-artifact", "live-dashboard", "hyperframes", "video-shortform"],

  // Every skeleton not in excludeSkeletons belongs to exactly one category; list order is priority order (former Top before Standard).
  categories: [
    {
      key: "deck",
      title: "Deck — specific need (match one to one first)",
      craft: [],
      members: [
        "html-ppt-pitch-deck",
        "html-ppt-hermes-cyber-terminal",
        "html-ppt-taste-brutalist",
        "html-ppt-course-module",
        "kami-deck",
        "open-design-landing-deck",
        "weekly-update",
        "ib-pitch-book",
      ],
    },
    {
      key: "zhangzara",
      title:
        "Deck — zhangzara family, all `self` (`html-ppt-zhangzara-<x>`; pick by mood, then use)",
      prefix: "html-ppt-zhangzara-",
      craft: [],
      members: [
        "broadside",
        "bold-poster",
        "cartesian",
        "coral",
        "editorial-tri-tone",
        "neo-grid-bold",
        "peoples-platform",
        "pin-and-paper",
        "soft-editorial",
        "stencil-tablet",
        "retro-windows",
        "retro-zine",
        "sakura-chroma",
        "pink-script",
        "8-bit-orbit",
        "creative-mode",
        "daisy-days",
        "biennale-yellow",
        "block-frame",
        "capsule",
        "grove",
        "mat",
        "monochrome",
        "playful",
        "raw-grid",
        "signal",
        "studio",
        "vellum",
      ].map((x) => `html-ppt-zhangzara-${x}`),
    },
    {
      key: "dashboard",
      title: "Dashboard",
      craft: ["state-coverage"],
      members: [
        "dashboard",
        "trading-analysis-dashboard-template",
        "ai-assistant-mobile-dashboard",
      ],
    },
    {
      key: "web",
      title: "Web page",
      craft: [],
      members: [
        "web-prototype",
        "web-prototype-taste-soft",
        "web-prototype-taste-editorial",
        "web-prototype-taste-brutalist",
        "saas-landing",
        "kami-landing",
        "pricing-page",
      ],
    },
    {
      key: "app",
      title: "App",
      craft: ["state-coverage"],
      members: ["mobile-app", "kanban-board", "meeting-notes", "gamified-app", "wireframe-sketch"],
    },
    {
      key: "document",
      title: "Document / report",
      craft: ["typography-hierarchy"],
      members: [
        "blog-post",
        "docs-page",
        "digital-eguide",
        "finance-report",
        "dcf-valuation",
        "clinical-case-report",
        "eng-runbook",
        "pm-spec",
        "hr-onboarding",
        "invoice",
        "magazine-poster",
      ],
    },
    {
      key: "media",
      title: "Media / motion",
      craft: ["animation-discipline"],
      members: ["motion-frames", "sprite-animation", "social-carousel"],
    },
    {
      key: "utility",
      title: "Utility",
      craft: [],
      members: ["critique", "tweaks", "orbit-linear", "orbit-notion", "x-research"],
    },
  ],

  // Rows whose name says enough.
  nameOnly: [
    "weekly-update",
    "ib-pitch-book",
    "dashboard",
    "trading-analysis-dashboard-template",
    "saas-landing",
    "pricing-page",
    "mobile-app",
    "kanban-board",
    "meeting-notes",
    "wireframe-sketch",
    "blog-post",
    "docs-page",
    "digital-eguide",
    "finance-report",
    "dcf-valuation",
    "clinical-case-report",
    "eng-runbook",
    "pm-spec",
    "hr-onboarding",
    "invoice",
    "magazine-poster",
    "motion-frames",
    "sprite-animation",
    "social-carousel",
  ],

  // One-line text replacing the description's first sentence.
  override: {
    // YAML ends the description at " #0a0c10", so the parsed text stops at "deck —".
    "html-ppt-hermes-cyber-terminal": "Dark terminal deck for CLI / agent / dev-tool reviews",
    "kami-deck": "Print-grade kami deck: parchment, ink-blue, one serif",
    "kami-landing": "Print-grade kami one-pager or white paper",
    "open-design-landing-deck": "Atelier Zero brand deck: warm paper, collage plates",
    "web-prototype": "General responsive web page",
    critique: "5-dimension expert review of an HTML artifact",
    tweaks: "Side panel of live CSS controls to compare variants",
    "orbit-linear": "Daily digest from Linear data",
    "orbit-notion": "Daily digest from Notion data",
    "x-research": "X/Twitter sentiment research; Markdown first is fine",
  },

  // Warnings shown under the category of their first resource.
  notes: [
    {
      names: ["open-design-landing-deck"],
      text: "`scripts/compose.ts` needs sibling CSS and images that are not shipped; build from the skill, example, inputs and `schema.ts`, do not run it",
    },
  ],

  // Files that some SKILL.md files name but the package does not ship (paths under design-resources/).
  missing: [
    {
      label: "the main html-ppt skill and `full-decks.md`",
      usedBy: ["html-ppt-pitch-deck", "html-ppt-course-module", "html-ppt-hermes-cyber-terminal"],
      paths: [
        "design-skeletons/html-ppt/SKILL.md",
        "design-skeletons/html-ppt/references/full-decks.md",
        "skills/html-ppt",
      ],
    },
    {
      label: "the `open-design-landing` CSS and images",
      usedBy: ["open-design-landing-deck"],
      paths: [
        "design-skeletons/open-design-landing/styles.css",
        "design-skeletons/open-design-landing/assets",
      ],
    },
  ],

  // Skill SKILL.md files whose name differs from their directory.
  nameMismatch: ["infinite-canvas"],

  skills: {
    // gstack method skills: not offered for selection and not read by default.
    exclude: ["design-consultation", "design-review", "plan-design-review"],
    override: {
      "brand-guidelines": "Anthropic's own brand, only when the task asks for it",
      "frontend-design": "production-grade frontend UI",
      "frontend-slides": "animation-rich HTML slides",
      "infinite-canvas": "infinite-canvas delivery (`scripts/adapt-canvas.mjs`)",
      "taste-skill": "anti-slop tuning: density, motion, variance",
    },
  },

  // DESIGN.md `> Category:` value -> catalog group (group order = render order).
  systemGroups: {
    "Productivity & SaaS": "Tech / SaaS",
    "Developer Tools": "Tech / SaaS",
    "Design & Creative": "Tech / SaaS",
    "Themed & Unique": "Tech / SaaS",
    "Professional & Corporate": "Tech / SaaS",
    "Media & Consumer": "Tech / SaaS",
    "E-Commerce & Retail": "Tech / SaaS",
    "Bold & Expressive": "Style",
    "Creative & Artistic": "Style",
    "Morphism & Effects": "Style",
    "Layout & Structure": "Style",
    "Editorial & Print": "Editorial",
    "Editorial · Studio": "Editorial",
    "Fintech & Crypto": "Fintech",
    Automotive: "Automotive",
  },
  systemNotes: { kami: "only via kami-* skeletons" },
  // Short descriptions for systems without an Agent Prompt Guide (brand systems are listed by name).
  systemOverride: {
    agentic: "AI-first, delegated task flows",
    application: "purple app dashboard, top nav",
    arc: "translucent, sidebar-first",
    artistic: "expressive type, bold color",
    bento: "modular card grid",
    bold: "heavy type, high contrast",
    brutalism: "raw anti-design",
    glassmorphism: "frosted translucent layers",
  },

  // craft/<name>.md -> when to read. Key set must equal the craft/ directory.
  craft: {
    typography: "baseline, always",
    color: "baseline, always",
    "anti-ai-slop": "baseline, always",
    "accessibility-baseline": "baseline, always",
    "state-coverage": "apps, dashboards: loading/empty/error",
    "typography-hierarchy": "text-heavy pages",
    "typography-hierarchy-editorial": "content sites, magazine style",
    "animation-discipline": "any motion",
    "form-validation": "forms",
    "laws-of-ux": "highly interactive UI",
    "rtl-and-bidi": "Arabic/Hebrew only, even if a skeleton lists it",
  },
  craftBaseline: ["typography", "color", "anti-ai-slop", "accessibility-baseline"],
  craftAlias: { "motion-discipline": "animation-discipline" },
  craftDrop: ["typographic-rhythm", "pixel-discipline"],
  craftConditional: ["rtl-and-bidi"],

  // Triggers shared by the whole zhangzara family carry no routing signal.
  stopTriggers: ["html deck", "html slides", "zhangzara"],

  textWidth: 52,
  shortTextWidth: 40,
};
