// Before the first paint, or the dark room would begin with a flash of the light one.
try {
  if (localStorage.getItem('frameprint-room') === 'dark') {
    document.documentElement.dataset.room = 'dark';
    document.querySelector('meta[name=theme-color]').setAttribute('content', '#131313');
  }
} catch {}
