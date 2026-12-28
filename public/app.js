(() => {
 'use strict';
 const form=document.querySelector('#prepay-form');
 if(!form)return;
 const platform=form.elements.platform,service=form.elements.service,message=document.querySelector('#form-message'),quantity=form.elements.quantity,priceCards=[...document.querySelectorAll('.price-card')],orderTotal=document.querySelector('#order-total');
 const choices={TikTok:['Likes','Followers','Views'],Instagram:['Likes','Followers','Views'],Facebook:['Likes','Followers','Views']};
 function showMessage(text,error=false){message.textContent=text;message.classList.toggle('error',error);}
 function updateServices(){
  const previous=service.value;
  service.replaceChildren();
  const first=document.createElement('option');
  first.value='';
  first.textContent=platform.value?'Choose a service':'Choose a service (select platform above)';
  service.append(first);
  const available=platform.value?(choices[platform.value]||[]):[...new Set(Object.values(choices).flat())];
  available.forEach(item=>{
   const option=document.createElement('option');
   option.value=item;
   option.textContent=item;
   service.append(option);
  });
  if(available.includes(previous))service.value=previous;
 }
 platform.addEventListener('change',updateServices);
 function updatePrice(){const units=Math.max(1,Math.min(200000,Math.floor(Number(quantity.value)||1)));const total=units*50;if(orderTotal)orderTotal.textContent=total.toLocaleString('en-KE');priceCards.forEach(card=>{const selected=Number(card.dataset.price)===total;card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',String(selected));});}
 quantity.addEventListener('input',()=>updatePrice());quantity.addEventListener('change',()=>updatePrice());
 priceCards.forEach(card=>card.addEventListener('click',()=>{const amount=Number(card.dataset.price);if(!Number.isSafeInteger(amount)||amount<50||amount%50!==0)return;quantity.value=String(amount/50);updatePrice();document.querySelector('#order').scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>platform.focus({preventScroll:true}),450);}));
 updatePrice();
 const year=document.querySelector('#year');if(year)year.textContent=new Date().getFullYear();
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(!form.reportValidity())return;
  const data=Object.fromEntries(new FormData(form)),button=form.querySelector('button[type="submit"]');
  button.disabled=true;button.textContent='Placing order…';showMessage('Saving your order details…');
  try{
   const response=await fetch('/api/preorders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   const result=await response.json();if(!response.ok)throw new Error(result.error||'Unable to start your order.');
   try{sessionStorage.setItem('robbySonPendingTrack',JSON.stringify({orderId:result.orderId,email:String(data.email||'').trim(),trackingToken:result.trackingToken}));}catch(_){}
   window.location.assign('/track.html?newOrder=1');
  }catch(error){showMessage(error.message||'A network error occurred. Please try again.',true);}
  finally{button.disabled=false;button.textContent='Place order & continue to payment ↗';}
 });
 updateServices();

 const installButton=document.querySelector('#install-app');
 let installPrompt=null;
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  installPrompt=event;
  if(installButton)installButton.textContent='Install app';
 });
 if(installButton){
  installButton.addEventListener('click',async()=>{
   if(installPrompt){
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt=null;
   }else{
    showMessage('To add this app: open Chrome menu ⋮, then choose “Install app” or “Add to Home screen”.');
   }
  });
 }
 window.addEventListener('appinstalled',()=>{
  if(installButton)installButton.textContent='App installed';
  let installationId='';
  try {
   installationId=localStorage.getItem('robbySonInstallId')||'';
   if(!installationId) {
    installationId=(crypto.randomUUID?crypto.randomUUID():('rs-'+Date.now()+'-'+Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2)));
    localStorage.setItem('robbySonInstallId',installationId);
   }
  } catch (_) {
   installationId='rs-'+Date.now()+'-'+Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2);
  }
  fetch('/api/app-installed',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({installationId}),keepalive:true}).catch(()=>{});
 });
 if('serviceWorker' in navigator){
  window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
 }
})();