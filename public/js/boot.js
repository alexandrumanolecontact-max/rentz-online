// Bootstrap sincron pre-randare: dacă există deja o sesiune activă pe dispozitiv,
// intrăm direct în ecranul contului fără a mai afișa formularul de autentificare.
(function () {
  try {
    if (window.location.hash && window.location.hash.indexOf('type=recovery') !== -1) {
      return;
    }

    var hasSbToken = false;
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key && key.indexOf('sb-') === 0 && key.indexOf('-auth-token') !== -1) {
        var rawToken = localStorage.getItem(key);
        if (rawToken && rawToken.indexOf('access_token') !== -1) {
          hasSbToken = true;
          break;
        }
      }
    }

    if (!hasSbToken) return;

    var cachedUserRaw = localStorage.getItem('rentz_cached_user_v1');
    if (cachedUserRaw) {
      var cachedUser = JSON.parse(cachedUserRaw);
      if (cachedUser && cachedUser.displayName) {
        document.documentElement.dataset.authBoot = 'menu';
        return;
      }
    }

    document.documentElement.dataset.authBoot = 'restoring';
  } catch (_err) {
    // Ignorăm dacă localStorage nu este accesibil
  }
})();
