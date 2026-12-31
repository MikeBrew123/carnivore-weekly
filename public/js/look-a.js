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
