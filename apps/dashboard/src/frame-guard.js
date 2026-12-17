// The dashboard and sign-in pages never run inside another site's frame (clickjacking: a hidden
// frame over a fake button). GitHub Pages cannot send X-Frame-Options or frame-ancestors, so this
// classic script in <head> hides the page and moves the visitor to the real address.
if (window.top !== window.self) {
  document.documentElement.style.display = 'none';
  try { window.top.location.replace(window.location.href); } catch { /* the frame cannot navigate its parent */ }
}
