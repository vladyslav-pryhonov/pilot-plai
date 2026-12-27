// Лічильники власника (admin-lab, spec/SPEC-settings.md). Кожен тег <script> вмикає один сервіс: номер приходить даними
// в атрибуті й ще раз звіряється тут, адреси скриптів зашиті тут. Нічого не вантажиться, доки гість не погодився
// в банері сайту. Надіслана заявка дає подію без жодних даних людини.
(function () {
  var tag = document.currentScript;
  if (!tag) return;
  var read = function (name) { return tag.getAttribute('data-' + name) || ''; };
  var done = false;

  function agreed() {
    try { return localStorage.getItem(read('consent-key')) === read('consent-value'); } catch (e) { return false; }
  }
  function add(src) {
    var script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.src = src;
    document.head.appendChild(script);
  }
  var onLead = function (send) { document.addEventListener('lead:sent', function () { send(); }); };

  function google(id) {
    if (!/^G-[A-Z0-9]{6,12}$/.test(id)) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    add('https://www.googletagmanager.com/gtag/js?id=' + id);
    window.gtag('js', new Date());
    window.gtag('config', id);
    onLead(function () { window.gtag('event', 'generate_lead'); });
  }
  function meta(id) {
    if (!/^[0-9]{10,20}$/.test(id)) return;
    if (!window.fbq) {
      var queue = window.fbq = function () {
        if (queue.callMethod) queue.callMethod.apply(queue, arguments); else queue.queue.push(arguments);
      };
      window._fbq = queue;
      queue.push = queue;
      queue.loaded = true;
      queue.version = '2.0';
      queue.queue = [];
      add('https://connect.facebook.net/en_US/fbevents.js');
    }
    window.fbq('init', id);
    window.fbq('track', 'PageView');
    onLead(function () { window.fbq('track', 'Lead'); });
  }
  function plerdy(code, user) {
    if (!/^[0-9a-f]{32}$/.test(code) || !/^[0-9]{1,10}$/.test(user)) return;
    window._protocol = location.protocol === 'https:' ? 'https://' : 'http://';
    window._site_hash_code = code;
    window._suid = Number(user);
    add('https://a.plerdy.com/public/js/click/main.js?v=' + Math.random());
  }

  function load() {
    if (done) return;
    done = true;
    google(read('ga4'));
    meta(read('pixel'));
    plerdy(read('plerdy'), read('plerdy-user'));
  }

  if (agreed()) load();
  var button = document.getElementById(read('consent-button'));
  if (button) button.addEventListener('click', load);
})();
