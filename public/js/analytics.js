// DOVECHEK traffic measurement (Google Analytics / Google tag).
// Public pages only: private activity (sign-in, report form, messages,
// calls, profile, alerts, admin) is never measured. Automatic page_view
// is disabled; page views are sent manually for allowlisted public routes
// with sanitised paths (no report IDs, no query strings, no hash).
//
// LGBT Safety privacy (Jan 1, 2027): the #/lgbt section is NOT measured
// and the Google tag is not even loaded while a visitor is only on that
// section. The tag script loads lazily, on the first allowlisted public
// page view/event — so landing directly on LGBT Safety sends nothing to
// Google. Navigating from a measured page into LGBT Safety sends no
// page_view for it, and events are refused while on that route.
(function () {
  var TAG_ID = 'GTM-P4J5XV2H';
  var script = document.currentScript;
  var staticPage = script && script.getAttribute('data-page');
  var staticTitle = script && script.getAttribute('data-title');
  var isSpa = script && script.getAttribute('data-spa') === '1';

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;

  var tagLoaded = false;
  function loadTag() {
    if (tagLoaded) return;
    tagLoaded = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + TAG_ID;
    document.head.appendChild(s);
    gtag('js', new Date());
    gtag('config', TAG_ID, {
      send_page_view: false,
      anonymize_ip: true,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      page_location: location.origin + location.pathname
    });
  }

  function onLgbtRoute() {
    var h = (location.hash || '').split('?')[0];
    return h === '#/lgbt' || h === '#/lgbt/' || h === '#/lgbt-safety' || h === '#/lgbt-safety/';
  }

  function pageView(path, title) {
    if (!path || onLgbtRoute()) return;
    loadTag();
    gtag('event', 'page_view', {
      page_path: path,
      page_title: title || document.title,
      page_location: location.origin + path
    });
  }

  function trackEvent(name, params) {
    if (onLgbtRoute()) return;
    loadTag();
    var p = params || {};
    p.page_location = location.origin + location.pathname;
    gtag('event', name, p);
  }

  // Allowlisted public SPA hash routes -> generic measured path.
  // Everything else (auth, report form, messages, calls, profile,
  // alerts, admin, live, LGBT Safety, unknown) returns null and is
  // not measured.
  function publicPathForHash(hash) {
    var h = (hash || '').split('?')[0];
    if (h === '' || h === '#' || h === '#/' || h === '#/home' || h === '#/home/') return '/home';
    if (h === '#/archive' || h === '#/archive/') return '/archive';
    if (h === '#/map' || h === '#/map/') return '/map';
    if (h === '#/news/read') return '/news/read';
    if (/^#\/report\/[^/]+$/.test(h)) return '/report';
    if (h === '#/privacy' || h === '#/privacy/') return '/privacy';
    if (h === '#/terms' || h === '#/terms/') return '/terms';
    return null;
  }

  var lastPath = null;
  function measureRoute() {
    var path = publicPathForHash(location.hash);
    if (!path || path === lastPath) { if (!path) lastPath = null; return; }
    lastPath = path;
    pageView(path);
  }

  window.dovechekAnalytics = {
    pageView: pageView,
    event: trackEvent,
    publicPathForHash: publicPathForHash
  };

  if (staticPage) pageView(staticPage, staticTitle);
  if (isSpa) {
    window.addEventListener('hashchange', measureRoute);
    measureRoute();
  }
})();
