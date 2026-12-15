'use strict';
module.exports=`
:host{display:block;color:#202026;font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
*{box-sizing:border-box;min-width:0}button,input,select{font:inherit;min-height:44px;color:inherit;background:white;border:1px solid #e4e3e5;border-radius:12px;padding:6px 9px;margin:0;max-width:100%}
select,input{width:100%}input[type=date]{display:block;appearance:none;padding:8px 3px;text-align:center}input::-webkit-date-and-time-value{text-align:center;margin:0}
button,select,summary{touch-action:manipulation;cursor:pointer}button:disabled{opacity:.4}button:active{background:#f9dde1}button[aria-pressed=true]:not(.sd-cell){background:#bd2334;color:white;border-color:#bd2334}
main,header .inner{max-width:680px;margin:auto;padding:0 12px;padding-inline:max(12px,env(safe-area-inset-left)) max(12px,env(safe-area-inset-right))}
header{position:sticky;top:0;z-index:8;padding-top:env(safe-area-inset-top);background:#fff;border-bottom:1px solid #e8e7e9}
header .inner,.line,.subhead,.nav,.actions,.title,.control{display:flex;gap:6px;align-items:center}
header .inner,.line,.title{justify-content:space-between}
header .inner{min-height:51px;gap:2px}
header b{flex:1;font-size:19px}header button,.plain,.info,.title button{color:#b11d32;border:0;background:none;font-weight:550;min-width:44px}
header button{padding:4px 7px} main{padding-top:10px;padding-bottom:calc(36px + env(safe-area-inset-bottom))}
h2,h3,p{margin:0}small,.note{font-size:13px;color:#67666c}.note{margin:6px 0 10px}
.nav{background:#e8e8ed;border-radius:13px;gap:3px;padding:3px;margin:0 0 10px}
.nav button{background:none;flex:1;border:0;min-height:38px;font-weight:600}
.nav button.active{background:white;color:#af2030;box-shadow:0 1px 4px #191a2917;border-radius:10px}
.control>*{flex:1}.control{margin:7px 0}.control #period{flex:1.8}
.control button{padding-inline:3px;white-space:nowrap}.control select{padding-left:6px;padding-right:1px}
.control input[type=date]{flex:1.7}
.periodbar{font-size:14px;color:#59575e;line-height:1.5}
.summary{padding:12px 14px;background:#fff;border-radius:15px;font-size:15px;font-weight:600;margin:8px 0;color:#38363b}
.summary small{display:block;font-weight:400;margin-top:3px}
.line .info,.info{font-size:20px;padding:1px;color:#a62636}
.control .filter{display:flex;align-items:center;justify-content:center;gap:5px;color:#a61e30;font-weight:600;flex:.8}
.filter svg{flex:none;width:17px}.line #sort{width:auto;flex:1;max-width:50%;font-size:15px}
.results{gap:2px}.results .plain,.results b{flex:none;white-space:nowrap}.results b{font-size:15px}
.results .info{min-width:34px}.results .plain{padding:4px 6px}
.row .right{text-align:right}
.row .right small{font-size:12px}
.detail .sd-ledger{scroll-margin-top:calc(64px + env(safe-area-inset-top))}
.detail .sd-origin{gap:12px}.detail .sd-origin b{max-width:44%}
.detail .sd-open{font-size:14px;padding:0 2px;color:#087e78;background:transparent;border:0;flex:none}
.detail .sd-hero>div:first-child{flex:1}
.detail .sd-metrics{row-gap:8px}
.detail .sd-hero .sd-total{line-height:1.3}
.control select{appearance:auto}
.row .freq{max-width:40%}
@media(max-width:360px){.line #sort{font-size:14px}.results .plain{font-size:14px}.row .freq{max-width:30%}}
.tagbox{display:flex;flex-wrap:wrap;gap:4px;margin:7px 0}
.tagbox button{background:#f9e6e9;border:0;color:#991828;font-size:14px;min-height:36px}
#rows{margin-top:9px}.items{background:white;padding:0 13px;border-radius:16px}
.row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,39%);gap:5px;width:100%;padding:14px 0;align-items:center;text-align:left;border:0;border-radius:0;border-bottom:1px solid #ececef;overflow-wrap:anywhere}
.row:last-child{border-bottom:0}.row b{font-size:17px}.row small{display:block;margin-top:2px}
.row strong{color:#ae1b2e;text-align:right;font-size:18px}.row .muted{color:#76737b;font-size:15px;font-weight:500}
.row .freq{display:inline-block;margin-right:5px;width:49px;height:5px;vertical-align:middle;border-radius:6px;background:linear-gradient(90deg,#087e78 var(--rate),#e1e8e8 var(--rate))}
.empty{border-radius:15px;background:white;padding:22px 14px;text-align:center;color:#645e64}
#shade,#explain{position:fixed;inset:0;background:#0a0b134f;display:flex;align-items:flex-end;justify-content:center;z-index:20}
#explain{z-index:21}#shade:empty,#explain:empty{display:none}
.sheet{background:#f6f6f8;border-radius:23px 23px 0 0;max-height:89vh;max-height:89dvh;display:flex;flex-direction:column;width:min(100%,660px);box-shadow:0 -10px 35px #0b0d1b12;overflow:hidden}
.title{padding:7px 10px 6px 17px;background:white;flex-shrink:0}.title b{font-size:18px}
.actions{background:white;padding:10px 14px calc(10px + env(safe-area-inset-bottom));flex-shrink:0}.actions>*{flex:1}
.actions .primary{background:#bd2334;color:white;font-weight:650;flex:1.8;border:0}
.sheetbody{padding:10px 16px 20px;overflow:auto;overscroll-behavior:contain}
#explain .sheet{background:white}.explanation{white-space:pre-line;line-height:1.8;padding-bottom:calc(24px + env(safe-area-inset-bottom))}
.subhead{font-weight:600;font-size:15px;min-height:44px;margin-top:5px}.subhead .info{margin-left:-5px}
.twocol,.checks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.checks label{cursor:pointer;position:relative}.checks input{position:absolute;opacity:0;inset:0;height:100%;width:100%;cursor:pointer}
.checks span{display:flex;align-items:center;justify-content:center;min-height:44px;background:white;border-radius:12px}
.checks input:checked+span{color:white;background:#087e78;font-weight:600}.checks input:focus-visible+span{outline:3px solid #bc2134}
.weekdays{grid-template-columns:repeat(4,minmax(0,1fr))}.checks input:checked+span:before{content:'✓ ';padding-right:3px}
.alert{color:#ae1d2d;padding:3px 0}.alert:empty{display:none}.cmp{margin:8px 0 12px;font-size:14px}.cmp button{flex:none}
#stats-calendar,#stats-source{scroll-margin-top:calc(64px + env(safe-area-inset-top))}
@media(max-width:360px){header button, .control button{font-size:15px} .control{gap:4px}.control .filter svg{display:none}.control #period{flex:1.6}.subhead{gap:0;font-size:14px}.subhead .info{min-width:32px}.periodbar{font-size:13px}}
`;
