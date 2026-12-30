/* GitHub Pages cannot send X-Frame-Options, so refuse to show inside another
   site's frame. This stops clickjacking of the sign-in and account pages. */
if (window.top !== window.self) {
  document.documentElement.classList.add('framed');
}
