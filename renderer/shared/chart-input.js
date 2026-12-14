(function(root){
  'use strict';
  const keys=new Set(['ArrowLeft','ArrowRight','Home','End']);
  root.addEventListener('keydown',event=>{
    const canvas=event.target.closest?.('canvas[data-deck-chart-keys]');
    if(!canvas||!keys.has(event.key)||event.ctrlKey||event.altKey||event.metaKey||event.isComposing)return;
    event.preventDefault();event.stopImmediatePropagation();
    canvas.dispatchEvent(new CustomEvent('deck-chart-key',{detail:{key:event.key}}));
  },{capture:true});
})(window);
