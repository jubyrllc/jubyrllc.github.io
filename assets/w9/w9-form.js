/* ============================================================
   w9-form.js: fill in and sign a W-9 without leaving the page.
   Ruby, 2026-12-28: "as they type the info in, it automatically puts it
   on the government official version and then saves it that way", signed
   by typing their name and drawing their signature.

   The blank is the IRS's own file (fw9-2024-03.pdf, Rev. March 2024).
   ops() lists what goes where, in PDF points on page 1. The live preview
   and the saved PDF both draw from that one list, so they can't differ.
   When the IRS puts out a new revision: new PDF, new page image, check
   every position in BOX.

   Nothing typed is stored or sent on its own: the numbers exist only in
   this page and in the finished PDF handed to onSave().

   W9Form.mount(el, { name, onSave(fileB64, sign) -> Promise, onDone() })
   ============================================================ */
(function(){
  "use strict";
  var HERE = (document.currentScript && document.currentScript.src || "assets/w9/w9-form.js").replace(/[^\/]*$/, "");
  var PW = 611.976, PH = 791.968, REV = "W-9 (Rev. March 2024)";

  /* x, y (from the bottom), width, height */
  var BOX = {
    name:[58.6,660,517.4,14], business:[58.6,636,517.4,14], llcCode:[417.6,589,28.8,11], otherText:[162.4,552,284,12],
    exempt:[543.6,588,32.4,12], fatca:[500.6,552,75.4,12], street:[58.6,492,329.4,14], city:[58.6,468,329.4,14],
    sign:[122,196.5,258,18], date:[424,196.5,150,14]
  };
  var TICK = { individual:[73,603.7], ccorp:[180,603.7], scorp:[252,603.7], partnership:[324,603.7], trust:[388.8,603.7], llc:[73,590.5], other:[73,554], foreign:[440.6,521] };
  var SSN = [[417.6,3],[475.2,2],[518.4,4]], EIN = [[417.6,2],[460.8,7]], CELL = 14.4;
  /* item 2 of the certification, crossed out when the IRS has notified them */
  var ITEM2 = [[44,307,560],[44,297.2,571],[44,287.4,207]];

  var KINDS = [["individual","Just me"],["single","My own LLC, one owner"],["llc","LLC, more than one owner or taxed as a corporation"],["scorp","S corporation"],["ccorp","C corporation"],["partnership","Partnership"],["trust","Trust or estate"],["other","Other"]];
  var STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY AS GU MP VI AA AE AP".split(" ");

  var esc = function(t){ return String(t == null ? "" : t).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;"); };
  var dig = function(t){ return String(t || "").replace(/\D/g, ""); };
  function load(src){ return new Promise(function(ok, no){ var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }

  function mount(el, opt){
    var V = { name:opt.name || "", kind:"", tin:"ssn" }, sig = null, strokes = [], focus = "", busy = false, savedUrl = "";
    var today = new Date().toLocaleDateString("en-US", { timeZone:"America/New_York", month:"2-digit", day:"2-digit", year:"numeric" });
    var solo = function(){ return V.kind === "individual" || V.kind === "single"; };
    var needs3b = function(){ return V.kind === "partnership" || V.kind === "trust" || (V.kind === "llc" && V.llcCode === "P"); };
    var tin = function(){ return solo() ? V.tin : "ein"; };

    function row(k, label, more, help){ return '<div class="ifield"><label for="w9-' + k + '">' + label + '</label><input id="w9-' + k + '" data-w="' + k + '" type="text" ' + (more || 'autocomplete="off"') + ' value="' + esc(V[k]) + '">' + (help ? '<p class="help">' + help + "</p>" : "") + "</div>"; }
    function chips(k, list, label){ return '<div class="ifield" role="group" aria-label="' + label + '"><span class="ifield__lbl">' + label + '</span><div class="iopts">' + list.map(function(o){ return '<button type="button" class="ichip' + (V[k] === o[0] ? " on" : "") + '" data-wk="' + k + '" value="' + o[0] + '" aria-pressed="' + (V[k] === o[0]) + '">' + o[1] + "</button>"; }).join("") + "</div></div>"; }

    el.innerHTML = '<div class="w9f"><div class="w9f-view"><canvas data-page role="img" aria-label="Your W-9, filling in as you type"></canvas></div><div class="w9f-in">'
      + chips("kind", KINDS, "How do you file taxes?")
      + '<div data-rest hidden></div></div></div>';
    var rest = el.querySelector("[data-rest]"), page = el.querySelector("[data-page]");

    function drawRest(){
      var s = solo();
      rest.innerHTML =
        row("name", s ? "Your legal name" : "Legal name of the business", s ? 'autocomplete="name"' : 'autocomplete="organization"', s ? "As on your tax return, not your stage name." : "As on its tax return.")
        + (V.kind === "llc" ? chips("llcCode", [["P","Partnership"],["S","S corporation"],["C","C corporation"]], "How is the LLC taxed?") : "")
        + (V.kind === "other" ? row("otherText", "What kind of entity?") : "")
        + row("business", V.kind === "single" ? "LLC name" : "Business name <span class=\"w9f-opt\">Optional</span>", 'autocomplete="organization"', V.kind === "single" ? "" : "Only if it's different.")
        + row("street", "Address", 'autocomplete="street-address"') 
        + '<div class="ifield"><div class="w9f-csz"><div><label for="w9-cityName">City</label><input id="w9-cityName" data-w="cityName" type="text" autocomplete="address-level2" value="' + esc(V.cityName) + '"></div><div><label for="w9-state">State</label><select id="w9-state" data-w="state" autocomplete="address-level1"><option value=""></option>' + STATES.map(function(x){ return "<option" + (V.state === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + '</select></div><div><label for="w9-zip">ZIP</label><input id="w9-zip" data-w="zip" type="text" inputmode="numeric" autocomplete="postal-code" maxlength="10" value="' + esc(V.zip) + '"></div></div></div>'
        + (s ? chips("tin", [["ssn","SSN or ITIN"],["ein","EIN"]], "Which tax number?") : "")
        + row("num", tin() === "ssn" ? "Social Security number or ITIN" : "Employer ID number (EIN)", 'inputmode="numeric" autocomplete="off" maxlength="11" placeholder="' + (tin() === "ssn" ? "000-00-0000" : "00-0000000") + '"', V.kind === "single" ? "Yours as the owner, not the LLC's." : "")
        + (needs3b() ? '<div class="ifield"><label class="ft-check"><input type="checkbox" data-wb="foreign"' + (V.foreign ? " checked" : "") + "><span>We have foreign partners, owners or beneficiaries.</span></label></div>" : "")
        + '<details class="w9f-rare"' + (V.rare ? " open" : "") + '><summary>Rare: exemptions or backup withholding</summary>'
        + '<div class="ifield"><label class="ft-check"><input type="checkbox" data-wb="held"' + (V.held ? " checked" : "") + "><span>The IRS notified me that I'm currently subject to backup withholding. (Crosses out item 2.)</span></label></div>"
        + (s ? "" : row("exempt", "Exempt payee code", 'autocomplete="off" maxlength="4"') + row("fatca", "FATCA exemption code", 'autocomplete="off" maxlength="4"')) + "</details>"
        /* The certification is the form's own wording, as the IRS asks. */
        + '<div class="ifield w9f-cert"><p><b>Under penalties of perjury, I certify that:</b></p><ol><li>The number shown on this form is my correct taxpayer identification number (or I am waiting for a number to be issued to me); and</li><li data-item2>I am not subject to backup withholding because (a) I am exempt from backup withholding, or (b) I have not been notified by the Internal Revenue Service (IRS) that I am subject to backup withholding as a result of a failure to report all interest or dividends, or (c) the IRS has notified me that I am no longer subject to backup withholding; and</li><li>I am a U.S. citizen or other U.S. person; and</li><li>The FATCA code(s) entered on this form (if any) indicating that I am exempt from FATCA reporting is correct.</li></ol><p>The Internal Revenue Service does not require your consent to any provision of this document other than the certifications required to avoid backup withholding.</p><p>Not a U.S. person? Don\'t sign this. <a href="mailto:ruby@margolisphilly.com">Email us</a> for the right form.</p></div>'
        + row("signed", "E-signature: type your full name", 'autocomplete="name"')
        + '<div class="ifield"><span class="ifield__lbl" id="w9-draw">Draw your signature</span><div class="w9f-pad"><canvas data-pad aria-labelledby="w9-draw" role="img"></canvas><i aria-hidden="true">x</i><button type="button" class="w9f-clear" data-clear hidden>Clear</button></div>'
        + '<label class="ft-check"><input type="checkbox" data-wb="nodraw"' + (V.nodraw ? " checked" : "") + "><span>I can't draw it. Use my typed name.</span></label></div>"
        + '<p class="w9f-err" role="alert" data-err></p>'
        + '<p class="help w9f-need" data-need></p><div class="w9f-end"><button type="button" class="ft-btn" data-save disabled>Sign and send my W-9</button><button type="button" class="ft-btn ghost" data-see disabled>See the full form</button></div>'
        + '<p class="help w9f-safe">Saved as the official IRS form in our private files. Only used for taxes and payouts.</p>';
      pad(); gate();
    }

    /* ---------- what goes on the form ---------- */
    function cityLine(){ var c = String(V.cityName || "").trim(), z = String(V.zip || "").trim(); return [c + (c && V.state ? "," : ""), V.state, z].filter(Boolean).join(" "); }
    function ops(){
      var o = [], text = function(k, v, size, font){ v = String(v || "").trim(); if(v) o.push({ t:"text", k:k, s:v, b:BOX[k], size:size || 10, font:font || "body" }); };
      var box = { single:"individual" }[V.kind] || V.kind;
      if(TICK[box]) o.push({ t:"x", b:TICK[box] });
      text("name", V.name); text("business", V.business);
      if(V.kind === "llc") text("llcCode", V.llcCode);
      if(V.kind === "other") text("otherText", V.otherText);
      if(V.kind && !solo()){ text("exempt", V.exempt); text("fatca", V.fatca); }
      if(needs3b() && V.foreign) o.push({ t:"x", b:TICK.foreign });
      text("street", V.street); text("city", cityLine());
      var n = dig(V.num).slice(0, 9), at = 0, y = tin() === "ssn" ? 396 : 348;
      if(V.kind) (tin() === "ssn" ? SSN : EIN).forEach(function(g){ for(var i = 0; i < g[1] && at < n.length; i++, at++) o.push({ t:"text", k:"num", s:n[at], b:[g[0] + i * CELL, y, CELL, 24], size:13, font:"body", mid:true }); });
      if(V.held) ITEM2.forEach(function(l){ o.push({ t:"line", b:l }); });
      var who = String(V.signed || "").trim();
      if(sig && !V.nodraw) o.push({ t:"sig", b:[122,195,150,21] });
      else if(who && V.nodraw) o.push({ t:"text", k:"signed", s:who, b:[122,196.5,150,18], size:15, font:"script" });
      if(who && (V.nodraw || sig)) o.push({ t:"text", k:"signed", s:"E-signed by " + who, b:[278,197,120,10], size:7, font:"body" });
      if(who && (V.nodraw || sig)) text("date", today);
      return o;
    }
    var FONT = { body:"Helvetica, Arial, sans-serif", script:'"Times New Roman", Times, serif' };
    var css = function(op, size){ return (op.font === "script" ? "italic " : "") + size + "px " + FONT[op.font]; };

    /* ---------- the live preview ---------- */
    var img = new Image(); img.onload = paint; img.src = HERE + "fw9-page1.png";
    var ZOOM = { kind:[60,578,400,80], name:[30,640,300,60], business:[30,616,300,60], otherText:[60,535,300,60], llcCode:[290,565,300,60], street:[30,474,300,60], cityName:[30,450,300,60], state:[30,450,300,60], zip:[30,450,300,60], num:[330,340,270,100], exempt:[330,545,270,70], fatca:[330,545,270,70], signed:[36,186,370,60], draw:[36,186,370,60] };
    function paint(){
      if(!page.isConnected || !img.naturalWidth) return;
      var view = page.parentNode, z = view.clientWidth > view.parentNode.clientWidth * .8 && (ZOOM[focus] || ZOOM.kind);
      /* One column (phones): a strip of the form that follows the box they're in.
         Beside the boxes when there is room: the whole form. */
      var r = z || [30, 186, 552, 576], w = page.parentNode.clientWidth, d = window.devicePixelRatio || 1, k = w / r[2], h = r[3] * k;
      page.style.height = h + "px"; page.width = w * d; page.height = h * d;
      var c = page.getContext("2d"), q = img.naturalWidth / PW;
      c.setTransform(d, 0, 0, d, 0, 0); c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
      c.imageSmoothingQuality = "high";
      c.drawImage(img, r[0] * q, (PH - r[1] - r[3]) * q, r[2] * q, r[3] * q, 0, 0, w, h);
      c.setTransform(d * k, 0, 0, d * k, -r[0] * k * d, (r[1] + r[3]) * k * d);
      ops().forEach(function(op){ put(c, op); });
    }
    /* c is in PDF points with y flipped: a baseline at y is drawn at -y */
    function put(c, op){
      var b = op.b; c.fillStyle = c.strokeStyle = "#12246B";
      if(op.t === "x"){ c.lineWidth = 1.4; c.beginPath(); c.moveTo(b[0] + 1.4, -b[1] - 1.4); c.lineTo(b[0] + 6.6, -b[1] - 6.6); c.moveTo(b[0] + 6.6, -b[1] - 1.4); c.lineTo(b[0] + 1.4, -b[1] - 6.6); c.stroke(); }
      else if(op.t === "line"){ c.lineWidth = .9; c.beginPath(); c.moveTo(b[0], -b[1]); c.lineTo(b[2], -b[1]); c.stroke(); }
      else if(op.t === "sig"){ var f = fit(sig, b); c.drawImage(sig, f[0], -f[1] - f[3], f[2], f[3]); }
      else { var s = sizeOf(op, c); c.font = css(op, s); c.fillText(op.s, op.mid ? b[0] + (b[2] - c.measureText(op.s).width) / 2 : b[0] + 2, -base(op, s)); }
    }
    function sizeOf(op, c){ c.font = css(op, op.size); var w = c.measureText(op.s).width, room = op.b[2] - 3; return w > room ? Math.max(4, op.size * room / w) : op.size; }
    function base(op, s){ return op.b[1] + (op.b[3] - s * .72) / 2; }
    function fit(im, b){ var k = Math.min(b[2] / im.width, b[3] / im.height); return [b[0], b[1], im.width * k, im.height * k]; }

    /* ---------- the saved PDF: the IRS file, page 1, same ops ---------- */
    async function build(){
      if(!window.PDFLib) await load(HERE + "pdf-lib.min.js");
      var L = window.PDFLib, res = await fetch(HERE + "fw9-2024-03.pdf");
      if(!res.ok) throw "Couldn't load the IRS form. Check your connection and try again.";
      var d = await L.PDFDocument.load(await res.arrayBuffer()), ink = L.rgb(.07,.14,.42), m = document.createElement("canvas").getContext("2d");
      d.getForm().flatten();                                   // blank boxes gone, so nothing can be typed over later
      for(var i = d.getPageCount() - 1; i > 0; i--) d.removePage(i);
      d.catalog.delete(L.PDFName.of("Names")); d.catalog.delete(L.PDFName.of("OpenAction"));
      var p = d.getPage(0), F = { body:await d.embedFont(L.StandardFonts.Helvetica), script:await d.embedFont(L.StandardFonts.TimesRomanItalic) };
      for(var op of ops()){
        var b = op.b;
        if(op.t === "x"){ p.drawLine({ start:{x:b[0]+1.4,y:b[1]+1.4}, end:{x:b[0]+6.6,y:b[1]+6.6}, thickness:1.4, color:ink }); p.drawLine({ start:{x:b[0]+6.6,y:b[1]+1.4}, end:{x:b[0]+1.4,y:b[1]+6.6}, thickness:1.4, color:ink }); }
        else if(op.t === "line") p.drawLine({ start:{x:b[0],y:b[1]}, end:{x:b[2],y:b[1]}, thickness:.9, color:ink });
        else if(op.t === "sig"){ var f = fit(sig, b); p.drawImage(await d.embedPng(sig.toDataURL("image/png")), { x:f[0], y:f[1], width:f[2], height:f[3] }); }
        else {
          var s = sizeOf(op, m), x = b[0] + 2, w = null;
          try{ w = F[op.font].widthOfTextAtSize(op.s, s); }catch(e){}
          if(w != null) p.drawText(op.s, { x:op.mid ? b[0] + (b[2] - w) / 2 : x, y:base(op, s), size:s, font:F[op.font], color:ink });
          else {   /* a letter the PDF's built-in fonts lack (ł, ş, 李): drawn as a picture of the text */
            var t = document.createElement("canvas"), g = t.getContext("2d"), z = 6; g.font = css(op, s); w = g.measureText(op.s).width;
            t.width = Math.ceil((w + 2) * z); t.height = Math.ceil(s * 1.5 * z); g.scale(z, z); g.font = css(op, s); g.fillStyle = "#12246B"; g.fillText(op.s, 0, s * 1.1);
            p.drawImage(await d.embedPng(t.toDataURL("image/png")), { x:x, y:base(op, s) - s * .4, width:t.width / z, height:t.height / z });
          }
        }
      }
      d.setTitle(REV); return d.save();
    }

    /* ---------- the drawn signature ---------- */
    function pad(){
      var c = rest.querySelector("[data-pad]"), clear = rest.querySelector("[data-clear]"), box = c.parentNode, on = null;
      box.classList.toggle("is-off", !!V.nodraw);
      function ink(ctx, list, k, dx, dy, thick){ ctx.lineCap = ctx.lineJoin = "round"; ctx.strokeStyle = ctx.fillStyle = "#12246B"; ctx.lineWidth = (thick || 2.4) * k;
        list.forEach(function(s){ ctx.beginPath(); ctx.moveTo((s[0][0]-dx)*k, (s[0][1]-dy)*k); if(s.length === 1) ctx.lineTo((s[0][0]-dx)*k + .01, (s[0][1]-dy)*k);
          for(var i = 1; i < s.length; i++){ var a = s[i-1], b = s[i]; ctx.quadraticCurveTo((a[0]-dx)*k, (a[1]-dy)*k, ((a[0]+b[0])/2-dx)*k, ((a[1]+b[1])/2-dy)*k); } var z = s[s.length-1]; ctx.lineTo((z[0]-dx)*k + .01, (z[1]-dy)*k); ctx.stroke(); }); }
      function show(){ var d = window.devicePixelRatio || 1; c.width = c.clientWidth * d; c.height = c.clientHeight * d; ink(c.getContext("2d"), strokes, d, 0, 0); clear.hidden = !strokes.length; }
      function keep(){
        sig = null; var all = [].concat.apply([], strokes), xs = all.map(function(p){ return p[0]; }), ys = all.map(function(p){ return p[1]; });
        if(all.length > 5){ var x0 = Math.min.apply(0, xs) - 3, y0 = Math.min.apply(0, ys) - 3, w = Math.max.apply(0, xs) + 3 - x0, h = Math.max.apply(0, ys) + 3 - y0;
          if(w > 24 || h > 24){ sig = document.createElement("canvas"); sig.width = Math.ceil(w * 3); sig.height = Math.ceil(h * 3); ink(sig.getContext("2d"), strokes, 3, x0, y0, Math.min(7, 1.1 / Math.min(150 / w, 21 / h)));   /* about 1 point thick once it is on the form */ } }
        gate(); paint();
      }
      var at = function(e){ var r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      c.addEventListener("pointerdown", function(e){ if(V.nodraw || e.button) return; e.preventDefault(); if(document.activeElement && document.activeElement.blur) document.activeElement.blur(); try{ c.setPointerCapture(e.pointerId); }catch(x){} on = [at(e)]; strokes.push(on); focus = "draw"; show(); });
      c.addEventListener("pointermove", function(e){ if(!on) return; var more = e.getCoalescedEvents ? e.getCoalescedEvents() : []; (more.length ? more : [e]).forEach(function(x){ on.push(at(x)); }); show(); });
      ["pointerup","pointercancel"].forEach(function(n){ c.addEventListener(n, function(){ if(on){ on = null; keep(); } }); });
      clear.onclick = function(){ strokes = []; show(); keep(); };
      show();
    }

    /* ---------- ready to sign? ---------- */
    function numBad(){
      var n = dig(V.num); if(n.length !== 9) return true;
      if(/^(\d)\1{8}$/.test(n)) return true;
      return tin() === "ssn" ? /^(000|666)|^\d{3}00|0000$/.test(n) : /^00/.test(n);
    }
    function missing(){
      var has = function(k){ return !!String(V[k] || "").trim(); };
      if(!V.kind) return "How you file taxes";
      if(!has("name")) return "Your legal name";
      if(V.kind === "llc" && !V.llcCode) return "How the LLC is taxed";
      if(V.kind === "other" && !has("otherText")) return "What kind of entity";
      if(V.kind === "single" && !has("business")) return "Your LLC's name";
      if(!has("street") || !has("cityName") || !V.state || !/^\d{5}(-?\d{4})?$/.test(String(V.zip || "").trim())) return "Your full address";
      if(numBad()) return "A valid 9-digit tax number";
      if(String(V.signed || "").trim().split(/\s+/).length < 2) return "Your typed full name";
      if(!sig && !V.nodraw) return "Your drawn signature";
      return "";
    }
    function gate(){
      var b = rest.querySelector("[data-save]"); if(!b || busy) return;
      var m = missing(); b.disabled = !!m; rest.querySelector("[data-see]").disabled = !!m;
      rest.querySelector("[data-err]").textContent = "";
      rest.querySelector("[data-need]").textContent = m ? "Still needed: " + m.charAt(0).toLowerCase() + m.slice(1) : "";
      var it = rest.querySelector("[data-item2]"); if(it) it.classList.toggle("is-cut", !!V.held);
      var last = dig(V.num).length === 9 && numBad(); rest.querySelector("#w9-num").setAttribute("aria-invalid", String(last));
    }
    function dash(n){ n = dig(n).slice(0, 9); return tin() === "ssn" ? [n.slice(0,3), n.slice(3,5), n.slice(5)].filter(Boolean).join("-") : [n.slice(0,2), n.slice(2)].filter(Boolean).join("-"); }

    el.addEventListener("input", function(e){
      var k = e.target.dataset.w; if(!k) return;
      if(k === "num"){ var end = e.target.selectionStart === e.target.value.length, v = dash(e.target.value); if(end) e.target.value = v; }
      V[k] = e.target.value; focus = k; gate(); paint();
    });
    el.addEventListener("change", function(e){
      var k = e.target.dataset.wb; if(!k) return; V[k] = e.target.checked;
      if(k === "nodraw") rest.querySelector(".w9f-pad").classList.toggle("is-off", V.nodraw);
      gate(); paint();
    });
    el.addEventListener("focusin", function(e){ var f = e.target.dataset.w || e.target.dataset.wk || (e.target.dataset.wb === "nodraw" ? "draw" : ""); if(f) focus = f === "tin" ? "num" : f; paint(); });
    el.addEventListener("toggle", function(e){ if(e.target.matches(".w9f-rare")) V.rare = e.target.open; }, true);
    el.addEventListener("click", async function(e){
      var b = e.target.closest("button"); if(!b || b.disabled) return;
      if(b.dataset.wk){
        var k = b.dataset.wk; V[k] = b.value; if(k === "tin" || k === "kind") V.num = "";
        el.querySelectorAll('[data-wk="' + k + '"]').forEach(function(x){ var on = x.value === b.value; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); });
        rest.hidden = false; drawRest(); focus = k === "tin" ? "num" : k; paint();
        var again = el.querySelector('[data-wk="' + k + '"][value="' + b.value + '"]'); if(again) again.focus({ preventScroll:true });
        return;
      }
      if("see" in b.dataset){
        var w = window.open("", "_blank");                      // opened inside the tap, or phones block it
        try{ var u = URL.createObjectURL(new Blob([await build()], { type:"application/pdf" })); if(w) w.location = u; else location.href = u; }
        catch(x){ if(w) w.close(); rest.querySelector("[data-err]").textContent = "Couldn't open the form. Try again."; }
        return;
      }
      if("save" in b.dataset){
        if(busy || missing()) return;
        busy = true; b.disabled = true; b.textContent = "Saving\u2026";
        try{
          var bytes = await build(), bin = ""; for(var i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
          var out = await opt.onSave(btoa(bin), { name:String(V.signed).trim(), drawn:!!sig && !V.nodraw, form:REV });
          savedUrl = URL.createObjectURL(new Blob([bytes], { type:"application/pdf" }));
          V = {}; strokes = []; sig = null;
          el.innerHTML = '<div class="w9f-done" role="status" tabindex="-1"><b>Your W-9 is on file.</b><p>It covers every event we book with you.</p><a class="ft-btn ghost" download="W-9.pdf" href="' + savedUrl + '">Download my copy</a></div>';
          if(opt.onDone) opt.onDone(out);
          el.firstChild.focus({ preventScroll:true }); 
          /* The host page may draw new sections above once this is on file: stay on the confirmation. */
          [0, 400, 1200].forEach(function(t){ setTimeout(function(){ if(el.firstChild) el.firstChild.scrollIntoView({ block:"center", behavior:"instant" }); }, t); });
        }catch(x){
          busy = false; b.textContent = "Sign and send my W-9"; gate();
          if(x !== "auth") rest.querySelector("[data-err]").textContent = typeof x === "string" ? x : "Couldn't save it. Check your connection and try again.";
        }
      }
    });
    /* Stick just under whatever is pinned to the top of the host page. */
    function under(){ var h = 0; document.querySelectorAll(opt.under || "").forEach(function(x){ if(/sticky|fixed/.test(getComputedStyle(x).position)) h += x.offsetHeight; }); el.style.setProperty("--w9-top", h + "px"); }
    function fitView(){ if(opt.under) under(); paint(); }
    if(window.ResizeObserver) new ResizeObserver(fitView).observe(page.parentNode); else window.addEventListener("resize", fitView);
    fitView();
    return { build:build };
  }
  window.W9Form = { mount:mount };
})();
