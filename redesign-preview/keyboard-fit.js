// Measure the rows the operator can actually select, including wrapped names and unit pickers.
(() => {
 const app = document.getElementById('app');
 const body = document.body;
 const viewport = window.visualViewport;
 let frame = 0;
 let activeId = null;
 function schedule() {
  if (!frame) frame = requestAnimationFrame(update);
 }
 function update() {
  frame = 0;
  const wasCompact = body.classList.contains('compact-keyboard');
  body.classList.remove('compact-keyboard');
  const active = app.querySelector('.line.on, .order.on, .order:has(.amend-editor input:focus)');
  const pad = app.querySelector('.pad');
  const native = app.querySelector('input.plain:focus, .amend-editor input:focus');
  const top = viewport?.offsetTop || 0;
  const bottom = top + (viewport?.height || innerHeight);
  if (!active || (!pad && !(native && bottom - top < document.documentElement.clientHeight - 70))) {
   if (wasCompact && activeId && !pad && !native) {
    const row = app.querySelector('[data-row="'+CSS.escape(activeId)+'"], .order[data-id="'+CSS.escape(activeId)+'"], .line[data-id="'+CSS.escape(activeId)+'"]');
    row?.scrollIntoView({block:'center'});
   }
   activeId = null;
   return;
  }
  activeId = active.dataset.row || active.dataset.id;
  const rows = Array.from(app.querySelectorAll('#rows .line, #rows .order')).filter(row=>row.offsetHeight);
  const index = rows.indexOf(active);
  if (index < 0) return;
  const start = Math.max(0, Math.min(index-1,rows.length-3));
  const group = rows.slice(start,start+3);
  const bar = app.querySelector('.bar');
  const bannerHeight = document.querySelector('.banner')?.offsetHeight || 0;
  const barBottom = () => bar ? Math.max(top,bannerHeight)+bar.offsetHeight : top;
  const availableBottom = () => Math.min(bottom,pad?.getBoundingClientRect().top ?? bottom);
  const first = group[0], last = group[group.length-1];
  const height = last.getBoundingClientRect().bottom-first.getBoundingClientRect().top;
  const compact = availableBottom()-barBottom() < height+8;
  if (compact) body.classList.add('compact-keyboard');
  // Introductory cards above the first product can push its neighbours below
  // the keyboard even when the normal layout has room for the entire group.
  const upper = (compact ? Math.max(top,bar?.getBoundingClientRect().bottom || 0) : barBottom())+3;
  const lower = availableBottom()-3;
  const fits = last.getBoundingClientRect().bottom-first.getBoundingClientRect().top <= lower-upper;
  const a = (fits?first:active).getBoundingClientRect();
  const b = (fits?last:active).getBoundingClientRect();
  if (a.top<upper) window.scrollBy(0,a.top-upper);
  else if (b.bottom>lower) window.scrollBy(0,b.bottom-lower);
 }
 new MutationObserver(schedule).observe(app,{childList:true,subtree:true});
 window.addEventListener('resize',schedule);
 viewport?.addEventListener('resize',schedule);
 app.addEventListener('focusin',schedule);
 app.addEventListener('focusout',schedule);
 schedule();
})();
