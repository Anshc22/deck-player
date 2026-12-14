(function(root){
  'use strict';
  const keys=new Set(['+','=','-','0','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
  // Reserve image navigation before Deck's global media shortcut handlers.
  root.addEventListener('keydown',event=>{const viewport=event.target.closest?.('.ri-viewport');if(!viewport||!keys.has(event.key)||event.ctrlKey||event.altKey||event.metaKey||event.isComposing)return;event.preventDefault();event.stopImmediatePropagation();viewport.dispatchEvent(new CustomEvent('deck-reference-key',{detail:{key:event.key}}));},{capture:true});
})(window);
