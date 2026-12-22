(() => {
 'use strict';
 const form=document.querySelector('#order-form');
 if(!form)return;
 const platform=form.elements.platform,service=form.elements.service,message=document.querySelector('#form-message');
 const choices={
  TikTok:['Profile and content review','Video content strategy','Organic audience-building guidance'],
  Instagram:['Profile optimization','Reels content strategy','Organic audience-building guidance'],
  Facebook:['Page improvement advice','Content planning','Community-building guidance']
 };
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
  button.disabled=true;button.textContent='Submitting request…';showMessage('Sending your request securely…');
  try{
   const response=await fetch('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   const result=await response.json();if(!response.ok)throw new Error(result.error||'Unable to submit your request.');
   try{sessionStorage.setItem('robbySonPendingTrack',JSON.stringify({orderId:result.orderId,email:String(data.email||'').trim()}));}catch(_){}
   window.location.assign('/track.html?newOrder=1');
  }catch(error){showMessage(error.message||'A network error occurred. Please try again.',true);}
  finally{button.disabled=false;button.textContent='Submit free request ↗';}
 });
 updateServices();
})();