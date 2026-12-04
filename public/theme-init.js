/*
 * Wird synchron im <head> geladen, damit beim Seitenaufbau kein falsches Farbschema aufblitzt.
 * Der Standard (hell oder dunkel) kommt vom Server (data-theme-default am <html>);
 * eine gespeicherte Wahl des Besuchers hat Vorrang, sofern Umschalten erlaubt ist.
 * Externe Datei statt Inline-Skript, damit die Content-Security-Policy ohne 'unsafe-inline' auskommt.
 */
(function () {
  try {
    var root = document.documentElement;
    if (root.getAttribute('data-theme-switchable') !== 'on') return;
    var stored = localStorage.getItem('color-scheme');
    if ((stored === 'light' || stored === 'dark') && stored !== root.getAttribute('data-theme-default')) {
      var meta = document.querySelector('meta[name="color-scheme"]');
      var color = document.querySelector('meta[name="theme-color"]');
      meta.content = stored;
      if (color) color.content = color.getAttribute('data-' + stored) || color.content;
    }
  } catch (e) {
    /* Speicher blockiert: einfach beim Standard bleiben */
  }
})();
