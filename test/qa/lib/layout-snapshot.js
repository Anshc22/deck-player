'use strict';
// Runs in a renderer. Ignore intentional scrollers and ellipsized content.
function layoutSnapshot({scope='.modal-backdrop.open, #vodBrowser', roots='.modal-backdrop.open > .modal, .modal-backdrop.open > .set-shell, #vodBrowser'}={}) {
  const visible=element=>element.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&!element.closest('details:not([open]) > :not(summary)');
  const hosts=[...document.querySelectorAll(roots)].filter(visible);
  const containers=[...new Set([...document.querySelectorAll(scope)].flatMap(host=>[host,...host.querySelectorAll('*')]))];
  return {
    viewport:{width:innerWidth,height:innerHeight},
    roots:hosts.map(element=>({id:element.id,cls:element.className,box:element.getBoundingClientRect().toJSON(),client:element.clientWidth,scroll:element.scrollWidth})),
    overflow:containers.filter(element=>visible(element)&&element.clientWidth>5&&element.scrollWidth>element.clientWidth+4&&getComputedStyle(element).overflowX==='visible'&&getComputedStyle(element).textOverflow!=='ellipsis'&&!['INPUT','SELECT','TEXTAREA','SVG'].includes(element.tagName)&&!element.matches('.lg-chev')).map(element=>({id:element.id,cls:String(element.className),by:element.scrollWidth-element.clientWidth,text:element.textContent.trim().slice(0,80)}))
  };
}
module.exports={layoutSnapshot};
