(() => {
 'use strict';
 const form=document.querySelector('#prepay-form');
 if(!form)return;
 const platform=form.elements.platform,service=form.elements.service,message=document.querySelector('#form-message');
 const choices={TikTok:['Likes','Followers','Views'],Instagram:['Likes','Followers','Views'],Facebook:['Likes','Followers','Views']};
 function showMessage(text,error=false){message.textContent=text;message.classList.toggle('error',error);}
 function updateServices(){
  service.replaceChildren();
  const first=document.createElement('option');first.value='';first.textContent='Choose a service';service.append(first);
  (choices[platform.value]||[]).forEach(item=>{const option=document.createElement('option');option.value=item;option.textContent=item;service.append(option);});
 }
 platform.addEventListener('change',updateServices);
 const year=document.querySelector('#year');if(year)year.textContent=new Date().getFullYear();
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(!form.reportValidity())return;
  const data=Object.fromEntries(new FormData(form)),button=form.querySelector('button[type="submit"]');
  button.disabled=true;button.textContent='Creating payment request…';showMessage('Preparing your KSh 50 payment…');
  try{
   const response=await fetch('/api/preorders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   const result=await response.json();if(!response.ok)throw new Error(result.error||'Unable to start your order.');
   try{sessionStorage.setItem('robbySonPendingTrack',JSON.stringify({orderId:result.orderId,email:String(data.email||'').trim()}));}catch(_){}
   window.location.assign('/track.html?newOrder=1');
  }catch(error){showMessage(error.message||'A network error occurred. Please try again.',true);}
  finally{button.disabled=false;button.textContent='Continue to KSh 50 payment ↗';}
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
 });
 if('serviceWorker' in navigator){
  window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
 }
})();