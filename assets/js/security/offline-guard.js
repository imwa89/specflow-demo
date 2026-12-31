
'use strict';
document.addEventListener('submit',event=>event.preventDefault(),true);
document.addEventListener('click',event=>{const a=event.target?.closest?.('a[href]');if(!a)return;const href=a.getAttribute('href')||'';if(!href.startsWith('#')&&!(a.hasAttribute('download')&&href.startsWith('blob:')))event.preventDefault();},true);
