'use strict';
module.exports=`
/* Inherit the shop palette through the shadow boundary. Standalone previews
   also render without the main stylesheet. */
:host{--tint:#fdecef;--chart:#087e78;--top:calc(46px + env(safe-area-inset-top,0px));display:block;color:var(--ink,#1c1917);font:16px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC","Apple SD Gothic Neo",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;-webkit-text-size-adjust:100%}
*{box-sizing:border-box;min-width:0}
h1,h2,h3,p{margin:0}h1{font-size:20px;font-weight:800;flex:none}
small,.note{font-size:13px;color:var(--muted,#534e48)}.note{margin:8px 0 10px}
button,input,select{font:inherit;min-height:44px;color:inherit;background:var(--paper,#fff);border:1px solid var(--line,#e4ddd8);border-radius:12px;padding:6px 9px;margin:0;max-width:100%}
button,select,summary{touch-action:manipulation;cursor:pointer;-webkit-tap-highlight-color:transparent}
button{font-weight:750;line-height:1.3}
button:disabled{opacity:.38;cursor:default}
button:not(:disabled):active,summary:active{background:var(--tint)}
button[aria-pressed=true]:not(.sd-cell),.checks input:checked+span{color:var(--red,#bb1827);background:var(--tint);border-color:var(--red,#bb1827)}
button:focus-visible,summary:focus-visible,.checks input:focus-visible+span,.anchor:focus-within{outline:2px solid var(--red,#bb1827);outline-offset:-2px}
input,select{width:100%;outline-color:var(--red,#bb1827)}
select{appearance:none;-webkit-appearance:none;padding-right:26px;background:var(--paper,#fff) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23534e48' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E") no-repeat right 8px center}
input[type=date]{display:block;appearance:none;padding:8px 3px;text-align:center}
input::-webkit-date-and-time-value{text-align:center;margin:0}
.icon{flex:none;width:18px;height:18px;vertical-align:middle}
.plain,.info,.title button,.sd-open{color:var(--red,#bb1827);border:0;background:none;min-width:44px}
.info,.anchor,.periodbar,.periodbar button,.categories,.filter,.sd-open,.tagbox button,header button,.brand{display:inline-flex;align-items:center;justify-content:center;gap:4px}
.info{color:var(--muted,#534e48);padding:0;vertical-align:middle;width:44px;height:44px;border-radius:12px;flex:none}
.info .icon{width:20px;height:20px;stroke-width:1.7}
main,header .inner{max-width:680px;margin:auto;padding-inline:max(12px,env(safe-area-inset-left)) max(12px,env(safe-area-inset-right))}
header{position:sticky;top:0;z-index:8;padding-top:env(safe-area-inset-top);background:var(--red,#bb1827);color:white}
header .inner{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;min-height:46px}
.brand{gap:3px;font-size:16px;font-weight:800}
.brand img{mix-blend-mode:screen;width:23px;height:23px}
header button{justify-self:start;border:0;color:inherit;background:none;padding:0 6px;margin-left:-6px;font-size:15px}
header button:last-child{justify-self:end;margin-right:-6px;margin-left:0}
header button:not(:disabled):active{background:#ffffff26}header button:focus-visible{outline-color:white}
main{padding-top:10px;padding-bottom:calc(36px + env(safe-area-inset-bottom))}
.line,.subhead,.nav,.actions,.title,.control,.heading,.summary{display:flex;gap:6px;align-items:center}
.line,.title,.heading{justify-content:space-between}
.heading{margin-bottom:10px}.detail-heading{min-height:34px;gap:4px;margin:-4px 0}.detail-heading .info{margin-right:-8px;color:var(--red,#bb1827)}
.detail-heading .periodbar{flex:1;display:block;color:var(--muted,#534e48);font-size:14px;text-align:right}
.nav{flex:1;max-width:68%;border:1px solid var(--line,#e4ddd8);background:var(--paper,#fff);border-radius:15px;gap:2px;padding:3px}
.nav button{background:none;flex:1;border:0;padding:0;color:var(--muted,#534e48);font-weight:800}
.nav button[aria-pressed=true]{background:var(--tint);color:var(--red,#bb1827)}
.range-card,.items,.empty{background:var(--paper,#fff);border-radius:16px;border:1px solid var(--line,#e4ddd8);overflow:hidden}
.range-card{margin:0 0 10px}
.control>*{flex:1}.control button{padding-inline:3px;white-space:nowrap}
.periods{padding:8px 8px 0}.periods button{font-size:15px}
.periods #period{flex:1.55;padding-left:8px;font-size:15px;font-weight:650}
.periods .plain{flex:.8}
.periods button[aria-pressed=true]{background:var(--red,#bb1827);color:#fff}
.range-card .periodbar{display:flex;padding:3px 7px;gap:0;min-height:50px;font-size:15px;font-weight:650}
.periodbar button{padding:0;background:none;border:none;color:var(--red,#bb1827);min-width:44px}
.periodbar button .icon{width:21px;height:21px}
.anchor{flex:1;position:relative;min-height:44px;gap:7px;border-radius:10px}
.anchor .icon{color:var(--red,#bb1827)}
.anchor input[type=date]{cursor:pointer;position:absolute;inset:0;width:100%;height:100%;opacity:0}
.anchor input::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%;padding:0;margin:0;cursor:pointer}
.cutoff{display:block;text-align:center;margin-bottom:6px}
.cmp{border-top:1px solid var(--line,#e4ddd8);margin:0 10px;font-size:14px;color:var(--muted,#534e48)}.cmp button{flex:none;padding:0 2px}
.cmp span{display:inline-block}.cmp div{padding-block:5px}
.summary{padding:4px 6px 4px 12px;background:var(--band,#f7f4f2);border-top:1px solid var(--line,#e4ddd8);font-size:14px;line-height:1.4;flex-wrap:wrap;gap:0}
.summary b{font-size:20px;font-weight:800}.summary small{margin-left:auto;padding-left:4px}.summary small span:after{content:" · "}
.find{position:relative;color:var(--muted,#534e48)}
.find>svg{position:absolute;left:12px;top:13px;pointer-events:none}
.find input{padding:0 44px 0 38px;color:var(--ink,#1c1917);appearance:none}
.find input::-webkit-search-cancel-button{display:none}
.find button{position:absolute;right:0;top:0;border:none;background:transparent;width:44px;color:var(--muted,#534e48)}
.filters{display:grid;grid-template-columns:1fr 1fr .85fr;margin:8px 0}
.filters .filter{gap:4px;font-size:15px;font-weight:650}
.filter-count{display:inline-grid;place-items:center;flex:none;min-width:19px;height:19px;padding:0 4px;border-radius:10px;background:var(--red,#bb1827);color:white;font-size:12px;font-weight:750;line-height:1}
.categories,.filters select{font-size:15px;font-weight:650}
.categories .icon{width:16px}
.filters select{padding-inline:8px 24px;text-align:center}.filter svg{flex:none;width:17px}
#status:has(option:checked:not([value=""])){background-color:var(--tint);border-color:var(--red,#bb1827);color:var(--red,#bb1827)}
.tagbox{display:flex;flex-wrap:wrap;gap:4px;margin:7px 0}
.tagbox button{background:var(--tint);border:0;color:var(--red,#bb1827);font-size:14px;min-height:44px}
.tagbox .icon{width:16px;height:16px}
.results{gap:0;justify-content:flex-start}.results .plain,.results b{flex:none;white-space:nowrap}.results b{font-size:16px}
.results .plain{padding:4px 6px;font-size:15px;margin-left:auto}
.results .plain:disabled{color:#a09994;opacity:1}
.results #sort{width:auto;max-width:53%;font-size:15px;margin-left:5px;font-weight:650}
#rows{margin-top:8px}.items{padding:0}
.row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,37%) 16px;gap:5px;width:100%;padding:13px 9px 13px 13px;align-items:center;text-align:left;border:0;border-radius:0;font-weight:400;overflow-wrap:anywhere}
.row+.row{border-top:1px solid var(--line,#e4ddd8)}.row b{font-size:17px;font-weight:750}
.row small{display:block;margin-top:3px}.row .right{text-align:right}
.row>.icon{width:16px;color:#948880}
.row strong{color:var(--red,#bb1827);font-size:19px}.row .muted{color:var(--muted,#534e48);font-size:15px;font-weight:550}
.row .freq{display:inline-block;margin-right:5px;width:50px;max-width:46%;height:5px;vertical-align:middle;border-radius:6px;background:linear-gradient(90deg,var(--chart) var(--rate),#e1e8e8 var(--rate))}
.detail .sd-origin{gap:12px}.detail .sd-origin b{max-width:44%}
.detail .sd-open{font-size:14px;padding:0 2px;gap:0;flex:none}
.detail .sd-hero>div:first-child{flex:1}
.detail .sd-hero .sd-total{line-height:1.3}
#stats-calendar,#stats-source,.detail .sd-ledger{scroll-margin-top:calc(var(--top) + 10px)}
.empty{padding:22px 14px;text-align:center;color:var(--muted,#534e48)}
#shade,#explain{position:fixed;inset:0;background:rgba(0,0,0,.2);display:flex;align-items:flex-end;justify-content:center;z-index:20;overscroll-behavior:contain}
#explain{z-index:21}#shade:empty,#explain:empty{display:none}
.unsaved:not(:empty){background:white;flex:none;padding:6px 12px;color:var(--red,#bb1827);font-size:14px;text-align:center}
@media(prefers-reduced-motion:no-preference){
 #shade:not(:empty),#explain:not(:empty){animation:stats-fade .14s ease-out}
 .sheet{animation:stats-rise .16s ease-out}
}
@keyframes stats-fade{from{background:transparent}}
@keyframes stats-rise{from{transform:translateY(16px)}}
.sheet{background:var(--bg,#f3f0ee);border-radius:22px 22px 0 0;max-height:89vh;max-height:min(89dvh,100dvh - env(safe-area-inset-top));display:flex;flex-direction:column;width:min(100%,660px);box-shadow:0 -10px 35px #0b0d1b12;overflow:hidden}
.title{padding:7px 10px 6px 16px;background:white;flex-shrink:0;border-bottom:1px solid var(--line,#e4ddd8)}.title b{font-size:18px}
.actions{background:white;border-top:1px solid var(--line,#e4ddd8);padding:10px 14px calc(10px + env(safe-area-inset-bottom));flex-shrink:0}.actions>*{flex:1;min-height:48px;padding:4px;font-weight:800}
.actions .primary{background:var(--red,#bb1827);color:white;flex:1.8;border:0}.actions .primary:active,.periods button[aria-pressed=true]:active{background:#961320}
.sheetbody{padding:6px 14px 20px;overflow:auto;overscroll-behavior:contain}
#explain .sheet{background:white}.explanation{white-space:pre-line;line-height:1.8;padding-top:15px;padding-bottom:calc(24px + env(safe-area-inset-bottom))}
.subhead{font-weight:700;font-size:15px;min-height:44px;margin-top:5px;gap:0}
.twocol,.checks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.checks label{cursor:pointer;position:relative}.checks input{position:absolute;opacity:0;inset:0;height:100%;width:100%;cursor:pointer}
.checks span{display:flex;align-items:center;justify-content:center;min-height:44px;background:white;border:1px solid var(--line,#e4ddd8);border-radius:12px;font-weight:650}
.weekdays{grid-template-columns:repeat(4,minmax(0,1fr))}.checks input:checked+span:before{content:'✓ ';padding-right:3px}
.alert{color:var(--red,#bb1827);padding:5px 0}.alert:empty{display:none}
@media(max-width:375px){
 .control{gap:4px}.periods{padding-inline:5px}.periods #period,.filters select{padding-left:5px;padding-right:20px;background-position:right 4px center}
 .filters .filter{gap:3px;font-size:14px}.control button,.control select,.periods #period,.categories{font-size:14px}
 .range-card .periodbar{font-size:14px;padding-inline:1px}
 .summary{padding-inline:8px 0;font-size:13px}.summary small{font-size:12px;line-height:1.3;text-align:center}.summary small span{display:block}.summary small span:after{content:none}.summary b{font-size:17px}
 .subhead{font-size:14px}.detail-heading .periodbar{font-size:13px}.row .freq{max-width:34%}
 .results #sort{font-size:14px;padding-left:6px}.results .plain{font-size:14px}.row .right small{font-size:12px}
 .actions button{font-size:14px}
}
@media(max-width:340px){
 h1{font-size:18px}.detail-heading .periodbar{font-size:12px}.nav button{font-size:15px}.anchor{gap:3px}.anchor .icon{display:none}
 .filters .filter{gap:2px}.filters .filter svg{width:15px}.summary small{line-height:1.3;text-align:center}
 .summary b{font-size:16px}.periods #period{flex:1.8}
 .subhead .info{width:38px;min-width:38px}.periods .plain{flex:.9}
}
`;
