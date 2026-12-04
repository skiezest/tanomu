// Fills the page from config.js and reveals the closing section. The app demo is demo.js (built from demo/).
;(() => {
  const site = window.SITE
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const still = document.documentElement.classList.contains('still')

  document.title = `${site.name}: ${site.tagline}`
  document.querySelector('meta[name="description"]').content = site.description

  for (const el of document.querySelectorAll('[data-site]')) el.textContent = site[el.dataset.site]
  // A footer link whose page doesn't exist yet (null in config.js) is left out.
  for (const el of document.querySelectorAll('[data-site-href]')) {
    const href = site[el.dataset.siteHref]
    if (href) el.href = href
    else el.remove()
  }
  for (const col of document.querySelectorAll('.footer-col')) if (!col.querySelector('a')) col.remove()

  for (const el of document.querySelectorAll('[data-download]')) {
    if (site.downloadUrl) {
      el.href = site.downloadUrl
    } else {
      el.setAttribute('aria-disabled', 'true')
      el.removeAttribute('href')
    }
  }
  // The requirements, and how to open it the first time, one line each.
  for (const el of document.querySelectorAll('[data-download-note]')) {
    el.replaceChildren(...[site.requirements, site.firstOpen].filter(Boolean).map((text) => Object.assign(document.createElement('span'), { textContent: text })))
  }
  document.querySelector('[data-copyright]').textContent = site.copyright

  // The closing section rises in once it's on screen.
  const reveals = document.querySelectorAll('.reveal')
  if (reduced || still || !('IntersectionObserver' in window)) {
    for (const el of reveals) el.classList.add('is-in')
  } else {
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('is-in')
        io.unobserve(entry.target)
      }
    }, { rootMargin: '0px 0px -10% 0px' })
    for (const el of reveals) io.observe(el)
  }
})()
