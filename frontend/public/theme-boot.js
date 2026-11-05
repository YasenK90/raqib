// Pre-paint theme boot. Dark is the :root default in index.css, so only
// light needs a flag. Served as a plain same-origin file (public/): CSP
// scriptSrc 'self' allows it with no hash coupling, and Vite never minifies
// public/ assets, so the bytes cannot drift.
try {
  if (localStorage.getItem('sentinel:theme') === 'light') {
    document.documentElement.dataset.theme = 'light';
    var m = document.querySelector('meta[name="color-scheme"]');
    if (m) m.setAttribute('content', 'light');
  }
} catch { /* storage unavailable (private mode etc.) — dark theme is the default */ }
