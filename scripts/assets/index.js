const formatLocalDate = (isoString, options) => {
  const date = new Date(isoString);
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toLocaleString(undefined, options);
};

// Re-render timestamps in the viewer's own locale and timezone
(() => {
  const element = document.getElementById('genDate');
  const formattedDate = element && formatLocalDate(element.dateTime, { dateStyle: 'long', timeStyle: 'short' });
  if (formattedDate) {
    element.textContent = formattedDate;
  }

  document.querySelectorAll('.ver[data-date]').forEach((version) => {
    const formattedVersionDate = formatLocalDate(version.dataset.date, { dateStyle: 'medium' });
    if (formattedVersionDate) {
      version.title = version.dataset.notes
        ? `${formattedVersionDate}: ${version.dataset.notes}`
        : formattedVersionDate;
    }
  });
})();

// Fast, smooth in-page navigation
(() => {
  const clearHighlight = () => {
    const target = document.querySelector('.card.current-target');
    target?.classList.remove('current-target');
  };

  const addHighlight = (target) => {
    clearHighlight();
    if (!target?.classList.contains('card')) {
      return;
    }

    void target.offsetWidth;
    target.classList.add('current-target');
  };

  let scrollAnimationFrame;
  const stopScrolling = () => {
    cancelAnimationFrame(scrollAnimationFrame);
    scrollAnimationFrame = undefined;
  };

  const scrollToTarget = (target) => {
    stopScrolling();
    const current = window.scrollY;
    const destination = target.getBoundingClientRect().top + current - parseFloat(getComputedStyle(target).scrollMarginTop);

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.scrollTo(0, destination);
      return;
    }

    const delta = destination - current;
    const startTime = performance.now();

    const animate = (time) => {
      const progress = Math.min(1, (time - startTime) / 280);
      window.scrollTo(0, current + delta * (progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2));
      scrollAnimationFrame = progress < 1 ? requestAnimationFrame(animate) : undefined;
    };

    scrollAnimationFrame = requestAnimationFrame(animate);
  };

  const getHashTarget = (hash) => document.getElementById(hash.slice(1));
  const jumpTo = (target) => {
    const hash = `#${target.id}`;
    if (location.hash !== hash) {
      history.pushState(null, '', hash);
    }

    addHighlight(target);
    scrollToTarget(target);
  };

  const menu = document.querySelector('select.jump');
  menu?.addEventListener('change', () => {
    const section = document.getElementById(menu.value);
    menu.value = '';
    if (!section) {
      return;
    }

    const heading = section.querySelector('.group-title');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
    jumpTo(section);
  });

  addEventListener('popstate', () => {
    stopScrolling();
    addHighlight(getHashTarget(location.hash));
  });

  document.addEventListener('animationend', (event) => {
    if (event.animationName === 'target-highlight' && event.target instanceof Element) {
      event.target.classList.remove('current-target');
    }
  });

  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element
      ? event.target.closest('.permalink[href^="#"]')
      : null;
    if (!link) {
      return;
    }

    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }

    const hash = link.getAttribute('href');
    const target = getHashTarget(hash);
    if (!target) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    jumpTo(target);
  });

  addHighlight(getHashTarget(location.hash));
})();

// On non-Mac visitors, the markedit:// deep link won't work; point them to the app instead
(() => {
  // iPhone/iPad user agents also contain "Mac OS X", so match "Macintosh"
  // and exclude touch devices (iPadOS reports Macintosh but has touch points).
  const isMac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;
  if (isMac) {
    return;
  }

  document.querySelectorAll('.btn.install').forEach((button) => {
    button.href = 'https://github.com/MarkEdit-app/MarkEdit';
    const label = button.querySelector('.install-label');
    if (label) {
      label.textContent = 'Get MarkEdit';
    }
  });
})();
