// Adds search-engine tags to the public pages and writes sitemap.xml / robots.txt.
// Run:  node scripts/seo.js            (uses BASE below)
//       node scripts/seo.js https://example.com/     (another address, e.g. a custom domain)
// Safe to run again: the block between the "seo:start" / "seo:end" markers is replaced.
const fs = require("fs");
const BASE = (process.argv[2] || "https://corvexvisuals.github.io/").replace(/\/?$/, "/");
const PAGES = ["index", "features", "support"];       // public pages; settings, admin and link stay noindex
const IMAGE = BASE + "assets/og-corvex.png";

function pick(html, re) { const m = html.match(re); return m ? m[1] : ""; }

for (const name of PAGES) {
  const file = name + ".html";
  let html = fs.readFileSync(file, "utf8");
  const nl = html.includes("\r\n") ? "\r\n" : "\n";
  html = html.split("\r\n").join("\n");
  const title = pick(html, /<title>([^<]*)<\/title>/);
  const desc = pick(html, /<meta name="description" content="([^"]*)"/);
  const url = BASE + (name === "index" ? "" : file);
  let block = [
    "  <!-- seo:start (скрипт scripts/seo.js; адресу змінюй там) -->",
    `  <link rel="canonical" href="${url}">`,
    '  <meta property="og:type" content="website">',
    '  <meta property="og:site_name" content="Corvex Visuals">',
    `  <meta property="og:title" content="${title}">`,
    `  <meta property="og:description" content="${desc}">`,
    `  <meta property="og:url" content="${url}">`,
    `  <meta property="og:image" content="${IMAGE}">`,
    '  <meta property="og:image:width" content="1200">',
    '  <meta property="og:image:height" content="630">',
    '  <meta property="og:locale" content="uk_UA">',
    '  <meta name="twitter:card" content="summary_large_image">',
    `  <meta name="twitter:title" content="${title}">`,
    `  <meta name="twitter:description" content="${desc}">`,
    `  <meta name="twitter:image" content="${IMAGE}">`,
  ];
  if (name === "index") {
    const ld = {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", name: "Corvex Visuals", alternateName: "Corvex", url: BASE, inLanguage: ["uk", "ru", "en"] },
        { "@type": "Organization", name: "Corvex Visuals", url: BASE, logo: BASE + "assets/logo/favicon-512.png" },
        { "@type": "SoftwareApplication", name: "Corvex Visuals", applicationCategory: "GameApplication", operatingSystem: "Windows",
          description: desc, url: BASE, image: IMAGE, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } },
      ],
    };
    block.push('  <script type="application/ld+json">' + JSON.stringify(ld) + "</script>");
  }
  block.push("  <!-- seo:end -->");
  const text = block.join("\n");
  if (html.includes("<!-- seo:start")) html = html.replace(/ *<!-- seo:start[\s\S]*?<!-- seo:end -->/, text);
  else html = html.replace("</head>", text + "\n</head>");
  fs.writeFileSync(file, html.split("\n").join(nl));
}

const today = new Date().toISOString().slice(0, 10);
const urls = PAGES.map((n) => `  <url><loc>${BASE}${n === "index" ? "" : n + ".html"}</loc><lastmod>${today}</lastmod></url>`).join("\n");
fs.writeFileSync("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
fs.writeFileSync("robots.txt", `User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /settings.html\nDisallow: /link.html\n\nSitemap: ${BASE}sitemap.xml\n`);
console.log("SEO ready for", BASE);
