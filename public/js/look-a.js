/* Look A pages: menu button, article contents list, footer "Send feedback". */
(function () {
    'use strict';
    var btn = document.querySelector('.la-menu-btn');
    var nav = document.querySelector('.la-nav');
    function setMenu(open) {
        nav.classList.toggle('la-open', open);
        btn.setAttribute('aria-expanded', String(open));
    }
    btn.addEventListener('click', function () { setMenu(!nav.classList.contains('la-open')); });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && nav.classList.contains('la-open')) { setMenu(false); btn.focus(); }
    });

    // Mark the page you are on
    var here = window.location.pathname.replace(/index\.html$/, '');
    Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) {
        if (a.pathname.replace(/index\.html$/, '') === here) { a.setAttribute('aria-current', 'page'); }
    });

    // A table wide enough to scroll sideways can be reached and scrolled from a keyboard
    function reachWideTables() {
        Array.prototype.forEach.call(document.querySelectorAll('main table'), function (table) {
            if (table.scrollWidth > table.clientWidth + 1) { table.tabIndex = 0; } else { table.removeAttribute('tabindex'); }
        });
    }
    reachWideTables();
    window.addEventListener('load', reachWideTables);
    window.addEventListener('resize', reachWideTables);

    // Contents list: closed on phones, open beside the text on wide screens
    var toc = document.querySelector('.la-toc');
    if (toc) {
        var wide = window.matchMedia('(min-width:1000px)');
        var sync = function () { toc.open = wide.matches; };
        if (wide.addEventListener) { wide.addEventListener('change', sync); }
        sync();
    }

    // Feedback and refund forms: send the cursor back to the link that opened them
    // when they close, and keep Tab inside the form while it is open.
    var lastOpener = null;
    document.addEventListener('click', function (e) {
        var o = e.target.closest && e.target.closest('.la-feedback, [data-open-refund-modal]');
        if (o) { lastOpener = o; }
    }, true);
    function openDialog() {
        var list = document.querySelectorAll('#feedback-modal, #refund-modal');
        for (var i = 0; i < list.length; i++) {
            if (list[i].style.display && list[i].style.display !== 'none') { return list[i]; }
        }
        return null;
    }
    var wasOpen = null;
    new MutationObserver(function () {
        var now = openDialog();
        if (wasOpen && !now && lastOpener) {
            var a = document.activeElement;
            if (!a || a === document.body || wasOpen.contains(a)) { lastOpener.focus(); }
        }
        wasOpen = now;
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] });
    // Tab is moved by hand, because Safari by default skips links and buttons and
    // would otherwise step out of the form from its last text field.
    function tabStops(d) {
        return Array.prototype.filter.call(
            d.querySelectorAll('a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])'),
            function (el) {
                if (el.disabled || el.offsetParent === null) { return false; }
                if (el.type !== 'radio') { return true; }
                // One stop per group of choices: the chosen one, or the first
                var group = d.querySelectorAll('input[type="radio"][name="' + el.name + '"]');
                var chosen = Array.prototype.filter.call(group, function (r) { return r.checked; })[0];
                return el === (chosen || group[0]);
            });
    }
    document.addEventListener('keydown', function (e) {
        var d = e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey && openDialog();
        if (!d) { return; }
        var f = tabStops(d);
        if (!f.length) { return; }
        var i = f.indexOf(document.activeElement);
        if (i === -1 && d.contains(document.activeElement) && document.activeElement.type === 'radio') {
            i = f.indexOf(f.filter(function (el) { return el.name === document.activeElement.name; })[0]);
        }
        e.preventDefault();
        if (i === -1) { f[e.shiftKey ? f.length - 1 : 0].focus(); return; }
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    });

    // Roundup: once "Read the whole roundup" opens, its button goes away, so the
    // cursor moves to the text it revealed instead of falling back to the page top.
    var round = document.querySelector('.la-round details');
    if (round) {
        round.addEventListener('toggle', function () {
            var rest = round.querySelector('.la-round-rest');
            if (round.open && rest) { rest.focus({ preventScroll: true }); }
        });
    }

    // Same impression event the old calculator box sent; the Command Center reads it
    var calcHead = document.querySelector('.la-calc h2');
    if (calcHead && typeof gtag === 'function') {
        gtag('event', 'blog_calculator_cta_impression', { article: window.location.pathname, cta_headline: calcHead.textContent });
    }

    // Same impression event the starter series box sent on today's articles
    if (document.querySelector('.la-mail a[href="/starter-plan.html"]') && typeof gtag === 'function') {
        gtag('event', 'starter_plan_cta_impression', { article: window.location.pathname });
    }

    // The feedback form loads on the first tap, so readers who never use it never fetch it.
    // feedback-modal.js attaches itself to #feedback-button, which this layout keeps hidden.
    var loading = false;
    document.querySelector('.la-feedback').addEventListener('click', function () {
        var opener = document.getElementById('feedback-button');
        if (opener) { opener.click(); return; }
        if (loading) { return; }
        loading = true;
        fetch('/components/feedback-modal.html').then(function (r) {
            if (!r.ok) { throw new Error('feedback form ' + r.status); }
            return r.text();
        }).then(function (html) {
            var div = document.createElement('div');
            div.innerHTML = html;
            document.body.appendChild(div);
            var s = document.createElement('script');
            s.src = '/js/feedback-modal.js';
            s.onload = function () { document.getElementById('feedback-button').click(); };
            document.body.appendChild(s);
        }).catch(function () { loading = false; });
    });
})();
