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
    document.addEventListener('keydown', function (e) {
        var d = e.key === 'Tab' && openDialog();
        if (!d) { return; }
        var f = Array.prototype.filter.call(
            d.querySelectorAll('a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])'),
            function (el) { return !el.disabled && el.offsetParent !== null; });
        if (!f.length) { return; }
        var first = f[0], last = f[f.length - 1];
        if (!d.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });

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
