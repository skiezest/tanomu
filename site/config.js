/*
 * Everything that changes when the name, domain or release changes lives here.
 * The page reads it on load; nothing else in site/ names the product.
 * The mark (icon-64.png, icon-128.png and apple-touch-icon.png) is the app icon, rendered from build/icon.icon.
 */
window.SITE = {
  name: 'Tanomu',
  tagline: 'Teach your agents. See what they know.',
  // The headline on the page, one line each: the lead bright, the tail quiet.
  taglineLead: 'Teach your agents.',
  taglineTail: 'See what they know.',
  closing: 'Ready to teach your agents?',
  description:
    'A Mac app for the skills your coding agents read. Ask its agent what’s missing and it writes the notes and links them, and you watch them join the graph: plain .md files, starting from the skills already in your repo.',
  domain: 'tanomu.app', // not bought yet (see knowledge/concepts/shipping.md)

  // The newest dmg, signed with Tanomu's own certificate: tanomu.cucos.zip (Vercel, release-host/)
  // redirects to it on GitHub Releases. The same link stays right for every release (RELEASING.md).
  downloadUrl: 'https://tanomu.cucos.zip/download',
  requirements: 'macOS 14 or later · Apple silicon or Intel',
  // Under the requirements. The build isn't notarized, so macOS stops the first open until
  // Open Anyway; updates after that install themselves (RELEASING.md, "Signing").
  firstOpen: 'The first time, click Open Anyway in System Settings › Privacy & Security.',

  // The source, public (PolyForm Noncommercial 1.0.0): linked from the nav and the footer.
  githubUrl: 'https://github.com/skiezest/tanomu',

  // Footer links. Placeholders until the pages and the account exist.
  copyright: '© 2026 Alex Cucos',
  termsUrl: '#terms-placeholder',
  privacyUrl: '#privacy-placeholder',
  xUrl: '#x-placeholder',
}
