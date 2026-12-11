const player = document.querySelector('[data-restaurant-video]');

if (player) {
  const video = player.querySelector('video');
  const button = player.querySelector('[data-video-play]');
  const mobileSource = matchMedia('(max-width: 750px), (max-width: 900px) and (pointer: coarse)');
  const manualPlayback = matchMedia('(pointer: coarse), (prefers-reduced-motion: reduce)');
  let starting = false;

  async function play() {
    if (starting || !video.paused) return;
    starting = true;
    button.disabled = true;
    button.textContent = 'Video wird geladen …';
    video.src = mobileSource.matches ? player.dataset.mobileSrc : player.dataset.desktopSrc;

    try {
      await video.play();
      video.controls = true;
      const moveFocus = document.activeElement === button;
      button.hidden = true;
      if (moveFocus) video.focus({ preventScroll: true });
    } catch {
      video.removeAttribute('src');
      video.load();
      button.textContent = 'Video abspielen';
      button.hidden = false;
    } finally {
      starting = false;
      button.disabled = false;
    }
  }

  button.hidden = false;
  button.addEventListener('click', play);

  function allowAutoplay() {
    return !mobileSource.matches && !manualPlayback.matches && !navigator.connection?.saveData;
  }

  function playAfterPaint() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (allowAutoplay() && !video.hasAttribute('src')) play();
    }));
  }

  function observePlayer() {
    if (!allowAutoplay()) return;
    if (!('IntersectionObserver' in window)) {
      playAfterPaint();
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      playAfterPaint();
    });
    observer.observe(player);
  }

  if (allowAutoplay()) {
    if (document.readyState === 'complete') observePlayer();
    else window.addEventListener('load', observePlayer, { once: true });
  }
}
