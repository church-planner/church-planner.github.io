// Explicit allowlist. No member directory, notes, links, account details or network access.
const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export function offlineSheet(heading:string,rows:{title:string;detail:string;lyrics:string}[],stamp:string) {
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>'+esc(heading)+'</title>'+
    '<style>body{font:18px/1.55 system-ui;max-width:42rem;margin:auto;padding:1rem;color:#17263a;overflow-wrap:anywhere}a{color:#315bdc;display:block;padding:.6em 0}p{white-space:pre-wrap}section{border-top:1px solid #ddd}</style>'+
    '<header id="top"><strong>'+esc(heading)+'</strong><br><small>'+esc(stamp)+'</small></header>'+
    rows.map((r,i)=>'<a href="#r'+i+'">'+(i+1)+' · '+esc(r.title)+'</a>').join('')+
    rows.map((r,i)=>'<section id="r'+i+'"><h2>'+esc(r.title)+'</h2>'+esc(r.detail)+'<p>'+esc(r.lyrics)+'</p><a href="#top">↑</a></section>').join('')
}
